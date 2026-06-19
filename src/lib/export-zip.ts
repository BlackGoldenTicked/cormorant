// 导出编排：拉全部对话 → 取每个全文 → 转 markdown → 下载图片 → JSZip 打包 → 触发下载。
// 同源 API 调用在内容脚本里直接做；图片二进制走后台 service worker 抓取（绕 CORS）。

import JSZip from "jszip"

import {
  getConversation,
  getFileDownloadUrl,
  listAllConversations
} from "./chatgpt-api"
import type { FetchBinaryResponse } from "../background"
import {
  conversationFilename,
  conversationToMarkdown
} from "./conversation-md"
import type { ImageRef } from "./conversation-md"
import {
  clearExportState,
  getExportState,
  setExportState
} from "./storage"
import type {
  ConversationExportRecord,
  ExportMode,
  ExportRunState
} from "./storage"

/** 导出进度。 */
export interface ExportProgress {
  readonly phase: "list" | "convert" | "zip" | "done"
  readonly current: number
  readonly total: number
  readonly label?: string
}

export interface ExportOptions {
  readonly mode?: ExportMode
  readonly retryFailedOnly?: boolean
  readonly onProgress?: (p: ExportProgress) => void
  /** 返回 true 时中止导出。 */
  readonly shouldCancel?: () => boolean
}

interface CachedImage {
  readonly localPath: string
  readonly base64: string
}

interface ConversationArtifact {
  readonly id: string
  readonly filename: string
  readonly markdown: string
  readonly images: readonly CachedImage[]
}

/** 对话之间随机停顿，避免请求过密。 */
const MIN_FETCH_DELAY_MS = 3000
const MAX_FETCH_DELAY_MS = 5000
const EXPORT_PAUSE_POLL_MS = 1000
const EXPORT_DB_NAME = "cormorant-export"
const EXPORT_DB_VERSION = 1
const ARTIFACT_STORE = "conversationArtifacts"

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

const nextFetchDelay = (): number =>
  MIN_FETCH_DELAY_MS +
  Math.floor(Math.random() * (MAX_FETCH_DELAY_MS - MIN_FETCH_DELAY_MS + 1))

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function openExportDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(EXPORT_DB_NAME, EXPORT_DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(ARTIFACT_STORE)) {
        db.createObjectStore(ARTIFACT_STORE, { keyPath: "id" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error("打开导出缓存失败"))
  })
}

async function readArtifact(id: string): Promise<ConversationArtifact | null> {
  const db = await openExportDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ARTIFACT_STORE, "readonly")
    const req = tx.objectStore(ARTIFACT_STORE).get(id)
    req.onsuccess = () => resolve((req.result as ConversationArtifact | undefined) ?? null)
    req.onerror = () => reject(req.error ?? new Error("读取导出缓存失败"))
    tx.oncomplete = () => db.close()
    tx.onerror = () => db.close()
  })
}

async function writeArtifact(artifact: ConversationArtifact): Promise<void> {
  const db = await openExportDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(ARTIFACT_STORE, "readwrite")
    tx.objectStore(ARTIFACT_STORE).put(artifact)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error("写入导出缓存失败"))
  })
  db.close()
}

async function clearArtifactCache(): Promise<void> {
  const db = await openExportDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(ARTIFACT_STORE, "readwrite")
    tx.objectStore(ARTIFACT_STORE).clear()
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error("清理导出缓存失败"))
  })
  db.close()
}

export async function clearExportCheckpoint(): Promise<void> {
  await clearExportState()
  await clearArtifactCache()
}

export async function pauseExport(): Promise<void> {
  const state = await getExportState()
  if (state?.status === "running") {
    await setExportState({ ...state, status: "paused", updatedAt: Date.now() })
  }
}

export async function resumeExport(): Promise<void> {
  const state = await getExportState()
  if (state?.status === "paused") {
    await setExportState({ ...state, status: "running", updatedAt: Date.now() })
  }
}

export async function stopExport(): Promise<void> {
  const state = await getExportState()
  if (state) await setExportState({ ...state, status: "done", updatedAt: Date.now() })
}

async function waitWhileExportPaused(shouldCancel?: () => boolean): Promise<void> {
  for (;;) {
    if (shouldCancel?.() === true) throw new Error("已取消导出")
    const state = await getExportState()
    if (state?.status !== "paused") return
    await sleep(EXPORT_PAUSE_POLL_MS)
  }
}

async function sleepWithExportPause(
  ms: number,
  shouldCancel?: () => boolean
): Promise<void> {
  const deadline = Date.now() + ms
  for (;;) {
    await waitWhileExportPaused(shouldCancel)
    if (shouldCancel?.() === true) throw new Error("已取消导出")
    const remaining = deadline - Date.now()
    if (remaining <= 0) return
    await sleep(Math.min(EXPORT_PAUSE_POLL_MS, remaining))
  }
}

function makeState(
  previous: ExportRunState | null,
  mode: ExportMode,
  total: number
): ExportRunState {
  if (previous?.mode === mode) {
    return { ...previous, status: "running", total, updatedAt: Date.now() }
  }
  return { version: 1, status: "running", mode, total, updatedAt: Date.now(), conversations: {} }
}

async function updateRecord(
  state: ExportRunState,
  record: ConversationExportRecord
): Promise<ExportRunState> {
  const next = {
    ...state,
    updatedAt: Date.now(),
    conversations: { ...state.conversations, [record.id]: record }
  }
  await setExportState(next)
  return next
}

/** 请后台 service worker 跨域抓取二进制，返回 base64；失败返回 null。 */
async function fetchImageBase64(url: string): Promise<string | null> {
  try {
    const res = (await chrome.runtime.sendMessage({
      type: "i2m:fetchBinary",
      url
    })) as FetchBinaryResponse | undefined
    if (res?.ok && res.base64) return res.base64
    console.warn(`[cormorant] image fetch failed: ${res?.error ?? "empty response"}`)
    return null
  } catch (error: unknown) {
    console.warn(`[cormorant] image fetch failed: ${errorMessage(error)}`)
    return null
  }
}

/** 下载一组图片；失败的图片静默跳过（md 里留断链，可接受）。 */
async function downloadImages(images: readonly ImageRef[]): Promise<CachedImage[]> {
  const downloaded: CachedImage[] = []
  for (const img of images) {
    const url = await getFileDownloadUrl(img.fileId)
    if (!url) {
      console.warn(`[cormorant] image download url missing: ${img.fileId}`)
      continue
    }
    const base64 = await fetchImageBase64(url)
    if (!base64) continue
    downloaded.push({ localPath: img.localPath, base64 })
  }
  return downloaded
}

function addArtifactToZip(zip: JSZip, artifact: ConversationArtifact): void {
  zip.file(artifact.filename, artifact.markdown)
  for (const img of artifact.images) {
    zip.file(img.localPath, img.base64, { base64: true })
  }
}

/** 触发 zip 下载（Blob URL + 隐藏锚点，无需 downloads 权限）。 */
function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** 当前时间 YYYY-MM-DD_HH-mm-ss，用于压缩包名。 */
function nowStamp(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_` +
    `${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`
  )
}

function zipFilename(markdownFilename: string): string {
  return markdownFilename.replace(/\.md$/, ".zip")
}

async function buildArtifact(
  id: string,
  usedNames: Set<string>,
  preferredFilename?: string
): Promise<ConversationArtifact> {
  const detail = await getConversation(id)
  const { markdown, images } = conversationToMarkdown(detail, id)
  let filename = preferredFilename ?? conversationFilename(detail, id)
  let dedupe = 1
  while (usedNames.has(filename)) {
    filename = filename.replace(/\.md$/, `_${dedupe}.md`)
    dedupe += 1
  }
  usedNames.add(filename)
  const downloaded = await downloadImages(images)
  if (images.length > 0 && downloaded.length < images.length) {
    console.warn(`[cormorant] ${id} exported with ${downloaded.length}/${images.length} images`)
  }
  return { id, filename, markdown, images: downloaded }
}

async function downloadSingleArtifact(artifact: ConversationArtifact): Promise<void> {
  const zip = new JSZip()
  addArtifactToZip(zip, artifact)
  const blob = await zip.generateAsync({ type: "blob" })
  triggerDownload(blob, zipFilename(artifact.filename))
}

/**
 * 导出全部对话为 zip（每个对话一个 markdown，图片在 assets/ 下本地引用）。
 * 抛出的错误由调用方展示。
 */
export async function exportAllConversations(
  options: ExportOptions = {}
): Promise<void> {
  const { mode = "bundle", retryFailedOnly = false, onProgress, shouldCancel } = options
  const cancelled = () => shouldCancel?.() === true

  console.info(`[cormorant] export started: ${mode}, retryFailedOnly=${retryFailedOnly}`)
  onProgress?.({ phase: "list", current: 0, total: 0, label: "正在获取对话列表…" })
  const metas = await listAllConversations((loaded, total) =>
    onProgress?.({ phase: "list", current: loaded, total, label: "正在获取对话列表…" })
  )
  if (metas.length === 0) {
    throw new Error("没有可导出的对话")
  }

  let previousState = await getExportState()
  if (previousState && previousState.mode !== mode) {
    await clearExportCheckpoint()
    previousState = null
  }

  let state = makeState(previousState, mode, metas.length)
  await setExportState(state)

  const bundleZip = mode === "bundle" ? new JSZip() : null
  const usedNames = new Set<string>()
  const total = metas.length
  console.info(`[cormorant] loaded ${total} conversations`)

  for (let i = 0; i < total; i += 1) {
    await waitWhileExportPaused(shouldCancel)
    if (cancelled()) {
      await setExportState({ ...state, status: "done", updatedAt: Date.now() })
      throw new Error("已取消导出")
    }
    const meta = metas[i]
    const previous = state.conversations[meta.id]
    console.info(`[cormorant] exporting ${i + 1}/${total}: ${meta.id}`)
    onProgress?.({
      phase: "convert",
      current: i,
      total,
      label: `正在导出：${meta.title || "未命名对话"}`
    })

    try {
      if (previous?.status === "done") {
        if (bundleZip) {
          const cached = await readArtifact(meta.id)
          if (cached) {
            usedNames.add(cached.filename)
            addArtifactToZip(bundleZip, cached)
            continue
          }
          console.warn(`[cormorant] cache missing, rebuilding ${meta.id}`)
        } else {
          if (previous.filename) usedNames.add(previous.filename)
          continue
        }
      }
      if (retryFailedOnly && previous?.status !== "failed") {
        continue
      }

      const artifact = await buildArtifact(meta.id, usedNames, previous?.filename)
      await writeArtifact(artifact)
      if (bundleZip) {
        addArtifactToZip(bundleZip, artifact)
      } else {
        onProgress?.({
          phase: "zip",
          current: i + 1,
          total,
          label: `正在下载：${meta.title || "未命名对话"}`
        })
        await downloadSingleArtifact(artifact)
      }
      state = await updateRecord(state, {
        id: meta.id,
        title: meta.title || meta.id,
        status: "done",
        filename: artifact.filename,
        updatedAt: Date.now()
      })
    } catch (error: unknown) {
      const message = errorMessage(error)
      console.error(`[cormorant] export failed: ${meta.id}: ${message}`, error)
      state = await updateRecord(state, {
        id: meta.id,
        title: meta.title || meta.id,
        status: "failed",
        error: message,
        updatedAt: Date.now()
      })
      bundleZip?.file(
        `_failed/${meta.id}.txt`,
        [`导出失败：${meta.title || meta.id}`, `ID: ${meta.id}`, `错误：${message}`, ""].join(
          "\n"
        )
      )
    }

    if (i < total - 1) {
      await sleepWithExportPause(nextFetchDelay(), shouldCancel)
    }
  }

  if (bundleZip) {
    onProgress?.({ phase: "zip", current: total, total, label: "正在打包…" })
    const blob = await bundleZip.generateAsync({ type: "blob" })
    triggerDownload(blob, `chatgpt-export-${nowStamp()}.zip`)
  }
  await setExportState({ ...state, status: "done", updatedAt: Date.now() })
  console.info("[cormorant] export finished")
  onProgress?.({ phase: "done", current: total, total, label: "导出完成" })
}
