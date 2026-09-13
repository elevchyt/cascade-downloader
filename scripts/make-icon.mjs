// Generates the Cascade app icon with zero dependencies (pure Node).
// Draws a rounded-square red gradient tile with a white "download" mark,
// supersampled for anti-aliasing, and emits:
//   - build/icon.ico        (multi-size, for electron-builder / the .exe)
//   - resources/icon.png    (256px, for the window / taskbar)
//   - build/icon.png        (512px, for the Linux AppImage / desktop entry)
//   - build/icon.svg        (vector source, for reference)

import { deflateSync } from 'zlib'
import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(root, 'build'), { recursive: true })
mkdirSync(join(root, 'resources'), { recursive: true })

// ---------- geometry (designed in a 256x256 space) ----------
// Matches the in-app title-bar mark: solid primary-red rounded tile with the
// lucide "download" glyph (stroked arrow into a tray) in white.
const BG = [239, 68, 68] // #ef4444  (Tailwind primary / bg-primary)
const TILE_RADIUS = 56

function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x
  const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y
  const dx = x - cx
  const dy = y - cy
  return dx * dx + dy * dy <= r * r
}

// lucide draws on a 24x24 grid with stroke-width 2 and round caps/joins.
// Map a lucide coordinate into icon space, centered, scaled by S.
const S = 7
const HALF = S // stroke half-width (lucide stroke-width 2 -> 1 unit each side)
const L = (x, y) => [128 + (x - 12) * S, 128 + (y - 12) * S]

// lucide "download": tray (with rounded bottom corners) + chevron + shaft.
const POLYLINES = [
  [L(21, 15), L(21, 19), L(20.41, 20.41), L(19, 21), L(5, 21), L(3.59, 20.41), L(3, 19), L(3, 15)],
  [L(7, 10), L(12, 15), L(17, 10)],
  [L(12, 3), L(12, 15)]
]

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  const cx = ax + t * dx
  const cy = ay + t * dy
  return Math.hypot(px - cx, py - cy)
}

// Inside the stroked glyph if within HALF of any segment (round caps + joins).
function inGlyph(x, y) {
  for (const line of POLYLINES) {
    for (let i = 0; i < line.length - 1; i++) {
      if (segDist(x, y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) <= HALF) {
        return true
      }
    }
  }
  return false
}

// ---------- render (supersampled) ----------
const BIG = 1536 // divisible by every target size -> exact box downscale
const F = BIG / 256

function renderBig() {
  const buf = new Uint8Array(BIG * BIG * 4)
  for (let py = 0; py < BIG; py++) {
    for (let px = 0; px < BIG; px++) {
      const X = (px + 0.5) / F
      const Y = (py + 0.5) / F
      const i = (py * BIG + px) * 4
      if (!inRoundRect(X, Y, 0, 0, 256, 256, TILE_RADIUS)) {
        buf[i + 3] = 0
        continue
      }
      let r = BG[0]
      let g = BG[1]
      let b = BG[2]
      if (inGlyph(X, Y)) {
        r = 255
        g = 255
        b = 255
      }
      buf[i] = r
      buf[i + 1] = g
      buf[i + 2] = b
      buf[i + 3] = 255
    }
  }
  return buf
}

function downsample(big, size) {
  const f = BIG / size
  const out = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0
      for (let yy = 0; yy < f; yy++) {
        for (let xx = 0; xx < f; xx++) {
          const i = ((y * f + yy) * BIG + (x * f + xx)) * 4
          const al = big[i + 3]
          r += big[i] * al
          g += big[i + 1] * al
          b += big[i + 2] * al
          a += al
        }
      }
      const oi = (y * size + x) * 4
      out[oi + 3] = Math.round(a / (f * f))
      if (a > 0) {
        out[oi] = Math.round(r / a)
        out[oi + 1] = Math.round(g / a)
        out[oi + 2] = Math.round(b / a)
      }
    }
  }
  return out
}

// ---------- PNG encoder ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}
function encodePNG(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  const rgbaBuf = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength)
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0 // filter: none
    rgbaBuf.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride)
  }
  const idat = deflateSync(raw, { level: 9 })
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

// ---------- ICO encoder (PNG-compressed entries) ----------
function encodeICO(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(images.length, 4)
  const entries = []
  const datas = []
  let offset = 6 + 16 * images.length
  for (const { size, png } of images) {
    const e = Buffer.alloc(16)
    e[0] = size >= 256 ? 0 : size
    e[1] = size >= 256 ? 0 : size
    e.writeUInt16LE(1, 4) // planes
    e.writeUInt16LE(32, 6) // bpp
    e.writeUInt32LE(png.length, 8)
    e.writeUInt32LE(offset, 12)
    entries.push(e)
    datas.push(png)
    offset += png.length
  }
  return Buffer.concat([header, ...entries, ...datas])
}

// ---------- SVG source (for reference) ----------
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect x="0" y="0" width="256" height="256" rx="56" fill="#ef4444"/>
  <g transform="translate(128 128) scale(7) translate(-12 -12)"
     fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
    <polyline points="7 10 12 15 17 10"/>
    <line x1="12" y1="3" x2="12" y2="15"/>
  </g>
</svg>
`

// ---------- emit ----------
const SIZES = [16, 24, 32, 48, 64, 128, 256]
const big = renderBig()
const images = SIZES.map((size) => ({ size, png: encodePNG(size, downsample(big, size)) }))
const linuxPng = encodePNG(512, downsample(big, 512))

writeFileSync(join(root, 'build', 'icon.ico'), encodeICO(images))
writeFileSync(join(root, 'resources', 'icon.png'), images.find((i) => i.size === 256).png)
writeFileSync(join(root, 'build', 'icon.png'), linuxPng)
writeFileSync(join(root, 'build', 'icon.svg'), SVG)

console.log('✓ build/icon.ico')
console.log('✓ resources/icon.png')
console.log('✓ build/icon.png')
console.log('✓ build/icon.svg')
