import { describe, expect, it } from "vitest"

import {
  conversationFilename,
  conversationToMarkdown,
  extractFileId,
  formatTimestamp,
  linearizeMessages,
  sanitizeFilename
} from "./conversation-md"
import type { ConversationDetail } from "./conversation-md"

/** 构造一棵 root → user → assistant 的线性 mapping。 */
const makeDetail = (over: Partial<ConversationDetail> = {}): ConversationDetail => ({
  title: "测试对话",
  create_time: 1_700_000_000,
  mapping: {
    root: { id: "root", message: null, parent: null, children: ["u1"] },
    u1: {
      id: "u1",
      parent: "root",
      children: ["a1"],
      message: {
        author: { role: "user" },
        create_time: 1_700_000_001,
        content: { content_type: "text", parts: ["画一只猫"] }
      }
    },
    a1: {
      id: "a1",
      parent: "u1",
      children: [],
      message: {
        author: { role: "assistant" },
        create_time: 1_700_000_002,
        content: { content_type: "text", parts: ["好的，这是一只猫。"] }
      }
    }
  },
  current_node: "a1",
  ...over
})

describe("extractFileId", () => {
  it("去掉 scheme 前缀", () => {
    expect(extractFileId("file-service://file-ABC123")).toBe("file-ABC123")
    expect(extractFileId("sediment://file_XYZ")).toBe("file_XYZ")
  })

  it("无 scheme 时原样返回", () => {
    expect(extractFileId("file-ABC123")).toBe("file-ABC123")
  })

  it("去掉查询与锚点", () => {
    expect(extractFileId("file-service://file-ABC?sig=1#x")).toBe("file-ABC")
  })
})

describe("sanitizeFilename", () => {
  it("替换非法字符", () => {
    expect(sanitizeFilename('a/b:c*d?e"f<g>h|i')).toBe("a_b_c_d_e_f_g_h_i")
  })

  it("空白合并为下划线、去首尾", () => {
    expect(sanitizeFilename("  你好   世界  ")).toBe("你好_世界")
  })

  it("空串回退", () => {
    expect(sanitizeFilename("   ", "未命名对话")).toBe("未命名对话")
  })
})

describe("formatTimestamp", () => {
  it("无效输入返回空串", () => {
    expect(formatTimestamp(undefined)).toBe("")
    expect(formatTimestamp(null)).toBe("")
    expect(formatTimestamp(0)).toBe("")
  })

  it("有效时间戳格式化为 YYYY-MM-DD HH:mm:ss", () => {
    expect(formatTimestamp(1_700_000_000)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })
})

describe("conversationFilename", () => {
  it("形如 日期时间_标题_会话id.md", () => {
    const name = conversationFilename(makeDetail(), "abcdef123456")
    expect(name).toMatch(/^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}_测试对话_abcdef123456\.md$/)
  })

  it("无标题回退", () => {
    const name = conversationFilename(makeDetail({ title: "" }), "id123456")
    expect(name).toContain("未命名对话")
  })
})

describe("linearizeMessages", () => {
  it("按 root→叶子顺序返回有消息的节点", () => {
    const msgs = linearizeMessages(makeDetail())
    expect(msgs.map((m) => m.author?.role)).toEqual(["user", "assistant"])
  })

  it("current_node 缺失时回退到 create_time 最大的节点", () => {
    const detail = makeDetail({ current_node: undefined })
    const msgs = linearizeMessages(detail)
    expect(msgs.map((m) => m.author?.role)).toEqual(["user", "assistant"])
  })

  it("空 mapping 返回空数组", () => {
    expect(linearizeMessages({ mapping: {} })).toEqual([])
  })
})

describe("conversationToMarkdown", () => {
  it("渲染标题、元信息与各角色片段", () => {
    const { markdown } = conversationToMarkdown(makeDetail(), "abcdef123456")
    expect(markdown).toContain("# 测试对话")
    expect(markdown).toContain("对话 ID：`abcdef123456`")
    expect(markdown).toContain("### 🧑 User")
    expect(markdown).toContain("画一只猫")
    expect(markdown).toContain("### 🤖 Assistant")
  })

  it("图片 asset_pointer 收集为本地引用", () => {
    const detail = makeDetail({
      mapping: {
        root: { id: "root", message: null, parent: null, children: ["a1"] },
        a1: {
          id: "a1",
          parent: "root",
          children: [],
          message: {
            author: { role: "assistant" },
            create_time: 1_700_000_002,
            content: {
              content_type: "multimodal_text",
              parts: [
                "这是图片：",
                {
                  content_type: "image_asset_pointer",
                  asset_pointer: "file-service://file-IMG1"
                }
              ]
            }
          }
        }
      },
      current_node: "a1"
    })
    const { markdown, images } = conversationToMarkdown(detail, "conv1")
    expect(images).toHaveLength(1)
    expect(images[0].fileId).toBe("file-IMG1")
    expect(images[0].localPath).toBe("assets/conv1/img-1.png")
    expect(markdown).toContain("![image](assets/conv1/img-1.png)")
  })

  it("跳过 system 与空内容消息", () => {
    const detail = makeDetail({
      mapping: {
        root: { id: "root", message: null, parent: null, children: ["s1"] },
        s1: {
          id: "s1",
          parent: "root",
          children: ["u1"],
          message: {
            author: { role: "system" },
            content: { content_type: "text", parts: ["你是助手"] }
          }
        },
        u1: {
          id: "u1",
          parent: "s1",
          children: [],
          message: {
            author: { role: "user" },
            content: { content_type: "text", parts: ["  "] }
          }
        }
      },
      current_node: "u1"
    })
    const { markdown } = conversationToMarkdown(detail, "conv2")
    expect(markdown).not.toContain("你是助手")
    expect(markdown).not.toContain("### 🧑 User")
  })
})
