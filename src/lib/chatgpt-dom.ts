// 与 chatgpt.com 页面 DOM 交互的薄封装：定位编辑器、填词、提交、跳新对话。
// 选择器写成数组以兼容 ChatGPT 频繁变动的前端结构。

/** 新对话根地址。硬导航到此即开启一个全新对话。 */
export const NEW_CHAT_URL = "https://chatgpt.com/"

const EDITOR_SELECTORS = [
  "#prompt-textarea",
  "div[contenteditable='true']#prompt-textarea",
  "form div[contenteditable='true']",
  "textarea[data-id]",
  "textarea[name='prompt-textarea']"
]

const SEND_SELECTORS = [
  "button[data-testid='send-button']",
  "button[data-testid='composer-send-button']",
  "#composer-submit-button",
  "button[aria-label*='Send']",
  "button[aria-label*='发送']"
]

// 限流提示里的「重设 / Reset」按钮。先按选择器命中，再回退按钮文本匹配。
const RESET_SELECTORS = [
  "button[data-testid='reset-button']",
  "button[aria-label*='reset' i]",
  "button[aria-label*='重设']",
  "button[aria-label*='重置']"
]

const RESET_TEXT_KEYWORDS = ["重设", "重置", "reset"]

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/** 是否运行在 ChatGPT 站点的顶层窗口（排除 iframe）。 */
export function isChatGptTop(): boolean {
  if (window.top !== window.self) return false
  const host = window.location.hostname
  return host === "chatgpt.com" || host === "chat.openai.com"
}

/** 轮询等待任一选择器命中，超时返回 null。 */
export async function waitForElement<T extends Element>(
  selectors: readonly string[],
  timeoutMs: number,
  pollMs = 250
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    for (const selector of selectors) {
      const el = document.querySelector<T>(selector)
      if (el) return el
    }
    if (Date.now() >= deadline) return null
    await sleep(pollMs)
  }
}

/** 等待提示词编辑器出现。 */
export function waitForEditor(timeoutMs: number): Promise<HTMLElement | null> {
  return waitForElement<HTMLElement>(EDITOR_SELECTORS, timeoutMs)
}

/**
 * 将文本写入 ProseMirror/textarea 编辑器。
 * 先清空再插入，依赖 execCommand 触发框架的 input 事件。
 */
export function fillPrompt(editor: HTMLElement, text: string): void {
  editor.focus()

  if (editor instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set
    setter?.call(editor, text)
    editor.dispatchEvent(new Event("input", { bubbles: true }))
    return
  }

  // contenteditable（ProseMirror）：全选清空后插入纯文本。
  const selection = window.getSelection()
  const range = document.createRange()
  range.selectNodeContents(editor)
  selection?.removeAllRanges()
  selection?.addRange(range)
  document.execCommand("insertText", false, text)
}

/**
 * 提交当前提示词。优先点击发送按钮；按钮不可用则回退为按下回车键。
 * 返回是否成功触发。
 */
export async function submitPrompt(editor: HTMLElement): Promise<boolean> {
  const button = await waitForElement<HTMLButtonElement>(SEND_SELECTORS, 5_000)
  if (button && !button.disabled) {
    button.click()
    return true
  }

  const enterInit: KeyboardEventInit = {
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true
  }
  editor.dispatchEvent(new KeyboardEvent("keydown", enterInit))
  editor.dispatchEvent(new KeyboardEvent("keyup", enterInit))
  return Boolean(button) || document.querySelector(EDITOR_SELECTORS[0]) !== null
}

/** 硬导航到新对话页（整页重载，触发引擎处理下一条）。 */
export function goToNewChat(): void {
  window.location.href = NEW_CHAT_URL
}

/** 读取当前页面可见文本，用于检测出图限流提示。无 body 时返回空串。 */
export function readPageText(): string {
  return document.body?.innerText ?? ""
}

/**
 * 限流重置后点击页面上的「重设 / Reset」按钮以解除限流。
 * 先按选择器找，再回退到按可见文本关键字匹配。返回是否点到。
 */
export function clickResetButton(): boolean {
  for (const selector of RESET_SELECTORS) {
    const el = document.querySelector<HTMLButtonElement>(selector)
    if (el && !el.disabled) {
      el.click()
      return true
    }
  }

  const buttons = Array.from(
    document.querySelectorAll<HTMLButtonElement>("button")
  )
  for (const btn of buttons) {
    if (btn.disabled) continue
    const label = (btn.textContent ?? "").trim().toLowerCase()
    if (label && RESET_TEXT_KEYWORDS.some((kw) => label.includes(kw))) {
      btn.click()
      return true
    }
  }
  return false
}
