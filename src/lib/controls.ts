// 面板触发的运行控制：开始 / 停止 / 重置。
// 在系统边界用 buildConfig 做输入验证，再落库并驱动引擎。

import { goToNewChat } from "./chatgpt-dom"
import { buildConfig, defaultState } from "./core"
import type { ConfigDraft } from "./core"
import { getState, setState } from "./storage"

export type StartResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string }

/** 校验草稿 → 置为 running 从第 0 条开始 → 硬导航到新对话启动循环。 */
export async function startRun(draft: ConfigDraft): Promise<StartResult> {
  const built = buildConfig(draft)
  if (!built.ok) return built
  await setState({ status: "running", index: 0, config: built.config })
  goToNewChat()
  return { ok: true }
}

/** 停止：标记 stopped，等待中的引擎会在下一次轮询时退出。 */
export async function stopRun(): Promise<void> {
  const state = await getState()
  await setState({ ...state, status: "stopped" })
}

/** 手动暂停：保留配置和下标，不自动继续。 */
export async function pauseRun(): Promise<void> {
  const state = await getState()
  if (state.status === "running") await setState({ ...state, status: "manual-paused" })
}

/** 继续手动暂停的任务：从当前下标续跑。 */
export async function resumeRun(): Promise<void> {
  const state = await getState()
  if (state.status !== "manual-paused") return
  await setState({ ...state, status: "running" })
  goToNewChat()
}

/** 重置：回到 idle 并清零下标，保留配置便于再次开始。 */
export async function resetRun(): Promise<void> {
  const state = await getState()
  await setState({ ...state, status: "idle", index: 0 })
}

/** 清空：丢弃配置与进度，回到全新任务状态。 */
export async function clearRun(): Promise<void> {
  await setState(defaultState())
}
