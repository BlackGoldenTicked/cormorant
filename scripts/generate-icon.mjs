// 生成 assets/icon.png（512x512）。无第三方依赖：手写 PNG + zlib。
// 图样：accent 圆角底 + 白色山峦/太阳，呼应「出图」。

import { deflateSync } from "node:zlib"
import { writeFileSync, mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const SIZE = 512
const ACCENT = [0xd9, 0x77, 0x56]
const WHITE = [0xff, 0xff, 0xff]

const inRoundedRect = (x, y, r) => {
  const min = 0
  const max = SIZE - 1
  const cx = Math.min(Math.max(x, min + r), max - r)
  const cy = Math.min(Math.max(y, min + r), max - r)
  const dx = x - cx
  const dy = y - cy
  return dx * dx + dy * dy <= r * r || (x >= min + r && x <= max - r) || (y >= min + r && y <= max - r)
}

const pixel = (x, y) => {
  if (!inRoundedRect(x, y, 96)) return [0, 0, 0, 0]
  // 太阳
  const sunX = 350
  const sunY = 165
  if ((x - sunX) ** 2 + (y - sunY) ** 2 <= 46 ** 2) return [...WHITE, 255]
  // 山峦（两座三角）
  const baseY = 380
  const peak1 = Math.abs(x - 200) * 1.15
  const peak2 = Math.abs(x - 330) * 1.4
  const mountainTop = Math.min(baseY - (170 - peak1), baseY - (120 - peak2))
  if (y >= mountainTop && y <= baseY) return [...WHITE, 255]
  return [...ACCENT, 255]
}

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
let p = 0
for (let y = 0; y < SIZE; y++) {
  raw[p++] = 0 // filter: none
  for (let x = 0; x < SIZE; x++) {
    const [r, g, b, a] = pixel(x, y)
    raw[p++] = r
    raw[p++] = g
    raw[p++] = b
    raw[p++] = a
  }
}

const crcTable = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

const crc32 = (buf) => {
  let c = 0xffffffff
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, "ascii")
  const body = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0))
])

const here = dirname(fileURLToPath(import.meta.url))
const assetsDir = join(here, "..", "assets")
mkdirSync(assetsDir, { recursive: true })
writeFileSync(join(assetsDir, "icon.png"), png)
console.log(`Wrote assets/icon.png (${png.length} bytes)`)
