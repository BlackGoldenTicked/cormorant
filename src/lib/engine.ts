// 自动化引擎：每次页面加载推进一条。
//
// 健壮性思路：ChatGPT 是 SPA，提交后会 pushState 跳到 /c/xxx 而不重载脚本，
// 因此本函数的异步上下文在提交后仍存活，可继续等待。等待结束再「硬导航」到
// 新对话根地址，整页重载触发下一次加载、处理下一条。状态全程存于 storage，
// 刷新或崩溃后续跑不丢进度。
//
// 限流处理：提交后在一个观察窗口内轮询页面文本，若出现出图限流提示
//（detectRateLimit 命中），则不推进下标、转入 paused 状态并记录 resumeAt，
// 等到重置时刻后回到 running 并重试同一条。resumeAt 持久化，重载按剩余时间续等。

import {
  advance,
  currentVariable,
  detectRateLimit,
  isComplete,
  pickWaitMs,
  renderTemplate
} from "./core"
import {
  clickResetButton,
  fillPrompt,
  goToNewChat,
  isChatGptTop,
  readPageText,
  submitPrompt,
  waitForEditor
} from "./chatgpt-dom"
import { getState, setState } from "./storage"
import type { RunState } from "./types"

const EDITOR_TIMEOUT_MS = 30_000
const FILL_SETTLE_MS = 400
const OUTCOME_POLL_MS = 1_000
const PAUSE_POLL_MS = 5_000
/** 提交后至少观察这么久，确保有机会捕捉到限流提示（即使用户把等待设得很短）。 */
const MIN_WATCH_MS = 5_000
/** 点击「重设」按钮后，等其解除限流的状态再硬导航。 */
const RESET_SETTLE_MS = 800

let kicked = false

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/** 提交后等待出图 / 检测限流的结果。 */
type Outcome =
  | { readonly kind: "ok" }
  | { readonly kind: "stopped" }
  | { readonly kind: "rate-limited"; readonly waitMs: number }

/**
 * 提交后在 windowMs 内轮询：命中限流则 rate-limited；运行状态被改则 stopped；
 * 窗口走完未见限流则视为本条已正常触发（ok）。
 */
async function watchOutcome(windowMs: number): Promise<Outcome> {
  const deadline = Date.now() + windowMs
  for (;;) {
    const rl = detectRateLimit(readPageText())
    if (rl.hit) return { kind: "rate-limited", waitMs: rl.waitMs }

    const remaining = deadline - Date.now()
    if (remaining <= 0) return { kind: "ok" }

    await sleep(Math.min(OUTCOME_POLL_MS, remaining))

    const state = await getState()
    if (state.status !== "running") return { kind: "stopped" }
  }
}

/**
 * 限流暂停循环：依据 resumeAt 等待，期间可被停止/重置打断。
 * 到点后回到 running、清空 resumeAt，点「重设」按钮解除限流，再硬导航重试
 * 当前未推进的那一条。先导航到新对话再重填，避免旧限流文案残留导致误判。
 */
async function pauseLoop(): Promise<void> {
  for (;;) {
    const state = await getState()
    if (state.status !== "paused") return // 被用户停止 / 重置

    const remaining = (state.resumeAt ?? 0) - Date.now()
    if (remaining <= 0) {
      await setState({ ...state, status: "running", resumeAt: undefined })
      if (clickResetButton()) await sleep(RESET_SETTLE_MS) // 解除限流（best effort）
      goToNewChat() // 下标未推进 → 新对话重试同一条
      return
    }
    await sleep(Math.min(PAUSE_POLL_MS, remaining))
  }
}

/** 进入限流暂停：记录恢复时刻并开始等待。不推进下标。 */
async function enterPause(waitMs: number): Promise<void> {
  const state = await getState()
  if (state.status !== "running") return // 等待窗口内被停止
  await setState({ ...state, status: "paused", resumeAt: Date.now() + waitMs })
  await pauseLoop()
}

/** 已处理完最后一条则置为 done，返回是否结束。 */
async function finishIfComplete(state: RunState): Promise<boolean> {
  if (isComplete(state)) {
    await setState({ ...state, status: "done" })
    return true
  }
  return false
}

/**
 * 处理本次页面加载对应的一条任务。仅在 status === "running" 时动作。
 * 每个页面加载只执行一次（kicked 守卫，避免重复触发）。
 */
export async function runOnLoad(): Promise<void> {
  if (kicked || !isChatGptTop()) return
  kicked = true

  let state = await getState()

  // 限流暂停中：继续等待重置（按 resumeAt 的剩余时间），不重新填词。
  if (state.status === "paused") {
    await pauseLoop()
    return
  }

  if (state.status !== "running") return

  if (await finishIfComplete(state)) return

  const editor = await waitForEditor(EDITOR_TIMEOUT_MS)
  if (!editor) return // 编辑器未出现（未登录/改版），保持 running，由用户决定停止

  const value = currentVariable(state)
  if (value === undefined) {
    await setState({ ...state, status: "done" })
    return
  }

  fillPrompt(editor, renderTemplate(state.config.template, value))
  await sleep(FILL_SETTLE_MS)

  const submitted = await submitPrompt(editor)
  if (!submitted) return // 提交失败，停在原地，不推进下标

  // 提交后观察出图 / 限流。窗口取「随机等待」与「最小观察时长」的较大者。
  const watchMs = Math.max(
    pickWaitMs(state.config.minWaitMs, state.config.maxWaitMs),
    MIN_WATCH_MS
  )
  const outcome = await watchOutcome(watchMs)

  if (outcome.kind === "stopped") return
  if (outcome.kind === "rate-limited") {
    await enterPause(outcome.waitMs) // 不推进下标，等重置后重试本条
    return
  }

  // 本条已正常触发：推进并持久化，避免重复同一条。
  state = advance(state)
  await setState(state)

  if (await finishIfComplete(state)) return

  goToNewChat() // 整页重载 → 下一次 runOnLoad 处理下一条
}
