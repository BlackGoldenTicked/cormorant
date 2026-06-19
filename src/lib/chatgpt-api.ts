// ChatGPT 后端 API 薄封装。全部同源调用（内容脚本跑在 chatgpt.com 页面里，
// fetch 自带 cookie），仅图片二进制因跨域走后台 service worker。
//
// 注意：/backend-api/* 与 /api/auth/session 都是 OpenAI 非公开接口，可能变动。
// 所有调用都做了显式错误处理，失败抛出可读错误，由调用方决定降级。

import type { ConversationDetail } from "./conversation-md"

/** 列表项（/backend-api/conversations 的 items 子集）。 */
export interface ConversationMeta {
  readonly id: string
  readonly title: string
  readonly create_time?: string | number
  readonly update_time?: string | number
}

const SESSION_PATH = "/api/auth/session"
const TOKEN_TTL_MS = 5 * 60 * 1000
const PAGE_LIMIT = 100
const MAX_FETCH_RETRIES = 3
const RETRY_BASE_DELAY_MS = 1200
const TOO_MANY_MIN_DELAY_MS = 15_000
const TOO_MANY_MAX_DELAY_MS = 30_000

let tokenCache: { token: string; at: number } | null = null

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599)
}

function retryDelayMs(res: Response, attempt: number): number {
  const retryAfter = res.headers.get("retry-after")
  const retryAfterSeconds = retryAfter ? Number(retryAfter) : Number.NaN
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return retryAfterSeconds * 1000
  }
  if (res.status === 429) {
    return (
      TOO_MANY_MIN_DELAY_MS +
      Math.floor(Math.random() * (TOO_MANY_MAX_DELAY_MS - TOO_MANY_MIN_DELAY_MS + 1))
    )
  }
  return RETRY_BASE_DELAY_MS * 2 ** attempt + Math.floor(Math.random() * 800)
}

/** 当前站点后端 API 根（兼容 chatgpt.com 与 chat.openai.com）。 */
function apiBase(): string {
  return `${window.location.origin}/backend-api`
}

/** 取并缓存 access token（5 分钟）。未登录抛错。 */
async function getAccessToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && tokenCache && Date.now() - tokenCache.at < TOKEN_TTL_MS) {
    return tokenCache.token
  }
  const res = await fetch(`${window.location.origin}${SESSION_PATH}`, {
    credentials: "include"
  })
  if (!res.ok) {
    throw new Error(`获取会话失败（${res.status}），请确认已登录 ChatGPT`)
  }
  const data = (await res.json()) as { accessToken?: string }
  if (!data?.accessToken) {
    throw new Error("未取得 access token，请确认已登录 ChatGPT")
  }
  tokenCache = { token: data.accessToken, at: Date.now() }
  return data.accessToken
}

/** 带鉴权的后端请求；401 时刷新一次 token 重试。 */
async function authedFetch(
  path: string,
  init: RequestInit = {},
  retryAuth = true,
  attempt = 0
): Promise<Response> {
  const token = await getAccessToken()
  const res = await fetch(`${apiBase()}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {})
    }
  })
  if (res.status === 401 && retryAuth) {
    await getAccessToken(true)
    console.warn(`[cormorant] token expired, retrying ${path}`)
    return authedFetch(path, init, false, attempt)
  }
  if (isRetryableStatus(res.status) && attempt < MAX_FETCH_RETRIES) {
    const delay = retryDelayMs(res, attempt)
    console.warn(
      `[cormorant] ${path} failed with ${res.status}, retry ${attempt + 1}/${MAX_FETCH_RETRIES} in ${delay}ms`
    )
    await sleep(delay)
    return authedFetch(path, init, retryAuth, attempt + 1)
  }
  return res
}

/** 拉取全部对话列表（自动翻页）。onProgress 回报已拉取条数/总数。 */
export async function listAllConversations(
  onProgress?: (loaded: number, total: number) => void
): Promise<ConversationMeta[]> {
  const all: ConversationMeta[] = []
  let offset = 0
  let total = Infinity

  while (offset < total) {
    const res = await authedFetch(
      `/conversations?offset=${offset}&limit=${PAGE_LIMIT}&order=updated`
    )
    if (!res.ok) {
      throw new Error(`拉取对话列表失败（${res.status}）`)
    }
    const data = (await res.json()) as {
      items?: ConversationMeta[]
      total?: number
    }
    const items = data.items ?? []
    all.push(...items)
    total = typeof data.total === "number" ? data.total : all.length
    offset += items.length
    onProgress?.(all.length, total === Infinity ? all.length : total)
    if (items.length === 0) break // 防御：无更多数据
  }
  return all
}

/** 取单个对话完整详情。 */
export async function getConversation(id: string): Promise<ConversationDetail> {
  const res = await authedFetch(`/conversation/${id}`)
  if (!res.ok) {
    throw new Error(`读取对话 ${id} 失败（${res.status}）`)
  }
  return (await res.json()) as ConversationDetail
}

/** 删除（隐藏）一个对话，等效 ChatGPT 自带删除。 */
export async function deleteConversation(id: string): Promise<void> {
  const res = await authedFetch(`/conversation/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ is_visible: false })
  })
  if (!res.ok) {
    throw new Error(`删除对话 ${id} 失败（${res.status}）`)
  }
}

/** 取图片文件的签名下载 URL；失败返回 null（交由调用方降级）。 */
export async function getFileDownloadUrl(fileId: string): Promise<string | null> {
  try {
    const res = await authedFetch(`/files/${fileId}/download`)
    if (!res.ok) return null
    const data = (await res.json()) as { download_url?: string; status?: string }
    return data.download_url ?? null
  } catch {
    return null
  }
}
