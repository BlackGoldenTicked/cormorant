// 运行状态的持久化封装。状态存 local（可能较大且仅本机有意义）。
// 导航/刷新/崩溃后，引擎与面板都从这里恢复。

import { Storage } from "@plasmohq/storage"

import { defaultState } from "./core"
import type { RunState } from "./types"

const STATE_KEY = "i2m:runState"
const EXPORT_STATE_KEY = "i2m:exportState"
const CLEANUP_STATE_KEY = "i2m:cleanupState"
const CONVERSATION_CACHE_KEY = "i2m:conversationCache"
const PANEL_OWNER_KEY = "i2m:panelOwner"
const PANEL_OWNER_STALE_MS = 6000

const local = new Storage({ area: "local" })

export type ExportMode = "single" | "bundle"

export interface ConversationExportRecord {
  readonly id: string
  readonly title: string
  readonly status: "done" | "failed"
  readonly filename?: string
  readonly error?: string
  readonly updatedAt: number
}

export interface ExportRunState {
  readonly version: 1
  readonly status?: "running" | "paused" | "done"
  readonly mode: ExportMode
  readonly total: number
  readonly updatedAt: number
  readonly conversations: Record<string, ConversationExportRecord>
}

export interface CleanupRunState {
  readonly status: "running" | "paused" | "done"
  readonly current: number
  readonly total: number
  readonly updatedAt: number
}

export interface ConversationCache<T> {
  readonly items: readonly T[]
  readonly updatedAt: number
}

interface PanelOwner {
  readonly id: string
  readonly updatedAt: number
}

/** 读取运行状态；未设置时返回默认空闲状态。 */
export async function getState(): Promise<RunState> {
  return (await local.get<RunState>(STATE_KEY)) ?? defaultState()
}

/** 覆盖写入运行状态。 */
export async function setState(state: RunState): Promise<void> {
  await local.set(STATE_KEY, state)
}

/**
 * 订阅运行状态变化。回调收到最新状态（可能为 undefined → 视作默认）。
 * 返回取消订阅函数。
 */
export function watchState(callback: (state: RunState) => void): () => void {
  const handler = (change: { newValue?: RunState }) => {
    callback(change.newValue ?? defaultState())
  }
  local.watch({ [STATE_KEY]: handler })
  return () => local.unwatch({ [STATE_KEY]: handler })
}

export async function getExportState(): Promise<ExportRunState | null> {
  return (await local.get<ExportRunState>(EXPORT_STATE_KEY)) ?? null
}

export async function setExportState(state: ExportRunState): Promise<void> {
  await local.set(EXPORT_STATE_KEY, state)
}

export async function clearExportState(): Promise<void> {
  await local.remove(EXPORT_STATE_KEY)
}

export function watchExportState(
  callback: (state: ExportRunState | null) => void
): () => void {
  const handler = (change: { newValue?: ExportRunState }) => {
    callback(change.newValue ?? null)
  }
  local.watch({ [EXPORT_STATE_KEY]: handler })
  return () => local.unwatch({ [EXPORT_STATE_KEY]: handler })
}

export async function getCleanupState(): Promise<CleanupRunState | null> {
  return (await local.get<CleanupRunState>(CLEANUP_STATE_KEY)) ?? null
}

export async function setCleanupState(state: CleanupRunState): Promise<void> {
  await local.set(CLEANUP_STATE_KEY, state)
}

export function watchCleanupState(
  callback: (state: CleanupRunState | null) => void
): () => void {
  const handler = (change: { newValue?: CleanupRunState }) => {
    callback(change.newValue ?? null)
  }
  local.watch({ [CLEANUP_STATE_KEY]: handler })
  return () => local.unwatch({ [CLEANUP_STATE_KEY]: handler })
}

export async function getConversationCache<T>(): Promise<ConversationCache<T> | null> {
  return (await local.get<ConversationCache<T>>(CONVERSATION_CACHE_KEY)) ?? null
}

export async function setConversationCache<T>(items: readonly T[]): Promise<void> {
  await local.set(CONVERSATION_CACHE_KEY, { items, updatedAt: Date.now() })
}

export async function claimPanelOwner(id: string): Promise<boolean> {
  const now = Date.now()
  const owner = (await local.get<PanelOwner>(PANEL_OWNER_KEY)) ?? null
  if (owner && owner.id !== id && now - owner.updatedAt < PANEL_OWNER_STALE_MS) {
    return false
  }
  await local.set(PANEL_OWNER_KEY, { id, updatedAt: now })
  return true
}

export async function refreshPanelOwner(id: string): Promise<boolean> {
  const owner = (await local.get<PanelOwner>(PANEL_OWNER_KEY)) ?? null
  if (!owner || owner.id !== id) return false
  await local.set(PANEL_OWNER_KEY, { id, updatedAt: Date.now() })
  return true
}

export async function releasePanelOwner(id: string): Promise<void> {
  const owner = (await local.get<PanelOwner>(PANEL_OWNER_KEY)) ?? null
  if (owner?.id === id) await local.remove(PANEL_OWNER_KEY)
}
