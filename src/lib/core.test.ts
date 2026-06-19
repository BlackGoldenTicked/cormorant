import { describe, expect, it } from "vitest"

import {
  PLACEHOLDER,
  RATE_LIMIT_DEFAULT_WAIT_MS,
  advance,
  buildConfig,
  currentVariable,
  detectRateLimit,
  isComplete,
  parseResetWaitMs,
  parseVariables,
  pickWaitMs,
  renderTemplate
} from "./core"
import type { ConfigDraft } from "./core"
import type { RunState } from "./types"

const makeState = (over: Partial<RunState> = {}): RunState => ({
  status: "running",
  index: 0,
  config: {
    template: `画一只 ${PLACEHOLDER}`,
    variables: ["猫", "狗", "鸟"],
    minWaitMs: 10_000,
    maxWaitMs: 15_000
  },
  ...over
})

describe("parseVariables", () => {
  it("按行拆分并去除首尾空白", () => {
    expect(parseVariables("猫\n狗\n鸟")).toEqual(["猫", "狗", "鸟"])
    expect(parseVariables("  猫  \n 狗 ")).toEqual(["猫", "狗"])
  })

  it("丢弃空行与纯空白行", () => {
    expect(parseVariables("猫\n\n  \n狗\n")).toEqual(["猫", "狗"])
  })

  it("兼容 CRLF 换行", () => {
    expect(parseVariables("猫\r\n狗")).toEqual(["猫", "狗"])
  })

  it("空字符串得到空数组", () => {
    expect(parseVariables("")).toEqual([])
    expect(parseVariables("   \n  ")).toEqual([])
  })
})

describe("renderTemplate", () => {
  it("替换全部占位符", () => {
    expect(renderTemplate(`${PLACEHOLDER} 和 ${PLACEHOLDER}`, "猫")).toBe("猫 和 猫")
  })

  it("无占位符时原样返回", () => {
    expect(renderTemplate("固定文案", "猫")).toBe("固定文案")
  })

  it("变量含特殊正则字符也安全", () => {
    expect(renderTemplate(`图：${PLACEHOLDER}`, "$1.*")).toBe("图：$1.*")
  })
})

describe("pickWaitMs", () => {
  it("落在闭区间内", () => {
    for (let i = 0; i < 100; i++) {
      const ms = pickWaitMs(10_000, 15_000)
      expect(ms).toBeGreaterThanOrEqual(10_000)
      expect(ms).toBeLessThanOrEqual(15_000)
    }
  })

  it("随机源为 0 取下界、近 1 取上界", () => {
    expect(pickWaitMs(10_000, 15_000, () => 0)).toBe(10_000)
    expect(pickWaitMs(10_000, 15_000, () => 0.999999)).toBe(15_000)
  })

  it("上下界传反也能归一", () => {
    expect(pickWaitMs(15_000, 10_000, () => 0)).toBe(10_000)
  })
})

describe("state helpers", () => {
  it("currentVariable 返回当前下标的值", () => {
    expect(currentVariable(makeState({ index: 1 }))).toBe("狗")
  })

  it("越界时 currentVariable 为 undefined", () => {
    expect(currentVariable(makeState({ index: 3 }))).toBeUndefined()
  })

  it("isComplete 在下标到达末尾时为真", () => {
    expect(isComplete(makeState({ index: 2 }))).toBe(false)
    expect(isComplete(makeState({ index: 3 }))).toBe(true)
  })

  it("advance 返回下标加一的新对象且不改原对象", () => {
    const s = makeState({ index: 1 })
    const next = advance(s)
    expect(next.index).toBe(2)
    expect(s.index).toBe(1)
    expect(next).not.toBe(s)
  })
})

describe("parseResetWaitMs", () => {
  it("解析「仅分钟」", () => {
    expect(parseResetWaitMs("resets in 45 minutes.")).toBe(45 * 60_000)
  })

  it("解析「小时 + 分钟」", () => {
    expect(parseResetWaitMs("resets in 2 hours 35 minutes.")).toBe(
      (2 * 60 + 35) * 60_000
    )
  })

  it("解析单数 hour / minute", () => {
    expect(parseResetWaitMs("in 1 hour 1 minute")).toBe((60 + 1) * 60_000)
  })

  it("兼容数字与单位无空格", () => {
    expect(parseResetWaitMs("in 2hours 5minutes")).toBe((2 * 60 + 5) * 60_000)
  })

  it("无任何时间数字返回 null", () => {
    expect(parseResetWaitMs("when the limit resets")).toBeNull()
  })
})

describe("detectRateLimit", () => {
  const message =
    "You've hit the plus plan limit for image generations requests. " +
    "You can create more images when the limit resets in 3 hours 10 minutes."

  it("命中限流提示并采用解析出的时间", () => {
    const r = detectRateLimit(message)
    expect(r.hit).toBe(true)
    expect(r.waitMs).toBe((3 * 60 + 10) * 60_000)
  })

  it("命中但无时间时回退到 4 小时默认值", () => {
    const r = detectRateLimit("the limit for image generations requests")
    expect(r.hit).toBe(true)
    expect(r.waitMs).toBe(RATE_LIMIT_DEFAULT_WAIT_MS)
  })

  it("普通文本不误判", () => {
    const r = detectRateLimit("这是一张猫的图片，已生成完毕。")
    expect(r.hit).toBe(false)
    expect(r.waitMs).toBe(0)
  })

  it("匹配大小写不敏感", () => {
    expect(detectRateLimit("LIMIT FOR IMAGE GENERATION").hit).toBe(true)
  })
})

describe("buildConfig", () => {
  const draft = (over: Partial<ConfigDraft> = {}): ConfigDraft => ({
    template: `画一只 ${PLACEHOLDER}`,
    variablesRaw: "猫\n狗",
    minWaitSec: 10,
    maxWaitSec: 15,
    ...over
  })

  it("合法草稿构建出毫秒级配置", () => {
    const r = buildConfig(draft())
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.config.variables).toEqual(["猫", "狗"])
      expect(r.config.minWaitMs).toBe(10_000)
      expect(r.config.maxWaitMs).toBe(15_000)
    }
  })

  it("缺少占位符报错", () => {
    const r = buildConfig(draft({ template: "固定文案" }))
    expect(r.ok).toBe(false)
  })

  it("无变量行报错", () => {
    const r = buildConfig(draft({ variablesRaw: "  \n  " }))
    expect(r.ok).toBe(false)
  })

  it("最短小于 1 秒报错", () => {
    expect(buildConfig(draft({ minWaitSec: 0 })).ok).toBe(false)
  })

  it("最长小于最短报错", () => {
    expect(buildConfig(draft({ minWaitSec: 15, maxWaitSec: 10 })).ok).toBe(false)
  })
})
