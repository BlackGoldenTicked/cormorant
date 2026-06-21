// 「清理对话」tab：拉取全部对话，按标题过滤，多选后批量删除。
// 只使用 ChatGPT 后端 API，不注入或改写左侧原生栏。

import { useEffect, useMemo, useRef, useState } from "react"
import type { CSSProperties } from "react"

import {
  deleteConversation,
  listAllConversations,
  type ConversationMeta
} from "~lib/chatgpt-api"
import type { PanelStyles } from "~lib/panel-styles"
import {
  getConversationCache,
  setCleanupState,
  setConversationCache
} from "~lib/storage"
import { UiIcon } from "~lib/ui-icons"

interface Progress {
  readonly current: number
  readonly total: number
  readonly label: string
}

interface DeleteQueueItem {
  readonly id: string
  readonly title: string
  readonly order: number
}

interface ShredParticle {
  x: number
  y: number
  vx: number
  vy: number
  col: string
  size: number
  a0: number
  a: number
  startAt: number
}

const DELETE_DELAY_MS = 140
const ROW_VANISH_MS = 120
const PARTICLE_STEP = 4
const PARTICLE_LIFE_MS = 760
const CACHE_STALE_MS = 5 * 60 * 1000
const BACKGROUND_SYNC_MS = 5 * 60 * 1000
const PAUSE_POLL_MS = 500

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : "操作失败"

const conversationTitle = (meta: ConversationMeta): string =>
  meta.title || "未命名对话"

function metaTime(meta: ConversationMeta): string {
  const raw = meta.update_time ?? meta.create_time
  if (raw === undefined || raw === null || raw === "") return ""
  const value = typeof raw === "string" ? Number(raw) : raw
  if (!Number.isFinite(value)) return ""
  const d = new Date(value * 1000)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

interface CleanupTabProps {
  readonly styles: PanelStyles
}

const receiptCss = `
@keyframes cormorant-row-shred-fade {
  0% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
  100% { opacity: 0; transform: translate3d(8px, 0, 0) scale(0.985); }
}
`

const receiptListStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  padding: "10px 8px 12px",
  borderRadius: "6px",
  background:
    "linear-gradient(90deg, rgba(0,0,0,0.035) 0 1px, transparent 1px 100%), repeating-linear-gradient(180deg, rgba(128,128,128,0.06) 0 1px, transparent 1px 28px)",
  boxShadow: "inset 0 0 0 1px rgba(128,128,128,0.18)",
  overflow: "visible"
}

export function CleanupTab({ styles }: CleanupTabProps) {
  const [items, setItems] = useState<ConversationMeta[]>([])
  const [filter, setFilter] = useState("")
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tearingIds, setTearingIds] = useState<ReadonlySet<string>>(new Set())
  const [cacheUpdatedAt, setCacheUpdatedAt] = useState<number | null>(null)
  const [pendingDeleteItems, setPendingDeleteItems] = useState<readonly DeleteQueueItem[] | null>(null)
  const [deletePaused, setDeletePaused] = useState(false)
  const pauseRef = useRef(false)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const rowRefs = useRef<Record<string, HTMLLabelElement | null>>({})
  const particlesRef = useRef<ShredParticle[]>([])
  const rafRef = useRef<number | null>(null)
  const runningRef = useRef(false)
  const lastFrameRef = useRef(0)

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) => (item.title || "未命名对话").toLowerCase().includes(q))
  }, [filter, items])

  const selectedInFiltered = filtered.filter((item) => selected.has(item.id)).length
  const busy = loading || deleting

  const applyItems = (metas: readonly ConversationMeta[]) => {
    const ids = new Set(metas.map((item) => item.id))
    setItems([...metas])
    setSelected((prev) => {
      const next = new Set<string>()
      for (const id of prev) {
        if (ids.has(id)) next.add(id)
      }
      return next
    })
  }

  const syncFromChatGpt = async (showProgress: boolean) => {
    setError(null)
    if (showProgress) {
      setLoading(true)
      setProgress({ current: 0, total: 0, label: "正在同步对话列表…" })
    }
    try {
      const metas = await listAllConversations((current, total) =>
        showProgress
          ? setProgress({ current, total, label: "正在同步对话列表…" })
          : undefined
      )
      applyItems(metas)
      await setConversationCache<ConversationMeta>(metas)
      setCacheUpdatedAt(Date.now())
    } catch (e: unknown) {
      setError(errorMessage(e))
    }
    if (showProgress) {
      setProgress(null)
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    void getConversationCache<ConversationMeta>().then((cache) => {
      if (!active) return
      if (cache) {
        applyItems(cache.items)
        setCacheUpdatedAt(cache.updatedAt)
      }
      if (!cache || Date.now() - cache.updatedAt > CACHE_STALE_MS) {
        void syncFromChatGpt(false)
      }
    })
    const timer = window.setInterval(() => {
      if (!loading && !deleting) void syncFromChatGpt(false)
    }, BACKGROUND_SYNC_MS)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [loading, deleting])

  const setupShredCanvas = () => {
    const canvas = canvasRef.current
    const stage = stageRef.current
    if (!canvas || !stage) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const rect = stage.getBoundingClientRect()
    const width = Math.max(1, Math.ceil(rect.width))
    const height = Math.max(1, Math.ceil(rect.height))
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctxRef.current = ctx
  }

  const particleLoop = (time: number) => {
    const ctx = ctxRef.current
    if (!ctx) {
      runningRef.current = false
      return
    }
    let dt = (time - lastFrameRef.current) / 1000
    if (dt > 0.05) dt = 0.05
    lastFrameRef.current = time
    const canvas = canvasRef.current
    const width = canvas?.clientWidth ?? 0
    const height = canvas?.clientHeight ?? 0
    ctx.clearRect(0, 0, width, height)

    const particles = particlesRef.current
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i]
      if (time >= p.startAt) {
        p.vy += 900 * dt
        p.vx *= 0.99
        p.x += p.vx * dt
        p.y += p.vy * dt
        const age = time - p.startAt
        p.a = p.a0 * Math.max(0, 1 - age / PARTICLE_LIFE_MS)
        if (p.a <= 0.012) {
          particles.splice(i, 1)
          continue
        }
      }
      ctx.globalAlpha = p.a
      ctx.fillStyle = p.col
      ctx.fillRect(p.x, p.y, p.size, p.size)
    }

    ctx.globalAlpha = 1
    if (particles.length > 0) {
      rafRef.current = window.requestAnimationFrame(particleLoop)
    } else {
      runningRef.current = false
      rafRef.current = null
      ctx.clearRect(0, 0, width, height)
    }
  }

  const startParticleLoop = () => {
    if (runningRef.current) return
    setupShredCanvas()
    runningRef.current = true
    lastFrameRef.current = performance.now()
    rafRef.current = window.requestAnimationFrame(particleLoop)
  }

  const drawTextPart = (
    offscreen: CanvasRenderingContext2D,
    rowRect: DOMRect,
    row: HTMLLabelElement,
    selector: string
  ) => {
    const node = row.querySelector<HTMLElement>(selector)
    if (!node) return
    const rect = node.getBoundingClientRect()
    const computed = window.getComputedStyle(node)
    const x = rect.left - rowRect.left
    const y = rect.top - rowRect.top
    offscreen.fillStyle = computed.color || "#202020"
    offscreen.font = `${computed.fontWeight} ${computed.fontSize} ${computed.fontFamily}`
    offscreen.textBaseline = "middle"
    offscreen.fillText(node.textContent ?? "", x, y + rect.height / 2, rowRect.right - rect.left - 12)
  }

  const spawnParticlesFromRow = (row: HTMLLabelElement) => {
    setupShredCanvas()
    const stage = stageRef.current
    const rect = row.getBoundingClientRect()
    const stageRect = stage?.getBoundingClientRect()
    const width = Math.round(rect.width)
    const height = Math.round(rect.height)
    if (!stageRect || width <= 0 || height <= 0) return

    const offscreen = document.createElement("canvas")
    offscreen.width = width
    offscreen.height = height
    const offscreenCtx = offscreen.getContext("2d")
    if (!offscreenCtx) return

    offscreenCtx.fillStyle = "rgba(247,244,232,0.72)"
    offscreenCtx.fillRect(0, 0, width, height)

    const checkbox = row.querySelector<HTMLInputElement>("input[type='checkbox']")
    if (checkbox) {
      const box = checkbox.getBoundingClientRect()
      const x = box.left - rect.left
      const y = box.top - rect.top
      offscreenCtx.fillStyle = "rgba(59,130,246,0.95)"
      offscreenCtx.fillRect(x, y, box.width, box.height)
    }

    drawTextPart(offscreenCtx, rect, row, '[data-shred-part="title"]')
    drawTextPart(offscreenCtx, rect, row, '[data-shred-part="meta"]')

    const pixels = offscreenCtx.getImageData(0, 0, width, height).data
    const now = performance.now()
    const particles = particlesRef.current
    for (let y = 0; y < height; y += PARTICLE_STEP) {
      for (let x = 0; x < width; x += PARTICLE_STEP) {
        const alpha = pixels[(y * width + x) * 4 + 3]
        if (alpha < 24) continue
        const index = (y * width + x) * 4
        const frac = x / width
        particles.push({
          x: rect.left - stageRect.left + x,
          y: rect.top - stageRect.top + y,
          vx: 24 + frac * 60 + Math.random() * 90,
          vy: -30 - Math.random() * 130,
          col: `rgb(${pixels[index]},${pixels[index + 1]},${pixels[index + 2]})`,
          size: PARTICLE_STEP,
          a0: alpha / 255,
          a: alpha / 255,
          startAt: now + frac * 320 + Math.random() * 90
        })
      }
    }
    startParticleLoop()
  }

  useEffect(() => {
    setupShredCanvas()
    window.addEventListener("resize", setupShredCanvas)
    return () => {
      window.removeEventListener("resize", setupShredCanvas)
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current)
      particlesRef.current = []
      runningRef.current = false
    }
  }, [])

  const load = async () => {
    await syncFromChatGpt(true)
  }

  const toggle = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const toggleFiltered = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const item of filtered) {
        next.add(item.id)
      }
      return next
    })
  }

  const clearAllSelection = () => {
    setSelected(new Set())
  }

  const deleteSelected = async () => {
    const queue = items
      .map((item, index) => ({
        id: item.id,
        title: conversationTitle(item),
        order: index + 1
      }))
      .filter((item) => selected.has(item.id))
    if (queue.length === 0) return
    setPendingDeleteItems(queue)
  }

  const pauseDelete = async () => {
    pauseRef.current = true
    setDeletePaused(true)
    const current = progress?.current ?? 0
    const total = progress?.total ?? 0
    await setCleanupState({ status: "paused", current, total, updatedAt: Date.now() })
  }

  const resumeDelete = async () => {
    pauseRef.current = false
    setDeletePaused(false)
    const current = progress?.current ?? 0
    const total = progress?.total ?? 0
    await setCleanupState({ status: "running", current, total, updatedAt: Date.now() })
  }

  const waitIfPaused = async (current: number, total: number) => {
    while (pauseRef.current) {
      setProgress({ current, total, label: "已暂停删除" })
      await setCleanupState({ status: "paused", current, total, updatedAt: Date.now() })
      await sleep(PAUSE_POLL_MS)
    }
  }

  const confirmDelete = async () => {
    const queue = pendingDeleteItems ?? []
    if (queue.length === 0) return
    setPendingDeleteItems(null)
    setError(null)
    setDeleting(true)
    pauseRef.current = false
    setDeletePaused(false)
    await setCleanupState({ status: "running", current: 0, total: queue.length, updatedAt: Date.now() })
    const failed: string[] = []
    const failedIds = new Set<string>()
    const deletedIds = new Set<string>()
    for (let i = 0; i < queue.length; i += 1) {
      await waitIfPaused(i, queue.length)
      const item = queue[i]
      const id = item.id
      setProgress({
        current: i + 1,
        total: queue.length,
        label: `正在删除 ${i + 1}/${queue.length} · 列表第 ${item.order} 条：${item.title}`
      })
      await setCleanupState({
        status: "running",
        current: i + 1,
        total: queue.length,
        updatedAt: Date.now()
      })
      try {
        await deleteConversation(id)
        deletedIds.add(id)
        const row = rowRefs.current[id]
        if (row) spawnParticlesFromRow(row)
        setTearingIds((prev) => new Set(prev).add(id))
        await sleep(ROW_VANISH_MS)
        setItems((prev) => prev.filter((item) => item.id !== id))
        delete rowRefs.current[id]
        setSelected((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
        setTearingIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      } catch (e: unknown) {
        failedIds.add(id)
        failed.push(`${item.title}: ${errorMessage(e)}`)
      }
      await waitIfPaused(i + 1, queue.length)
      await sleep(DELETE_DELAY_MS)
    }

    await setConversationCache<ConversationMeta>(
      items.filter((item) => !deletedIds.has(item.id))
    )
    setSelected((prev) => {
      const next = new Set(prev)
      for (const { id } of queue) {
        if (!failedIds.has(id)) next.delete(id)
      }
      return next
    })
    if (failed.length > 0) setError(`删除失败 ${failed.length} 个：${failed[0]}`)
    await setCleanupState({
      status: "done",
      current: queue.length,
      total: queue.length,
      updatedAt: Date.now()
    })
    setProgress(null)
    setDeleting(false)
    setDeletePaused(false)
  }

  const cacheText = cacheUpdatedAt
    ? `本地记录：${new Date(cacheUpdatedAt).toLocaleTimeString()}`
    : "本地记录：暂无"

  return (
    <div
      ref={stageRef}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: "12px",
        overflow: "visible"
      }}>
      <style>{receiptCss}</style>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          zIndex: 8
        }}
      />
      {pendingDeleteItems && (
        <div
          style={{
            position: "absolute",
            inset: "0",
            zIndex: 3,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "18px",
            background: "rgba(0,0,0,0.18)",
            backdropFilter: "blur(2px)"
          }}>
          <div
            style={{
              width: "100%",
              boxSizing: "border-box",
              border: "1px solid rgba(128,128,128,0.28)",
              borderRadius: "12px",
              padding: "14px",
              color: styles.numInput.color,
              background: styles.numInput.background,
              boxShadow: "0 16px 40px rgba(0,0,0,0.22)"
            }}>
            <div style={{ fontWeight: 700, marginBottom: "8px" }}>确认删除</div>
            <div style={{ fontSize: "12px", lineHeight: 1.6, marginBottom: "12px" }}>
              将按列表顺序逐个删除 {pendingDeleteItems.length} 个对话。先删除列表第
              {pendingDeleteItems[0]?.order} 条：
              {pendingDeleteItems[0]?.title}
            </div>
            <div style={styles.row}>
              <button type="button" style={styles.ghostBtn} onClick={() => setPendingDeleteItems(null)}>
                <span style={styles.iconText}>
                  <UiIcon name="x" />
                  取消
                </span>
              </button>
              <button type="button" style={styles.stopBtn} onClick={() => void confirmDelete()}>
                <span style={styles.iconText}>
                  <UiIcon name="trash" />
                  确认删除
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
      <div style={styles.row}>
        <button
          type="button"
          style={{ ...styles.primaryBtn, ...(busy ? styles.disabled : {}) }}
          disabled={busy}
          onClick={() => void load()}>
          <span style={styles.iconText}>
            <UiIcon name="download" />
            获取对话
          </span>
        </button>
        <button
          type="button"
          style={{ ...styles.stopBtn, ...(busy || selected.size === 0 ? styles.disabled : {}) }}
          disabled={busy || selected.size === 0}
          onClick={() => void deleteSelected()}>
          <span style={styles.iconText}>
            <UiIcon name="trash" />
            删除选中
          </span>
        </button>
      </div>

      {deleting && (
        <div style={styles.row}>
          {deletePaused ? (
            <button type="button" style={styles.primaryBtn} onClick={() => void resumeDelete()}>
              <span style={styles.iconText}>
                <UiIcon name="play" />
                继续删除
              </span>
            </button>
          ) : (
            <button type="button" style={styles.ghostBtn} onClick={() => void pauseDelete()}>
              <span style={styles.iconText}>
                <UiIcon name="pause" />
                暂停删除
              </span>
            </button>
          )}
        </div>
      )}

      <label>
        <span style={styles.label}>按标题筛选</span>
        <input
          value={filter}
          disabled={busy}
          style={styles.numInput}
          onChange={(event) => setFilter(event.currentTarget.value)}
          placeholder="输入标题关键字"
        />
      </label>

      {progress && (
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
        </div>
      )}

      {error && <div style={styles.error}>{error}</div>}

      <div style={styles.statusRow}>
        <span>{filtered.length} / {items.length} 个对话</span>
        <span>{selected.size} 已选 · 当前 {selectedInFiltered}</span>
      </div>
      <div style={styles.hint}>
        <span style={styles.iconHint}>
          <UiIcon name="clock" />
          {cacheText} · 每隔约 5 分钟自动同步
        </span>
      </div>

      {(filtered.length > 0 || selected.size > 0) && (
        <div style={styles.row}>
          <button
            type="button"
            style={{
              ...styles.ghostBtn,
              ...(busy || filtered.length === 0 || selectedInFiltered === filtered.length
                ? styles.disabled
                : {})
            }}
            disabled={busy || filtered.length === 0 || selectedInFiltered === filtered.length}
            onClick={toggleFiltered}>
            <span style={styles.iconText}>
              <UiIcon name="check" />
              选择筛选结果
            </span>
          </button>
          <button
            type="button"
            style={{
              ...styles.ghostBtn,
              ...(busy || selected.size === 0 ? styles.disabled : {})
            }}
            disabled={busy || selected.size === 0}
            onClick={clearAllSelection}>
            <span style={styles.iconText}>
              <UiIcon name="x" />
              清空所有选择
            </span>
          </button>
        </div>
      )}

      <div style={receiptListStyle}>
        {filtered.slice(0, 300).map((item) => {
          const title = conversationTitle(item)
          const tearing = tearingIds.has(item.id)
          return (
            <label
              key={item.id}
              ref={(el) => {
                rowRefs.current[item.id] = el
              }}
              style={{
                position: "relative",
                display: "flex",
                alignItems: "flex-start",
                gap: "8px",
                boxSizing: "border-box",
                width: "100%",
                minHeight: "56px",
                flex: "0 0 auto",
                padding: "9px 8px 9px 10px",
                color: "#202020",
                background: tearing
                  ? "transparent"
                  : "linear-gradient(180deg, rgba(255,255,255,0.92), rgba(247,244,232,0.92))",
                borderTop: `1px dashed ${tearing ? "transparent" : "rgba(38,38,38,0.18)"}`,
                borderLeft: `3px solid ${
                  tearing ? "transparent" : selected.has(item.id) ? "#3b82f6" : "transparent"
                }`,
                cursor: busy ? "not-allowed" : "pointer",
                overflow: "hidden",
                animation: tearing
                  ? `cormorant-row-shred-fade ${ROW_VANISH_MS}ms cubic-bezier(.22,1,.36,1) forwards`
                  : undefined,
                willChange: tearing ? "transform, opacity" : undefined,
                transformOrigin: "left center",
                lineHeight: 1.35
              }}>
              <input
                type="checkbox"
                checked={selected.has(item.id)}
                disabled={busy}
                style={{
                  opacity: tearing ? 0.18 : 1,
                  transition: "opacity 120ms ease"
                }}
                onChange={(event) => toggle(item.id, event.currentTarget.checked)}
              />
              <span
                style={{
                  minWidth: 0,
                  flex: 1,
                  opacity: tearing ? 0.18 : 1,
                  transition: "opacity 120ms ease"
                }}>
                <span
                  data-shred-part="title"
                  style={{ display: "block", fontWeight: 600, wordBreak: "break-word" }}>
                  {title}
                </span>
                <span
                  data-shred-part="meta"
                  style={{ display: "block", fontSize: "11px", opacity: 0.62 }}>
                  {metaTime(item)} · {item.id}
                </span>
              </span>
            </label>
          )
        })}
      </div>

      {filtered.length > 300 && (
        <div style={styles.hint}>
          <span style={styles.iconHint}>
            <UiIcon name="info" />
            当前只渲染前 300 条；继续缩小标题筛选可定位更多结果。
          </span>
        </div>
      )}
      <div style={styles.hint}>
        <span style={styles.iconHint}>
          <UiIcon name="info" />
          删除走 ChatGPT 后端接口，只隐藏选中的对话，不改写左侧栏 DOM。
        </span>
      </div>
    </div>
  )
}
