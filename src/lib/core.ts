// 纯函数核心逻辑：变量解析、模板渲染、等待时长、状态推进。
// 全部不可变、无副作用，便于单元测试。

import type { RunConfig, RunState } from "./types"

/** 模板中代表动态变量的占位符。 */
export const PLACEHOLDER = "{{var}}"

export const DEFAULT_MIN_WAIT_MS = 10_000
export const DEFAULT_MAX_WAIT_MS = 15_000

/** 出图触发限流时，若页面未给出重置时间，默认等待 4 小时再续跑。 */
export const RATE_LIMIT_DEFAULT_WAIT_MS = 4 * 60 * 60 * 1000

/**
 * 限流提示的特征子串（小写）。ChatGPT 原文形如：
 * "You've hit the plus plan limit for image generations requests.
 *  You can create more images when the limit resets in 2 hours 35 minutes."
 * 取 "limit for image generation" 可同时匹配单复数，且不受套餐名变化影响。
 */
export const RATE_LIMIT_MARKER = "limit for image generation"

const HOURS_RE = /(\d+)\s*hours?/i
const MINUTES_RE = /(\d+)\s*minutes?/i

/**
 * 从限流提示文本中解析「重置剩余时长」（毫秒）。
 * 支持 "45 minutes"、"2 hours 35 minutes"、"1 hour"，对无空格的 "2hours" 也兼容。
 * 未发现任何时间数字时返回 null（交由调用方决定回退值）。
 */
export function parseResetWaitMs(text: string): number | null {
  const hours = HOURS_RE.exec(text)
  const minutes = MINUTES_RE.exec(text)
  if (!hours && !minutes) return null
  const h = hours ? Number(hours[1]) : 0
  const m = minutes ? Number(minutes[1]) : 0
  return (h * 60 + m) * 60_000
}

/** 限流检测结果。 */
export interface RateLimitMatch {
  /** 文本是否命中限流提示。 */
  readonly hit: boolean
  /** 建议等待毫秒数：解析到时间则用之，否则用 4 小时默认值。 */
  readonly waitMs: number
}

/**
 * 在页面文本中检测出图限流提示并给出建议等待时长。纯函数，便于单测。
 */
export function detectRateLimit(text: string): RateLimitMatch {
  if (!text.toLowerCase().includes(RATE_LIMIT_MARKER)) {
    return { hit: false, waitMs: 0 }
  }
  const parsed = parseResetWaitMs(text)
  return { hit: true, waitMs: parsed ?? RATE_LIMIT_DEFAULT_WAIT_MS }
}

/** 将多行文本解析为变量列表：按行拆分、去空白、丢空行。 */
export function parseVariables(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

/** 用变量值替换模板中的全部占位符（按字面量替换，避免正则注入）。 */
export function renderTemplate(template: string, value: string): string {
  return template.split(PLACEHOLDER).join(value)
}

/** 在 [min, max] 闭区间内取一个整数毫秒；可注入随机源以便测试。 */
export function pickWaitMs(
  min: number,
  max: number,
  rnd: () => number = Math.random
): number {
  const lo = Math.min(min, max)
  const hi = Math.max(min, max)
  return Math.round(lo + rnd() * (hi - lo))
}

/** 当前下标对应的变量值，越界返回 undefined。 */
export function currentVariable(state: RunState): string | undefined {
  return state.config.variables[state.index]
}

/** 是否已处理完所有变量。 */
export function isComplete(state: RunState): boolean {
  return state.index >= state.config.variables.length
}

/** 返回下标 +1 的新状态对象（不改动入参）。 */
export function advance(state: RunState): RunState {
  return { ...state, index: state.index + 1 }
}

/** 默认空配置。 */
export function defaultConfig(): RunConfig {
  return {
    template: "",
    variables: [],
    minWaitMs: DEFAULT_MIN_WAIT_MS,
    maxWaitMs: DEFAULT_MAX_WAIT_MS
  }
}

/** 默认空闲状态。 */
export function defaultState(): RunState {
  return { status: "idle", index: 0, config: defaultConfig() }
}

/** 面板填写的原始草稿（等待时间以秒为单位，更贴近 UI）。 */
export interface ConfigDraft {
  readonly template: string
  readonly variablesRaw: string
  readonly minWaitSec: number
  readonly maxWaitSec: number
}

export type BuildResult =
  | { readonly ok: true; readonly config: RunConfig }
  | { readonly ok: false; readonly error: string }

/** 校验并构建运行配置。纯函数，便于在系统边界做输入验证。 */
export function buildConfig(draft: ConfigDraft): BuildResult {
  if (!draft.template.includes(PLACEHOLDER)) {
    return { ok: false, error: `模板必须包含占位符 ${PLACEHOLDER}` }
  }
  const variables = parseVariables(draft.variablesRaw)
  if (variables.length === 0) {
    return { ok: false, error: "请至少提供一行变量（txt 每行一个）" }
  }
  if (!Number.isFinite(draft.minWaitSec) || !Number.isFinite(draft.maxWaitSec)) {
    return { ok: false, error: "等待时间必须是数字" }
  }
  if (draft.minWaitSec < 1) {
    return { ok: false, error: "最短等待时间不得小于 1 秒" }
  }
  if (draft.maxWaitSec < draft.minWaitSec) {
    return { ok: false, error: "最长等待时间不得小于最短等待时间" }
  }
  return {
    ok: true,
    config: {
      template: draft.template,
      variables,
      minWaitMs: Math.round(draft.minWaitSec * 1000),
      maxWaitMs: Math.round(draft.maxWaitSec * 1000)
    }
  }
}
