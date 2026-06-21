// 「批量出图」tab：模板 / 变量 / 等待时间 + 开始/停止/重置。
// 从原 contents/automator.tsx 抽出，作为统一面板的一个 tab。

import { useEffect, useMemo, useState } from "react"

import { PLACEHOLDER, parseVariables, type ConfigDraft } from "~lib/core"
import { clearRun, pauseRun, resetRun, resumeRun, startRun, stopRun } from "~lib/controls"
import { getState, watchState } from "~lib/storage"
import type { RunState } from "~lib/types"
import {
  dotStyle,
  STATUS_COLOR,
  STATUS_LABEL,
  type PanelStyles
} from "~lib/panel-styles"
import { UiIcon } from "~lib/ui-icons"

const DEFAULT_TEMPLATE = `生成一张图片：${PLACEHOLDER}`

/** 将剩余毫秒格式化为「x 小时 y 分」/「y 分 z 秒」，供限流倒计时展示。 */
function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`
  return `${seconds} 秒`
}

interface GenerateTabProps {
  readonly styles: PanelStyles
}

export function GenerateTab({ styles }: GenerateTabProps) {
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE)
  const [variablesRaw, setVariablesRaw] = useState("")
  const [minWaitSec, setMinWaitSec] = useState(10)
  const [maxWaitSec, setMaxWaitSec] = useState(15)
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<RunState | null>(null)

  // 载入上次配置 + 订阅运行状态变化。
  useEffect(() => {
    let active = true
    void getState().then((s) => {
      if (!active) return
      setState(s)
      if (s.config.template) setTemplate(s.config.template)
      if (s.config.variables.length > 0) {
        setVariablesRaw(s.config.variables.join("\n"))
      }
      if (s.config.minWaitMs) setMinWaitSec(Math.round(s.config.minWaitMs / 1000))
      if (s.config.maxWaitMs) setMaxWaitSec(Math.round(s.config.maxWaitMs / 1000))
    })
    const unwatch = watchState((s) => active && setState(s))
    return () => {
      active = false
      unwatch()
    }
  }, [])

  const status = state?.status ?? "idle"
  const running = status === "running"
  const paused = status === "paused"
  const manualPaused = status === "manual-paused"
  const busy = running || paused
  const total = useMemo(() => parseVariables(variablesRaw).length, [variablesRaw])
  const done = state?.index ?? 0

  // 限流暂停时每秒刷新一次，用于倒计时展示。
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!paused) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [paused])
  const remainingMs = paused ? (state?.resumeAt ?? 0) - now : 0

  const handleStart = async () => {
    setError(null)
    const draft: ConfigDraft = { template, variablesRaw, minWaitSec, maxWaitSec }
    const result = await startRun(draft)
    if (result.ok === false) setError(result.error)
  }

  const handleClear = async () => {
    setError(null)
    setTemplate("")
    setVariablesRaw("")
    setMinWaitSec(10)
    setMaxWaitSec(15)
    await clearRun()
  }

  return (
    <>
      <div>
        <label style={styles.label}>提示词模板（用 {PLACEHOLDER} 代表变量）</label>
        <textarea
          style={{ ...styles.textarea, minHeight: "120px" }}
          value={template}
          disabled={busy}
          onChange={(e) => setTemplate(e.target.value)}
          placeholder={`生成一张图片：${PLACEHOLDER}`}
        />
      </div>

      <div>
        <label style={styles.label}>变量（每行一个 · 共 {total} 条）</label>
        <textarea
          style={{ ...styles.textarea, minHeight: "300px" }}
          value={variablesRaw}
          disabled={busy}
          onChange={(e) => setVariablesRaw(e.target.value)}
          placeholder={"一只猫\n一只狗\n一只鸟"}
        />
      </div>

      <div style={styles.row}>
        <div style={{ flex: 1 }}>
          <label style={styles.label}>最短等待(秒)</label>
          <input
            type="number"
            min={1}
            style={styles.numInput}
            value={minWaitSec}
            disabled={busy}
            onChange={(e) => setMinWaitSec(Number(e.target.value))}
          />
        </div>
        <div style={{ flex: 1 }}>
          <label style={styles.label}>最长等待(秒)</label>
          <input
            type="number"
            min={1}
            style={styles.numInput}
            value={maxWaitSec}
            disabled={busy}
            onChange={(e) => setMaxWaitSec(Number(e.target.value))}
          />
        </div>
      </div>

      {error && <div style={styles.error}>{error}</div>}

      <div style={styles.statusRow}>
        <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span style={dotStyle(STATUS_COLOR[status])} />
          状态：
          <span style={{ color: STATUS_COLOR[status], fontWeight: 600 }}>
            {STATUS_LABEL[status]}
          </span>
        </span>
        <span style={styles.progress}>
          {done} / {busy ? state?.config.variables.length ?? total : total}
        </span>
      </div>

      {paused && (
        <div style={styles.notice}>
          <span style={styles.iconHint}>
            <UiIcon name="clock" />
            已触发出图限流，约 {formatRemaining(remainingMs)} 后自动续跑（重试当前这一条）。
          </span>
        </div>
      )}

      <div style={styles.row}>
        {running ? (
          <>
            <button type="button" style={styles.ghostBtn} onClick={() => void pauseRun()}>
              <span style={styles.iconText}>
                <UiIcon name="pause" />
                暂停
              </span>
            </button>
            <button type="button" style={styles.stopBtn} onClick={() => void stopRun()}>
              <span style={styles.iconText}>
                <UiIcon name="stop" />
                停止
              </span>
            </button>
          </>
        ) : paused ? (
          <button type="button" style={styles.stopBtn} onClick={() => void stopRun()}>
            <span style={styles.iconText}>
              <UiIcon name="stop" />
              停止
            </span>
          </button>
        ) : manualPaused ? (
          <>
            <button type="button" style={styles.primaryBtn} onClick={() => void resumeRun()}>
              <span style={styles.iconText}>
                <UiIcon name="play" />
                继续
              </span>
            </button>
            <button type="button" style={styles.stopBtn} onClick={() => void stopRun()}>
              <span style={styles.iconText}>
                <UiIcon name="stop" />
                停止
              </span>
            </button>
          </>
        ) : (
          <button type="button" style={styles.primaryBtn} onClick={() => void handleStart()}>
            <span style={styles.iconText}>
              <UiIcon name="camera" />
              开始批量出图
            </span>
          </button>
        )}
        {!busy && (
          <button type="button" style={styles.ghostBtn} onClick={() => void handleClear()}>
            <span style={styles.iconText}>
              <UiIcon name="spark" />
              新任务
            </span>
          </button>
        )}
        {!busy && (status === "stopped" || status === "done") && (
          <button type="button" style={styles.ghostBtn} onClick={() => void resetRun()}>
            <span style={styles.iconText}>
              <UiIcon name="refresh" />
              重置
            </span>
          </button>
        )}
      </div>

      <div style={styles.hint}>
        <span style={styles.iconHint}>
          <UiIcon name="info" />
          运行中会自动新建对话、逐条填入并回车触发出图，每轮随机等待 {minWaitSec}–
          {maxWaitSec} 秒；若触发限流会自动暂停并按重置时间续跑。
        </span>
      </div>
    </>
  )
}
