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
  bg: "#0f0f0f",
  surface: "#202020",
  hover: "#337418",
  text: "#f8f8f8",
  text2: "rgba(248,248,248,0.72)",
  text3: "rgba(248,248,248,0.46)",
  border: "rgba(248,248,248,0.12)",
  borderStrong: "#337418",
  accent: "#5dd62c",
  accentText: "#0f0f0f",
  danger: "#e02e2a",
  dangerBg: "rgba(224,46,42,0.14)",
  dangerBorder: "rgba(224,46,42,0.38)",
  noticeBg: "rgba(93,214,44,0.1)",
  noticeBorder: "rgba(93,214,44,0.3)",
  noticeText: "#5dd62c",
  shadow: "0 18px 48px rgba(0,0,0,0.36), 0 0 28px rgba(51,116,24,0.18)"
}

const DARK: ThemeTokens = {
  bg: "#0f0f0f",
  surface: "#202020",
  hover: "#337418",
  text: "#f8f8f8",
  text2: "rgba(248,248,248,0.72)",
  text3: "rgba(248,248,248,0.46)",
  border: "rgba(248,248,248,0.12)",
  borderStrong: "#337418",
  accent: "#5dd62c",
  accentText: "#0f0f0f",
  danger: "#f4655f",
  dangerBg: "rgba(239,68,68,0.14)",
  dangerBorder: "rgba(239,68,68,0.4)",
  noticeBg: "rgba(93,214,44,0.1)",
  noticeBorder: "rgba(93,214,44,0.3)",
  noticeText: "#5dd62c",
  shadow: "0 18px 48px rgba(0,0,0,0.46), 0 0 28px rgba(51,116,24,0.2)"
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
