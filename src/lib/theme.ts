// ChatGPT 页面主题探测 + 设计令牌。
//
// 目标：让注入的悬浮面板与 ChatGPT 自身 UI 融为一体，而非沿用 monorepo 的 Claude 配色。
// ChatGPT 通过 <html class="dark"> / color-scheme 切换主题（支持「跟随系统」），
// 这里据此实时探测，面板配色随之切换。

import { useEffect, useState } from "react"

export type Theme = "light" | "dark"

export interface ThemeTokens {
  /** 面板主体背景。 */
  readonly bg: string
  /** 输入框 / 头部等次级表面。 */
  readonly surface: string
  /** 悬停态表面。 */
  readonly hover: string
  /** 主文字。 */
  readonly text: string
  /** 次级文字（标签、说明）。 */
  readonly text2: string
  /** 三级文字（弱提示）。 */
  readonly text3: string
  /** 常规边框。 */
  readonly border: string
  /** 强调边框（输入聚焦等）。 */
  readonly borderStrong: string
  /** 主操作按钮背景（对齐 ChatGPT 黑/白发送按钮）。 */
  readonly accent: string
  /** 主操作按钮文字。 */
  readonly accentText: string
  /** 危险色（删除）。 */
  readonly danger: string
  /** 危险色浅底。 */
  readonly dangerBg: string
  /** 危险色边框。 */
  readonly dangerBorder: string
  /** 限流提醒底色。 */
  readonly noticeBg: string
  /** 限流提醒边框。 */
  readonly noticeBorder: string
  /** 限流提醒文字。 */
  readonly noticeText: string
  /** 浮层阴影。 */
  readonly shadow: string
}

const LIGHT: ThemeTokens = {
  bg: "#ffffff",
  surface: "#f9f9f9",
  hover: "#ececec",
  text: "#0d0d0d",
  text2: "#5d5d5d",
  text3: "#8f8f8f",
  border: "#e5e5e5",
  borderStrong: "#cdcdcd",
  accent: "#0d0d0d",
  accentText: "#ffffff",
  danger: "#e02e2a",
  dangerBg: "#fef2f2",
  dangerBorder: "#f3c5c4",
  noticeBg: "#fff7ed",
  noticeBorder: "#fed7aa",
  noticeText: "#9a3412",
  shadow: "0 12px 32px rgba(0,0,0,0.12)"
}

const DARK: ThemeTokens = {
  bg: "#2f2f2f",
  surface: "#212121",
  hover: "#424242",
  text: "#ececec",
  text2: "#b4b4b4",
  text3: "#8e8e8e",
  border: "#454545",
  borderStrong: "#5e5e5e",
  accent: "#ffffff",
  accentText: "#0d0d0d",
  danger: "#f4655f",
  dangerBg: "rgba(239,68,68,0.14)",
  dangerBorder: "rgba(239,68,68,0.4)",
  noticeBg: "rgba(217,119,6,0.16)",
  noticeBorder: "rgba(217,119,6,0.45)",
  noticeText: "#fbbf80",
  shadow: "0 12px 32px rgba(0,0,0,0.5)"
}

/** 取对应主题的设计令牌。 */
export function tokens(theme: Theme): ThemeTokens {
  return theme === "dark" ? DARK : LIGHT
}

/** 探测当前 ChatGPT 主题（class > color-scheme > 系统偏好）。 */
export function detectTheme(): Theme {
  if (typeof document === "undefined") return "light"
  const el = document.documentElement
  if (el.classList.contains("dark")) return "dark"
  if (el.classList.contains("light")) return "light"
  const scheme = el.style.colorScheme || getComputedStyle(el).colorScheme
  if (scheme && scheme.includes("dark")) return "dark"
  if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark"
  return "light"
}

/** 订阅 ChatGPT 主题变化，返回 light/dark，随页面切换实时更新。 */
export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(detectTheme)

  useEffect(() => {
    const update = () => setTheme(detectTheme())
    update()

    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"]
    })

    const media = window.matchMedia?.("(prefers-color-scheme: dark)")
    media?.addEventListener("change", update)

    return () => {
      observer.disconnect()
      media?.removeEventListener("change", update)
    }
  }, [])

  return theme
}
