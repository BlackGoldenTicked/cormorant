// Service worker：仅负责跨域抓取图片二进制。
//
// 为什么需要它：内容脚本的 fetch 受页面 CORS 限制，而图片签名 URL 多在
// oaiusercontent.com / Azure blob 等跨域主机上、不带 CORS 头，内容脚本直接 fetch 会被拦。
// 后台 service worker 凭 host_permissions 抓取可绕过 CORS。返回 base64 便于 JSON 传输，
// JSZip 可直接以 base64 入包。

export interface FetchBinaryRequest {
  readonly type: "i2m:fetchBinary"
  readonly url: string
}

export interface FetchBinaryResponse {
  readonly ok: boolean
  /** base64 编码的二进制内容（ok 时存在）。 */
  readonly base64?: string
  readonly error?: string
}

/** 把 ArrayBuffer 分块转 base64，避免大文件触发调用栈溢出。 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ""
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

async function fetchBinary(url: string): Promise<FetchBinaryResponse> {
  try {
    const res = await fetch(url)
    if (!res.ok) {
      console.warn(`[cormorant] binary fetch failed: HTTP ${res.status}`)
      return { ok: false, error: `HTTP ${res.status}` }
    }
    const buffer = await res.arrayBuffer()
    return { ok: true, base64: arrayBufferToBase64(buffer) }
  } catch (error: unknown) {
    console.warn("[cormorant] binary fetch failed", error)
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: string }).type === "i2m:fetchBinary"
  ) {
    const { url } = message as FetchBinaryRequest
    fetchBinary(url).then(sendResponse)
    return true // 异步响应
  }
  return undefined
})
