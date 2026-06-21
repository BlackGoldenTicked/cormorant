// chatgpt.com 上注入的悬浮面板（右下角）。两个 tab：批量出图 / 导出对话。
//
// - 模块加载时调用 runOnLoad()：若处于 running 状态，自动续跑下一条。
// - 不碰 ChatGPT 侧边栏 DOM，配色随其明暗主题切换。

import { useEffect, useMemo, useRef, useState } from "react"
import type { CSSProperties } from "react"
import type { PlasmoCSConfig } from "plasmo"
import banner1 from "data-base64:../../assets/banner/1.jpg"
import banner2 from "data-base64:../../assets/banner/2.jpg"
import banner3 from "data-base64:../../assets/banner/3.jpg"
import banner4 from "data-base64:../../assets/banner/4.jpg"
import banner5 from "data-base64:../../assets/banner/5.jpg"
import banner6 from "data-base64:../../assets/banner/6.jpg"
import banner7 from "data-base64:../../assets/banner/7.jpg"

import { runOnLoad } from "~lib/engine"
import { makeStyles } from "~lib/panel-styles"
import { tokens, useTheme } from "~lib/theme"
import type { ThemeTokens } from "~lib/theme"
import { GenerateTab } from "~lib/generate-tab"
import { ExportTab } from "~lib/export-tab"
import { CleanupTab } from "~lib/cleanup-tab"
import { UiIcon } from "~lib/ui-icons"
import {
  claimPanelOwner,
  getCleanupState,
  getExportState,
  getState,
  refreshPanelOwner,
  watchCleanupState,
  watchExportState,
  watchState
} from "~lib/storage"
import type { CleanupRunState, ExportRunState } from "~lib/storage"
import type { RunState } from "~lib/types"

export const config: PlasmoCSConfig = {
  matches: ["https://chatgpt.com/*", "https://chat.openai.com/*"]
}

type Tab = "generate" | "export" | "cleanup"
type TaskKind = "generate" | "export" | "cleanup"

const BANNERS_BY_WEEKDAY = [
  banner1,
  banner2,
  banner3,
  banner4,
  banner5,
  banner6,
  banner7
] as const

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))

function runProgress(state: RunState | null): number {
  const total = state?.config.variables.length ?? 0
  if (total <= 0) return 0
  return clamp01((state?.index ?? 0) / total)
}

function exportProgress(state: ExportRunState | null): number {
  const total = state?.total ?? 0
  if (total <= 0) return 0
  const records = Object.values(state?.conversations ?? {})
  return clamp01(records.length / total)
}

function cleanupProgress(state: CleanupRunState | null): number {
  const total = state?.total ?? 0
  if (total <= 0) return 0
  return clamp01((state?.current ?? 0) / total)
}

function overallProgress(generate: number, exportPct: number, cleanupPct: number): number {
  const values = [generate, exportPct, cleanupPct].filter((value) => value > 0)
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function bannerForToday(): string {
  const day = new Date().getDay()
  return BANNERS_BY_WEEKDAY[day === 0 ? 6 : day - 1]
}

function conic(value: number, color: string, rest: string): string {
  const deg = Math.round(clamp01(value) * 360)
  return `conic-gradient(${color} 0deg ${deg}deg, ${rest} ${deg}deg 360deg)`
}

interface ProgressOrbProps {
  readonly generate: number
  readonly exportPct: number
  readonly cleanupPct: number
  readonly theme: ThemeTokens
  readonly active: boolean
  readonly fading: ReadonlySet<TaskKind>
  readonly children: React.ReactNode
}

function ProgressFrame({
  generate,
  exportPct,
  cleanupPct,
  theme,
  active,
  fading,
  children
}: ProgressOrbProps) {
  const showGenerate = active || fading.has("generate")
  const showExport = active || fading.has("export")
  const showCleanup = active || fading.has("cleanup")
  const shellActive = showGenerate || showExport || showCleanup
  const ringAnimation = (kind: TaskKind): string | undefined =>
    fading.has(kind) ? "cormorant-ring-fade 980ms ease-out forwards" : undefined
  const frame: CSSProperties = {
    position: "fixed",
    right: "17px",
    bottom: "17px",
    zIndex: 2147483647,
    filter: shellActive ? "drop-shadow(0 0 24px rgba(93,214,44,0.18))" : "none",
    transition: "filter 240ms ease"
  }
  const content: CSSProperties = {
    position: "relative",
    zIndex: 1
  }
  const ringBase = (inset: number, radius: number): CSSProperties =>
    ({
      position: "absolute",
      inset: `${inset}px`,
      zIndex: 0,
      padding: "3px",
      borderRadius: `${radius}px`,
      pointerEvents: "none",
      WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
      WebkitMaskComposite: "xor",
      maskComposite: "exclude"
    } as CSSProperties)
  const generateRing: CSSProperties = {
    ...ringBase(-9, 20),
    background: conic(fading.has("generate") ? 1 : generate, "#5dd62c", "rgba(248,248,248,0.13)"),
    animation: ringAnimation("generate")
  }
  const exportRing: CSSProperties = {
    ...ringBase(-6, 18),
    background: conic(fading.has("export") ? 1 : exportPct, "#337418", "rgba(248,248,248,0.11)"),
    animation: ringAnimation("export")
  }
  const cleanupRing: CSSProperties = {
    ...ringBase(-3, 16),
    background: conic(fading.has("cleanup") ? 1 : cleanupPct, "#f8f8f8", "rgba(248,248,248,0.09)"),
    animation: ringAnimation("cleanup")
  }
  const dotBase: CSSProperties = {
    position: "absolute",
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    top: "-3px",
    boxShadow: `0 0 0 2px ${theme.bg}, 0 0 12px currentColor`
  }

  return (
    <div style={frame}>
      {showGenerate && <span style={generateRing} />}
      {showExport && <span style={exportRing} />}
      {showCleanup && <span style={cleanupRing} />}
      {shellActive && (
        <>
          {showGenerate && (
            <span
              style={{
                ...dotBase,
                right: "52px",
                color: "#5dd62c",
                background: "#5dd62c",
                animation: ringAnimation("generate")
              }}
            />
          )}
          {showExport && (
            <span
              style={{
                ...dotBase,
                right: "36px",
                color: "#337418",
                background: "#337418",
                animation: ringAnimation("export")
              }}
            />
          )}
          {showCleanup && (
            <span
              style={{
                ...dotBase,
                right: "20px",
                color: "#f8f8f8",
                background: "#f8f8f8",
                animation: ringAnimation("cleanup")
              }}
            />
          )}
        </>
      )}
      <div style={content}>{children}</div>
    </div>
  )
}

const panelMotionCss = `
@keyframes cormorant-flow-border {
  0% { background-position: 0 0, 0% 50%; }
  100% { background-position: 0 0, 100% 50%; }
}
@keyframes cormorant-ring-fade {
  0% { opacity: 1; }
  100% { opacity: 0; }
}
@keyframes cormorant-party-pop {
  0% {
    opacity: 0;
    transform: translate3d(-50%, -50%, 0) scale(0.52) rotate(-8deg);
  }
  16% { opacity: 1; }
  100% {
    opacity: 0;
    transform: translate3d(calc(-50% + var(--tx)), calc(-50% + var(--ty)), 0) scale(var(--s)) rotate(var(--r));
  }
}
@media (prefers-reduced-motion: reduce) {
  .cormorant-party-emoji { animation-duration: 1ms !important; }
}
`

const bannerStyle: CSSProperties = {
  position: "relative",
  flex: "0 0 auto",
  height: "200px",
  backgroundSize: "cover",
  backgroundPosition: "center",
  overflow: "hidden"
}

const bannerShadeStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  background:
    "linear-gradient(180deg, rgba(15,15,15,0.18), rgba(15,15,15,0.08) 42%, rgba(15,15,15,0.58))",
  pointerEvents: "none"
}

const bannerHeaderStyle: CSSProperties = {
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "12px 14px"
}

const bannerTabsStyle: CSSProperties = {
  position: "absolute",
  left: "14px",
  right: "14px",
  bottom: "14px",
  zIndex: 1,
  display: "grid",
  gridTemplateColumns: "repeat(3, 1fr)",
  gap: "8px"
}

const partyPieces = [
  ["-118px", "-58px", "-22deg", "0.9"],
  ["-88px", "-104px", "18deg", "0.82"],
  ["-42px", "-126px", "-38deg", "1"],
  ["18px", "-118px", "32deg", "0.88"],
  ["76px", "-92px", "-18deg", "0.94"],
  ["118px", "-48px", "26deg", "0.84"],
  ["96px", "26px", "54deg", "0.78"],
  ["42px", "74px", "-30deg", "0.86"],
  ["-24px", "82px", "16deg", "0.8"],
  ["-86px", "46px", "-52deg", "0.74"],
  ["0px", "-42px", "0deg", "1.16"],
  ["58px", "-18px", "-12deg", "0.72"]
] as const

function CompletionBurst({ id }: { readonly id: number }) {
  return (
    <div
      key={id}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        overflow: "hidden",
        borderRadius: "14px",
        zIndex: 4
      }}>
      {partyPieces.map(([tx, ty, r, s], index) => (
        <span
          key={`${id}-${index}`}
          className="cormorant-party-emoji"
          style={
            {
              position: "absolute",
              left: "50%",
              top: index === 10 ? "42%" : "48%",
              fontSize: index === 10 ? "24px" : "16px",
              lineHeight: 1,
              filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.16))",
              "--tx": tx,
              "--ty": ty,
              "--r": r,
              "--s": s,
              animation: `cormorant-party-pop 860ms cubic-bezier(.16,.86,.22,1) ${
                index * 18
              }ms forwards`
            } as CSSProperties
          }>
          🎉
        </span>
      ))}
    </div>
  )
}

function PanelContent() {
  const theme = useTheme()
  const themeTokens = useMemo(() => tokens(theme), [theme])
  const styles = useMemo(() => makeStyles(themeTokens), [themeTokens])

  const [collapsed, setCollapsed] = useState(true)
  const [tab, setTab] = useState<Tab>("generate")
  const [runState, setRunState] = useState<RunState | null>(null)
  const [exportState, setExportState] = useState<ExportRunState | null>(null)
  const [cleanupState, setCleanupState] = useState<CleanupRunState | null>(null)
  const [fadingTasks, setFadingTasks] = useState<ReadonlySet<TaskKind>>(new Set())
  const [burstId, setBurstId] = useState(0)
  const previousStatuses = useRef<{
    readonly generate?: RunState["status"]
    readonly export?: ExportRunState["status"]
    readonly cleanup?: CleanupRunState["status"]
  } | null>(null)
  const fadeTimers = useRef<number[]>([])

  useEffect(() => {
    void getState().then(setRunState)
    void getExportState().then(setExportState)
    void getCleanupState().then(setCleanupState)
    const unwatchRun = watchState(setRunState)
    const unwatchExport = watchExportState(setExportState)
    const unwatchCleanup = watchCleanupState(setCleanupState)
    return () => {
      unwatchRun()
      unwatchExport()
      unwatchCleanup()
    }
  }, [])

  useEffect(() => {
    return () => {
      for (const timer of fadeTimers.current) window.clearTimeout(timer)
      fadeTimers.current = []
    }
  }, [])

  const triggerCompletion = (kind: TaskKind) => {
    setFadingTasks((prev) => new Set(prev).add(kind))
    setBurstId((value) => value + 1)
    const timer = window.setTimeout(() => {
      setFadingTasks((prev) => {
        const next = new Set(prev)
        next.delete(kind)
        return next
      })
    }, 1050)
    fadeTimers.current.push(timer)
  }

  useEffect(() => {
    const current = {
      generate: runState?.status,
      export: exportState?.status,
      cleanup: cleanupState?.status
    }
    const previous = previousStatuses.current
    if (previous) {
      const generateWasActive =
        previous.generate === "running" ||
        previous.generate === "paused" ||
        previous.generate === "manual-paused"
      const exportWasActive = previous.export === "running" || previous.export === "paused"
      const cleanupWasActive = previous.cleanup === "running" || previous.cleanup === "paused"

      if (generateWasActive && current.generate === "done") triggerCompletion("generate")
      if (exportWasActive && current.export === "done") triggerCompletion("export")
      if (cleanupWasActive && current.cleanup === "done") triggerCompletion("cleanup")
    }
    previousStatuses.current = current
  }, [runState?.status, exportState?.status, cleanupState?.status])

  const generatePct = runProgress(runState)
  const exportPct = exportProgress(exportState)
  const cleanupPct = cleanupProgress(cleanupState)
  const totalPct = overallProgress(generatePct, exportPct, cleanupPct)
  const banner = useMemo(bannerForToday, [])
  const hasActiveTask =
    runState?.status === "running" ||
    runState?.status === "paused" ||
    runState?.status === "manual-paused" ||
    exportState?.status === "running" ||
    exportState?.status === "paused" ||
    cleanupState?.status === "running" ||
    cleanupState?.status === "paused"

  if (collapsed) {
    return (
      <>
        <style>{panelMotionCss}</style>
        <button
          type="button"
          style={{
            ...styles.collapsedPill,
            width: totalPct > 0 ? "auto" : "42px",
            height: "42px",
            padding: totalPct > 0 ? styles.collapsedPill.padding : "0",
            justifyContent: "center"
          }}
          onClick={() => setCollapsed(false)}>
          <UiIcon name="spark" style={{ width: "17px", height: "17px" }} />
          {totalPct > 0 && (
            <span style={{ fontVariantNumeric: "tabular-nums", opacity: 0.72 }}>
              {Math.round(totalPct * 100)}%
            </span>
          )}
        </button>
      </>
    )
  }

  const tabStyle = (id: Tab) =>
    id === tab
      ? {
          ...styles.tab,
          ...styles.tabActive,
          border: "1px solid rgba(93,214,44,0.38)",
          color: "#f8f8f8",
          background: "rgba(32,32,32,0.82)",
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)"
        }
      : {
          ...styles.tab,
          border: "1px solid rgba(248,248,248,0.2)",
          color: "rgba(248,248,248,0.86)",
          background: "rgba(248,248,248,0.18)",
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)",
          boxShadow: "inset 0 1px 0 rgba(248,248,248,0.22)"
        }

  return (
    <ProgressFrame
      generate={generatePct}
      exportPct={exportPct}
      cleanupPct={cleanupPct}
      theme={themeTokens}
      active={hasActiveTask}
      fading={fadingTasks}>
    <style>{panelMotionCss}</style>
    <div
      style={{
        ...styles.container,
        position: "relative",
        right: "auto",
        bottom: "auto",
        zIndex: "auto"
      }}>
      {burstId > 0 && <CompletionBurst id={burstId} />}
      <div style={{ ...bannerStyle, backgroundImage: `url(${banner})` }}>
        <div style={bannerShadeStyle} />
        <div style={bannerHeaderStyle}>
          <span
            style={{
              ...styles.title,
              color: "#f8f8f8",
              textShadow: "0 2px 14px rgba(0,0,0,0.45)"
            }}>
            <span>鸬鹚 Cormorant</span>
            {totalPct > 0 && (
              <span style={{ fontSize: "12px", color: "inherit", opacity: 0.72 }}>
                {Math.round(totalPct * 100)}%
              </span>
            )}
          </span>
          <button
            type="button"
            style={{
              ...styles.iconBtn,
              color: "#f8f8f8",
              background: "rgba(15,15,15,0.28)",
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)"
            }}
            title="收起"
            onClick={() => setCollapsed(true)}>
            —
          </button>
        </div>

        <div style={bannerTabsStyle}>
          <button type="button" style={tabStyle("generate")} onClick={() => setTab("generate")}>
            <span style={styles.iconText}>
              <UiIcon name="camera" />
              批量出图
            </span>
          </button>
          <button type="button" style={tabStyle("export")} onClick={() => setTab("export")}>
            <span style={styles.iconText}>
              <UiIcon name="archive" />
              导出对话
            </span>
          </button>
          <button type="button" style={tabStyle("cleanup")} onClick={() => setTab("cleanup")}>
            <span style={styles.iconText}>
              <UiIcon name="trash" />
              清理对话
            </span>
          </button>
        </div>
      </div>

      <div style={styles.body}>
        <div style={{ display: tab === "generate" ? "contents" : "none" }}>
          <GenerateTab styles={styles} />
        </div>
        <div style={{ display: tab === "export" ? "contents" : "none" }}>
          <ExportTab styles={styles} />
        </div>
        <div style={{ display: tab === "cleanup" ? "contents" : "none" }}>
          <CleanupTab styles={styles} />
        </div>
      </div>
    </div>
    </ProgressFrame>
  )
}

function panelInstanceId(): string {
  const key = "i2m:panelInstanceId"
  const existing = window.sessionStorage.getItem(key)
  if (existing) return existing
  const id = crypto.randomUUID()
  window.sessionStorage.setItem(key, id)
  return id
}

function Panel() {
  const [owner, setOwner] = useState(false)
  const id = useMemo(panelInstanceId, [])

  useEffect(() => {
    let active = true
    let heartbeat: number | null = null
    let retry: number | null = null

    const becomeOwner = () => {
      if (!active) return
      setOwner(true)
      void runOnLoad()
      heartbeat = window.setInterval(async () => {
        const ok = await refreshPanelOwner(id)
        if (!ok && active) setOwner(false)
      }, 2000)
    }

    const tryClaim = async () => {
      const ok = await claimPanelOwner(id)
      if (ok) {
        becomeOwner()
        return
      }
      retry = window.setTimeout(() => void tryClaim(), 2500)
    }

    void tryClaim()

    return () => {
      active = false
      if (heartbeat !== null) window.clearInterval(heartbeat)
      if (retry !== null) window.clearTimeout(retry)
    }
  }, [id])

  return owner ? <PanelContent /> : null
}

export default Panel
