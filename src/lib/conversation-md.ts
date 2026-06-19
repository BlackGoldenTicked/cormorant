// 纯逻辑：把 ChatGPT 后端对话详情（mapping 树）转成有序 Markdown。
// 全部无副作用、无网络，便于单元测试。图片只产出「待下载引用」(ImageRef)，
// 真正的二进制抓取与打包交给 export-zip 编排层处理。

/** 单条消息内容。content_type 多变，宽松建模。 */
export interface MessageContent {
  readonly content_type?: string
  readonly parts?: readonly unknown[]
  readonly text?: string
}

/** 一条消息。 */
export interface Message {
  readonly id?: string
  readonly author?: { readonly role?: string }
  readonly create_time?: number | null
  readonly content?: MessageContent
}

/** mapping 中的一个节点（消息树）。 */
export interface MappingNode {
  readonly id?: string
  readonly message?: Message | null
  readonly parent?: string | null
  readonly children?: readonly string[]
}

/** 对话详情（/backend-api/conversation/{id} 的响应子集）。 */
export interface ConversationDetail {
  readonly title?: string
  readonly create_time?: number
  readonly update_time?: number
  readonly mapping: Record<string, MappingNode>
  readonly current_node?: string
}

/** 一张待下载的图片引用。 */
export interface ImageRef {
  /** 原始 asset_pointer（如 file-service://file-XXXX）。 */
  readonly assetPointer: string
  /** 解析出的文件 id，用于调用文件下载接口。 */
  readonly fileId: string
  /** 在 zip 内的相对路径（markdown 用它引用）。 */
  readonly localPath: string
}

/** 转换结果：markdown 文本 + 其中引用到的图片清单。 */
export interface MarkdownResult {
  readonly markdown: string
  readonly images: readonly ImageRef[]
}

const RENDERABLE_ROLES = new Set(["user", "assistant", "tool"])

/** 从 asset_pointer 解析文件 id：去掉 scheme 前缀与查询/锚点。 */
export function extractFileId(pointer: string): string {
  const schemeIdx = pointer.indexOf("://")
  const raw = schemeIdx >= 0 ? pointer.slice(schemeIdx + 3) : pointer
  return raw.split(/[?#]/)[0]
}

/** 把秒级时间戳格式化为本地可读字符串；无效则返回空串。 */
export function formatTimestamp(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return ""
  const d = new Date(seconds * 1000)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  )
}

/** 清洗文件名：非法字符与空白统一为下划线、合并多余下划线、限长。空则回退。 */
export function sanitizeFilename(name: string, fallback = "未命名"): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\s]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80)
    .replace(/_+$/, "")
  return cleaned.length > 0 ? cleaned : fallback
}

/** 生成单个对话的 markdown 文件名：YYYY-MM-DD_HH-mm-ss_标题_会话id.md。 */
export function conversationFilename(detail: ConversationDetail, id: string): string {
  const ts = formatTimestamp(detail.create_time)
  const dateTime = ts ? ts.replace(" ", "_").replace(/:/g, "-") : "0000-00-00_00-00-00"
  const title = sanitizeFilename(detail.title ?? "", "未命名对话")
  const cleanId = sanitizeFilename(id, "000000")
  return `${dateTime}_${title}_${cleanId}.md`
}

/**
 * 选出「当前分支」的叶子节点 id：优先 current_node；否则取 create_time 最大的消息节点。
 */
function pickLeaf(detail: ConversationDetail): string | undefined {
  const { mapping, current_node } = detail
  if (current_node && mapping[current_node]) return current_node

  let best: string | undefined
  let bestTime = -Infinity
  for (const [nodeId, node] of Object.entries(mapping)) {
    const t = node.message?.create_time ?? -Infinity
    if (t > bestTime) {
      bestTime = t
      best = nodeId
    }
  }
  return best
}

/** 沿 parent 链从叶子回溯到根，返回根→叶子顺序的有序消息。 */
export function linearizeMessages(detail: ConversationDetail): Message[] {
  const { mapping } = detail
  const leaf = pickLeaf(detail)
  if (!leaf) return []

  const chain: Message[] = []
  const seen = new Set<string>()
  let cursor: string | undefined = leaf
  while (cursor && mapping[cursor] && !seen.has(cursor)) {
    seen.add(cursor)
    const node = mapping[cursor]
    if (node.message) chain.push(node.message)
    cursor = node.parent ?? undefined
  }
  return chain.reverse()
}

const ROLE_LABEL: Record<string, string> = {
  user: "🧑 User",
  assistant: "🤖 Assistant",
  tool: "🔧 Tool"
}

/** 把一条消息渲染为 markdown 片段；无可渲染内容返回 null。 */
function renderMessage(
  message: Message,
  convId: string,
  images: ImageRef[]
): string | null {
  const role = message.author?.role
  if (!role || !RENDERABLE_ROLES.has(role)) return null

  const content = message.content
  if (!content) return null

  const chunks: string[] = []

  if (Array.isArray(content.parts)) {
    for (const part of content.parts) {
      if (typeof part === "string") {
        if (part.trim()) chunks.push(part.trim())
        continue
      }
      if (
        part &&
        typeof part === "object" &&
        (part as { content_type?: string }).content_type === "image_asset_pointer"
      ) {
        const pointer = (part as { asset_pointer?: unknown }).asset_pointer
        if (typeof pointer === "string" && pointer.length > 0) {
          const fileId = extractFileId(pointer)
          const localPath = `assets/${convId}/img-${images.length + 1}.png`
          images.push({ assetPointer: pointer, fileId, localPath })
          chunks.push(`![image](${localPath})`)
        }
      }
    }
  } else if (typeof content.text === "string" && content.text.trim()) {
    chunks.push(content.text.trim())
  }

  const body = chunks.join("\n\n").trim()
  if (!body) return null

  const label = ROLE_LABEL[role] ?? role
  return `### ${label}\n\n${body}`
}

/**
 * 把对话详情转为 Markdown，并收集其中引用的图片清单。
 */
export function conversationToMarkdown(
  detail: ConversationDetail,
  id: string
): MarkdownResult {
  const images: ImageRef[] = []
  const messages = linearizeMessages(detail)

  const sections: string[] = []
  for (const message of messages) {
    const rendered = renderMessage(message, id, images)
    if (rendered) sections.push(rendered)
  }

  const title = (detail.title ?? "").trim() || "未命名对话"
  const created = formatTimestamp(detail.create_time)
  const headerLines = [`# ${title}`, "", `> 对话 ID：\`${id}\``]
  if (created) headerLines.push(`> 创建时间：${created}`)
  const header = headerLines.join("  \n")

  const markdown = [header, ...sections].join("\n\n---\n\n") + "\n"
  return { markdown, images }
}
