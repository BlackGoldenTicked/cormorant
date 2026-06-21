// 统一悬浮面板的内联样式工厂。面板挂在 Shadow DOM 内，用内联样式与页面彻底隔离。
// 配色随 ChatGPT 主题切换（见 ~lib/theme），力求与 ChatGPT 自身 UI 融为一体。

import type { CSSProperties } from "react"

import type { ThemeTokens } from "./theme"

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

export type PanelStyles = ReturnType<typeof makeStyles>

/** 依据主题令牌构造全套面板样式。 */
export function makeStyles(t: ThemeTokens) {
  const styles = {
    container: {
      position: "fixed",
      right: "20px",
      bottom: "20px",
      zIndex: 2147483647,
      width: "384px",
      maxHeight: "min(860px, 92vh)",
      display: "flex",
      flexDirection: "column",
      fontFamily: FONT,
      fontSize: "13px",
      color: t.text,
      background:
        "linear-gradient(180deg, #0f0f0f 0%, #151515 42%, #0f0f0f 100%)",
      border: `1px solid ${t.border}`,
      borderRadius: "20px",
      boxShadow: t.shadow,
      overflow: "hidden"
    },
    header: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "12px 16px",
      borderBottom: `1px solid ${t.border}`,
      flex: "0 0 auto"
    },
    title: {
      fontWeight: 600,
      fontSize: "14px",
      display: "flex",
      gap: "8px",
      alignItems: "center"
    },
    iconBtn: {
      border: "none",
      background: "transparent",
      color: t.text2,
      cursor: "pointer",
      fontSize: "16px",
      lineHeight: 1,
      padding: "4px 8px",
      borderRadius: "8px"
    },
    iconText: {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "6px"
    },
    iconHint: {
      display: "flex",
      alignItems: "flex-start",
      gap: "6px",
      textAlign: "left",
      lineHeight: "inherit"
    },
    tabs: {
      display: "flex",
      gap: "4px",
      padding: "8px 12px 0",
      flex: "0 0 auto"
    },
    tab: {
      flex: 1,
      border: "none",
      background: "transparent",
      color: t.text2,
      fontFamily: FONT,
      fontWeight: 500,
      fontSize: "13px",
      padding: "8px 10px",
      borderRadius: "9px",
      cursor: "pointer"
    },
    tabActive: {
      background: "#202020",
      color: t.text,
      fontWeight: 600,
      boxShadow: "inset 0 -2px 0 #5dd62c"
    },
    body: {
      padding: "14px 16px 16px",
      display: "flex",
      flexDirection: "column",
      gap: "12px",
      overflowY: "auto",
      flex: "1 1 auto"
    },
    label: {
      fontSize: "12px",
      color: t.text2,
      fontWeight: 500,
      marginBottom: "6px",
      display: "block"
    },
    textarea: {
      width: "100%",
      boxSizing: "border-box",
      border: `1px solid ${t.border}`,
      borderRadius: "10px",
      padding: "10px 12px",
      fontSize: "13px",
      lineHeight: 1.5,
      fontFamily: FONT,
      resize: "vertical",
      color: t.text,
      background: t.surface,
      outline: "none"
    },
    row: { display: "flex", gap: "10px" },
    numInput: {
      width: "100%",
      boxSizing: "border-box",
      border: `1px solid ${t.border}`,
      borderRadius: "10px",
      padding: "8px 10px",
      fontSize: "13px",
      fontFamily: FONT,
      color: t.text,
      background: t.surface,
      outline: "none"
    },
    error: { color: t.danger, fontSize: "12px", lineHeight: 1.5 },
    notice: {
      fontSize: "12px",
      color: t.noticeText,
      background: t.noticeBg,
      border: `1px solid ${t.noticeBorder}`,
      borderRadius: "10px",
      padding: "10px 12px",
      lineHeight: 1.5
    },
    statusRow: {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      fontSize: "12px",
      color: t.text2,
      padding: "2px 0"
    },
    progress: {
      fontVariantNumeric: "tabular-nums",
      fontWeight: 600,
      color: t.text
    },
    primaryBtn: {
      flex: 1,
      border: "none",
      background: t.accent,
      color: t.accentText,
      fontWeight: 600,
      fontSize: "14px",
      fontFamily: FONT,
      padding: "11px 12px",
      borderRadius: "12px",
      cursor: "pointer"
    },
    ghostBtn: {
      flex: 1,
      border: `1px solid ${t.border}`,
      background: "transparent",
      color: t.text,
      fontWeight: 600,
      fontSize: "14px",
      fontFamily: FONT,
      padding: "11px 12px",
      borderRadius: "12px",
      cursor: "pointer"
    },
    stopBtn: {
      flex: 1,
      border: `1px solid ${t.dangerBorder}`,
      background: t.dangerBg,
      color: t.danger,
      fontWeight: 600,
      fontSize: "14px",
      fontFamily: FONT,
      padding: "11px 12px",
      borderRadius: "12px",
      cursor: "pointer"
    },
    disabled: { opacity: 0.45, cursor: "not-allowed" },
    hint: { fontSize: "11px", color: t.text3, lineHeight: 1.6 },
    // 进度浮层
    progressBox: { display: "flex", flexDirection: "column", gap: "8px" },
    progressLabel: { fontSize: "12px", color: t.text, wordBreak: "break-all" },
    progressTrack: {
      height: "6px",
      background: t.surface,
      borderRadius: "999px",
      overflow: "hidden"
    },
    progressFill: {
      height: "100%",
      background: t.accent,
      transition: "width 0.2s"
    },
    progressNum: {
      fontSize: "11px",
      color: t.text2,
      fontVariantNumeric: "tabular-nums"
    },
    collapsedPill: {
      position: "fixed",
      right: "20px",
      bottom: "20px",
      zIndex: 2147483647,
      display: "flex",
      alignItems: "center",
      gap: "8px",
      border: "1px solid transparent",
      background:
        "linear-gradient(135deg, #0f0f0f, #202020 48%, #0f0f0f) padding-box, linear-gradient(115deg, #337418, #5dd62c, #337418, #0f0f0f, #337418) border-box",
      backgroundSize: "100% 100%, 260% 260%",
      backgroundPosition: "0 0, 0% 50%",
      color: "#f8f8f8",
      fontWeight: 600,
      fontSize: "13px",
      padding: "11px 16px",
      borderRadius: "999px",
      boxShadow: "0 10px 34px rgba(0,0,0,0.34), 0 0 18px rgba(93,214,44,0.22)",
      cursor: "pointer",
      fontFamily: FONT,
      animation: "cormorant-flow-border 3.8s linear infinite"
    }
  } satisfies Record<string, CSSProperties>

  return styles
}

/** 状态圆点样式（颜色随状态变化）。 */
export const dotStyle = (color: string): CSSProperties => ({
  width: "8px",
  height: "8px",
  borderRadius: "50%",
  background: color,
  display: "inline-block",
  flex: "0 0 auto"
})

export const STATUS_COLOR: Record<string, string> = {
  idle: "#8e8e8e",
  running: "#19c37d",
  paused: "#e0892e",
  "manual-paused": "#3b82f6",
  stopped: "#e02e2a",
  done: "#19c37d"
}

export const STATUS_LABEL: Record<string, string> = {
  idle: "空闲",
  running: "运行中",
  paused: "限流等待中",
  "manual-paused": "已暂停",
  stopped: "已停止",
  done: "已完成"
}
