import type { CSSProperties } from "react"

export type UiIconName =
  | "archive"
  | "camera"
  | "check"
  | "clock"
  | "download"
  | "info"
  | "pause"
  | "play"
  | "refresh"
  | "spark"
  | "stop"
  | "trash"
  | "x"

interface UiIconProps {
  readonly name: UiIconName
  readonly style?: CSSProperties
}

const PATHS: Record<UiIconName, readonly string[]> = {
  archive: [
    "M4 7h16",
    "M6 7v12h12V7",
    "M5 4h14v3H5z",
    "M10 11h4"
  ],
  camera: [
    "M4 8h4l1.5-2h5L16 8h4v10H4z",
    "M12 11.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"
  ],
  check: ["M5 12.5 9.2 17 19 7"],
  clock: [
    "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z",
    "M12 8v4.5l3 1.8"
  ],
  download: ["M12 4v10", "M8 10l4 4 4-4", "M5 19h14"],
  info: [
    "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z",
    "M12 11v5",
    "M12 8h.01"
  ],
  pause: ["M8 6v12", "M16 6v12"],
  play: ["M8 5v14l11-7z"],
  refresh: [
    "M20 7v5h-5",
    "M4 17v-5h5",
    "M18.5 9A7 7 0 0 0 6.1 7.5",
    "M5.5 15A7 7 0 0 0 17.9 16.5"
  ],
  spark: [
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z",
    "M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"
  ],
  stop: ["M7 7h10v10H7z"],
  trash: [
    "M5 7h14",
    "M10 4h4l1 3",
    "M7 7l1 13h8l1-13",
    "M10 11v5",
    "M14 11v5"
  ],
  x: ["M7 7l10 10", "M17 7 7 17"]
}

export function UiIcon({ name, style }: UiIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ width: "15px", height: "15px", flex: "0 0 auto", ...style }}>
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}
