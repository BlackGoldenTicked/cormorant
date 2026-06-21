// 「导出对话」tab：一键把全部对话导出为 markdown 压缩包（图片打包进 assets/）。
// 走 ChatGPT 后端 API，不碰侧边栏 DOM。

import { useEffect, useRef, useState } from "react"

import {
  clearExportCheckpoint,
  exportAllConversations,
  pauseExport,
  resumeExport,
  stopExport
} from "~lib/export-zip"
import type { PanelStyles } from "~lib/panel-styles"
import { getExportState, watchExportState } from "~lib/storage"
import type { ExportMode, ExportRunState } from "~lib/storage"
import { UiIcon } from "~lib/ui-icons"

interface Progress {
  readonly label: string
  readonly current: number
  readonly total: number
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "操作失败"

interface ExportTabProps {
  readonly styles: PanelStyles
}

export function ExportTab({ styles }: ExportTabProps) {
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<ExportMode>("bundle")
  const [exportState, setExportState] = useState<ExportRunState | null>(null)
  const cancelRef = useRef(false)

  useEffect(() => {
    void getExportState().then((state) => {
      setExportState(state)
      if (state) setMode(state.mode)
    })
    return watchExportState((state) => {
      setExportState(state)
      if (state) setMode(state.mode)
    })
  }, [])

  const handleExport = async () => {
    setError(null)
    cancelRef.current = false
    setExporting(true)
    try {
      await exportAllConversations({
        mode,
        onProgress: (p) =>
          setProgress({ label: p.label ?? "", current: p.current, total: p.total }),
        shouldCancel: () => cancelRef.current
      })
    } catch (e: unknown) {
      setError(errorMessage(e))
    }
    setProgress(null)
    setExporting(false)
  }

  const handleClear = async () => {
    setError(null)
    await clearExportCheckpoint()
    setExportState(null)
  }

  const handleRepair = async () => {
    if (!exportState) return
    setError(null)
    cancelRef.current = false
    setExporting(true)
    try {
      await exportAllConversations({
        mode: exportState.mode,
        retryFailedOnly: true,
        onProgress: (p) =>
          setProgress({ label: p.label ?? "", current: p.current, total: p.total }),
        shouldCancel: () => cancelRef.current
      })
    } catch (e: unknown) {
      setError(errorMessage(e))
    }
    setProgress(null)
    setExporting(false)
  }

  const handleCancel = async () => {
    cancelRef.current = true
    await stopExport()
  }

  const doneCount = exportState
    ? Object.values(exportState.conversations).filter((item) => item.status === "done").length
    : 0
  const failedRecords = exportState
    ? Object.values(exportState.conversations).filter((item) => item.status === "failed")
    : []
  const failedCount = exportState
    ? failedRecords.length
    : 0
  const latestFailed = failedRecords[failedRecords.length - 1]
  const exportPaused = exportState?.status === "paused"

  if (progress) {
    return (
      <div style={styles.progressBox}>
        <div style={styles.progressLabel}>{progress.label}</div>
        <div style={styles.progressTrack}>
          <div
            style={{
              ...styles.progressFill,
              width:
                progress.total > 0
                  ? `${(progress.current / progress.total) * 100}%`
                  : "0%"
            }}
          />
        </div>
        <div style={styles.progressNum}>
          {progress.current} / {progress.total}
        </div>
        <div style={styles.row}>
          {exportPaused ? (
            <button type="button" style={styles.primaryBtn} onClick={() => void resumeExport()}>
              <span style={styles.iconText}>
                <UiIcon name="play" />
                继续
              </span>
            </button>
          ) : (
            <button type="button" style={styles.ghostBtn} onClick={() => void pauseExport()}>
              <span style={styles.iconText}>
                <UiIcon name="pause" />
                暂停
              </span>
            </button>
          )}
          <button type="button" style={styles.stopBtn} onClick={() => void handleCancel()}>
            <span style={styles.iconText}>
              <UiIcon name="x" />
              取消
            </span>
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      <label>
        <span style={styles.label}>导出方式</span>
        <select
          value={mode}
          disabled={exporting}
          style={styles.numInput}
          onChange={(event) => setMode(event.currentTarget.value as ExportMode)}>
          <option value="bundle">全部对话一个压缩包</option>
          <option value="single">每个对话一个压缩包</option>
        </select>
      </label>

      {exportState && (
        <div style={styles.statusRow}>
          <span>
            记录：{doneCount} 已完成 / {failedCount} 失败
          </span>
          <span>{exportState.mode === "bundle" ? "合包" : "逐个"}</span>
        </div>
      )}

      {failedCount > 0 && (
        <div style={styles.notice}>
          <span style={styles.iconHint}>
            <UiIcon name="info" />
            有 {failedCount} 个对话内容下载失败，是否修复下载？
            {latestFailed?.error ? ` 最近错误：${latestFailed.error}` : ""}
          </span>
          <div style={{ marginTop: "8px", display: "flex" }}>
            <button
              type="button"
              style={{ ...styles.ghostBtn, ...(exporting ? styles.disabled : {}) }}
              disabled={exporting}
              onClick={() => void handleRepair()}>
              <span style={styles.iconText}>
                <UiIcon name="refresh" />
                修复失败下载
              </span>
            </button>
          </div>
        </div>
      )}

      <div style={styles.row}>
        <button
          type="button"
          style={{ ...styles.primaryBtn, ...(exporting ? styles.disabled : {}) }}
          disabled={exporting}
          onClick={() => void handleExport()}>
          <span style={styles.iconText}>
            <UiIcon name="download" />
            继续导出
          </span>
        </button>
        <button
          type="button"
          style={{ ...styles.ghostBtn, ...(exporting ? styles.disabled : {}) }}
          disabled={exporting}
          onClick={() => void handleClear()}>
          <span style={styles.iconText}>
            <UiIcon name="trash" />
            清除记录
          </span>
        </button>
      </div>

      {error && <div style={styles.error}>{error}</div>}
      <div style={styles.hint}>
        <span style={styles.iconHint}>
          <UiIcon name="info" />
          已完成的对话会跳过；合包导出会复用本地缓存生成完整压缩包。
        </span>
      </div>
    </>
  )
}
