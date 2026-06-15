// Generates the Cascade app icon with zero dependencies (pure Node).
// Draws a rounded-square red gradient tile with a white "download" mark,
// supersampled for anti-aliasing, and emits:
//   - build/icon.ico        (multi-size, for electron-builder / the .exe)
//   - resources/icon.png    (256px, for the window / taskbar)
//   - build/icon.svg        (vector source, for reference)

import { deflateSync } from 'zlib'
import { mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
mkdirSync(join(root, 'build'), { recursive: true })
mkdirSync(join(root, 'resources'), { recursive: true })

// ---------- geometry (designed in a 256x256 space) ----------
const TOP = [250, 99, 99] // #fa6363
const BOT = [209, 26, 42] // #d11a2a

function lerp(a, b, t) {
  return a + (b - a) * t
}
function gradient(y) {
  const t = Math.max(0, Math.min(1, y / 256))
  return [
    Math.round(lerp(TOP[0], BOT[0], t)),
    Math.round(lerp(TOP[1], BOT[1], t)),
    Math.round(lerp(TOP[2], BOT[2], t))
  ]
}
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x
  const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y
  const dx = x - cx
  const dy = y - cy
  return dx * dx + dy * dy <= r * r
}
function edge(ax, ay, bx, by, px, py) {
  return (ax - px) * (by - py) - (bx - px) * (ay - py)
}
function inTri(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = edge(ax, ay, bx, by, px, py)
  const d2 = edge(bx, by, cx, cy, px, py)
  const d3 = edge(cx, cy, ax, ay, px, py)
  const neg = d1 < 0 || d2 < 0 || d3 < 0
  const pos = d1 > 0 || d2 > 0 || d3 > 0
  return !(neg && pos)
}

// White "download" mark: arrow shaft + head over a base tray.
function inGlyph(x, y) {
  const shaft = inRoundRect(x, y, 114, 56, 142, 150, 10)
  const head = inTri(x, y, 90, 132, 166, 132, 128, 192)
  const tray = inRoundRect(x, y, 74, 198, 182, 216, 9)
  return shaft || head || tray
}

// ---------- render (supersampled) ----------
const BIG = 768 // divisible by every target size -> exact box downscale
const F = BIG / 256

function renderBig() {
  const buf = new Uint8Array(BIG * BIG * 4)
  for (let py = 0; py < BIG; py++) {
    for (let px = 0; px < BIG; px++) {
      const X = (px + 0.5) / F
      const Y = (py + 0.5) / F
      const i = (py * BIG + px) * 4
      if (!inRoundRect(X, Y, 0, 0, 256, 256, 56)) {
        buf[i + 3] = 0
        continue
      }
      let [r, g, b] = gradient(Y)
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
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fa6363"/>
      <stop offset="1" stop-color="#d11a2a"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="256" height="256" rx="56" fill="url(#g)"/>
  <g fill="#fff">
    <rect x="114" y="56" width="28" height="94" rx="10"/>
    <path d="M90 132 H166 L128 192 Z"/>
    <rect x="74" y="198" width="108" height="18" rx="9"/>
  </g>
</svg>
`

// ---------- emit ----------
const SIZES = [16, 24, 32, 48, 64, 128, 256]
const big = renderBig()
const images = SIZES.map((size) => ({ size, png: encodePNG(size, downsample(big, size)) }))

writeFileSync(join(root, 'build', 'icon.ico'), encodeICO(images))
writeFileSync(join(root, 'resources', 'icon.png'), images.find((i) => i.size === 256).png)
writeFileSync(join(root, 'build', 'icon.svg'), SVG)

console.log('✓ build/icon.ico')
console.log('✓ resources/icon.png')
console.log('✓ build/icon.svg')
