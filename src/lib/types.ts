// 所有共享类型定义。

/** 运行状态机。paused = 出图限流等待；manual-paused = 用户手动暂停。 */
export type RunStatus = "idle" | "running" | "paused" | "manual-paused" | "stopped" | "done"

/** 一次批量任务的不可变配置。 */
export interface RunConfig {
  /** 提示词模板，内含占位符（见 core.PLACEHOLDER）。 */
  readonly template: string
  /** 逐行解析出的变量值，一项对应一次调用。 */
  readonly variables: readonly string[]
  /** 每轮之间等待区间下界（毫秒）。 */
  readonly minWaitMs: number
  /** 每轮之间等待区间上界（毫秒）。 */
  readonly maxWaitMs: number
}

/** 持久化的运行状态。导航/刷新后据此续跑。 */
export interface RunState {
  readonly status: RunStatus
  readonly config: RunConfig
  /** 下一个待处理变量的下标。 */
  readonly index: number
  /**
   * 限流暂停时的「恢复时刻」（epoch 毫秒）。仅在 status === "paused" 时有意义。
   * 持久化此值，刷新/重载后据剩余时间继续等待，而非从头计时。
   */
  readonly resumeAt?: number
}
