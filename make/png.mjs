// png.mjs — reads 8-bit RGBA PNGs, and writes still and animated ones in up to 256 colours
import { deflateSync, inflateSync, crc32 } from 'node:zlib'

const SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function read(file) {
  const parts = []
  let w = 0, h = 0
  for (let at = 8; at < file.length;) {
    const size = file.readUInt32BE(at)
    const type = file.toString('latin1', at + 4, at + 8)
    const body = file.subarray(at + 8, at + 8 + size)
    if (type === 'IHDR') {
      w = body.readUInt32BE(0); h = body.readUInt32BE(4)
      if (body[8] !== 8 || body[9] !== 6 || body[12]) throw new Error('only plain 8-bit RGBA PNGs')
    }
    if (type === 'IDAT') parts.push(body)
    at += size + 12
  }
  const raw = inflateSync(Buffer.concat(parts))
  const data = new Uint8Array(w * h * 4)
  const row = w * 4
  for (let y = 0; y < h; y++) {
    const kind = raw[y * (row + 1)]
    for (let x = 0; x < row; x++) {
      const a = x >= 4 ? data[y * row + x - 4] : 0
      const b = y ? data[(y - 1) * row + x] : 0
      const c = x >= 4 && y ? data[(y - 1) * row + x - 4] : 0
      const p = a + b - c
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind]
      data[y * row + x] = raw[y * (row + 1) + 1 + x] + guess
    }
  }
  return { w, h, data }
}

const chunk = (type, body) => {
  const out = Buffer.alloc(body.length + 12)
  out.writeUInt32BE(body.length, 0)
  out.write(type, 4, 'latin1')
  body.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, body.length + 8)), body.length + 8)
  return out
}
const pack = (px, w, box) => {
  const raw = Buffer.alloc((box.w + 1) * box.h)
  for (let y = 0; y < box.h; y++) raw.set(px.subarray((box.y + y) * w + box.x, (box.y + y) * w + box.x + box.w), y * (box.w + 1) + 1)
  return deflateSync(raw, { level: 9 })
}
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeUInt32BE(v, i * 4)); return b }

/** `still` and each frame's `px` hold palette numbers, a byte each; 0 is kept for "as before". Delays in ms. */
export function write({ w, h, palette, still, frames = [] }) {
  const all = { x: 0, y: 0, w, h }
  const out = [SIGN, chunk('IHDR', Buffer.concat([u32(w, h), Buffer.from([8, 3, 0, 0, 0])]))]
  if (frames.length) out.push(chunk('acTL', u32(frames.length, 0)))
  out.push(chunk('PLTE', Buffer.from([[0, 0, 0], ...palette].flat())), chunk('tRNS', Buffer.from([0])))
  out.push(chunk('IDAT', pack(still, w, all))) // what a viewer that can't animate shows
  let n = 0
  let was = null
  for (const { px, delay } of frames) {
    let box = all
    let show = px
    if (was) {
      let [x0, y0, x1, y1] = [w, h, -1, -1]
      show = new Uint8Array(px.length)
      for (let i = 0; i < px.length; i++) if (px[i] !== was[i]) {
        const x = i % w, y = (i / w) | 0
        show[i] = px[i]
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
      box = x1 < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
    }
    const time = Buffer.from([delay >> 8, delay & 255, 1000 >> 8, 1000 & 255, 0, was ? 1 : 0])
    out.push(chunk('fcTL', Buffer.concat([u32(n++, box.w, box.h, box.x, box.y), time])))
    out.push(chunk('fdAT', Buffer.concat([u32(n++), pack(show, w, box)])))
    was = px
  }
  out.push(chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(out)
}
