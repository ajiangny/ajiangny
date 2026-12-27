// bonsai.mjs — draws this year's GitHub contributions as a bonsai, into dist/
//
//   GITHUB_TOKEN=… node make/bonsai.mjs
//
// The tree is the one on ajiangart.com: the year's total decides which of six stands in
// the pot, printed as dots through an 8×8 Bayer matrix. It grows from the bare pot month
// by month while the total counts up, then sways for a while and starts again.
// No dependencies; .github/workflows/bonsai.yml runs it every day.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { read, write } from './png.mjs'

const USER = 'ajiangny'
const LEVEL_FROM = [1, 20, 100, 250, 500, 1000] // contributions in a year for each tree
const SIZES = [
  { name: 'bonsai', w: 846, h: 480, tree: 216, big: 'big', pad: 36, dogs: [252, 650] },
  { name: 'bonsai-small', w: 398, h: 420, tree: 158, big: 'mid', pad: 20, dogs: [84, 364] },
]
const S = 2           // px per css px
const TREE = 128      // px, the art
const RIM = 105       // the pot's top row; level 0 is the pot alone
const FOOT = 8        // empty rows under the pot
const FRAMES = 8
const FRAME_MS = 190
const GROW_MS = 3000
const CHANGE_MS = 650
const STEP_MS = 95    // between frames while it grows
const SWAYS = 13      // rounds of swaying before it grows again
const [SPLIT, SPLIT_CHANGE] = [0.3, 2.2] // orange/blue offset in dots, at rest and mid-change

const INK = [14, 14, 16]
const BONE = [238, 236, 231]
const art = (name) => read(readFileSync(new URL(`art/${name}.png`, import.meta.url)))
const glyphs = JSON.parse(readFileSync(new URL('glyphs.json', import.meta.url), 'utf8'))

// ── The numbers ──
async function months() {
  const now = new Date().getUTCFullYear()
  const part = (y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { contributionCalendar { weeks { contributionDays { date contributionCount } } } }`
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'User-Agent': 'bonsai' },
    body: JSON.stringify({ query: `{ user(login: "${USER}") { ${part(now - 1)} ${part(now)} } }` }),
  })
  const user = res.ok && (await res.json()).data?.user
  if (!user) throw new Error(`GitHub didn't answer with contributions (${res.status})`)
  const of = (year) => {
    const sums = Array(12).fill(0)
    for (const week of user[`y${year}`].contributionCalendar.weeks) for (const d of week.contributionDays) {
      if (d.date.startsWith(`${year}-`)) sums[+d.date.slice(5, 7) - 1] += d.contributionCount
    }
    return { year, sums }
  }
  // January shouldn't open on an empty pot.
  const [before, newest] = [of(now - 1), of(now)]
  return levelOf(total(newest.sums)) >= 3 || levelOf(total(before.sums)) <= levelOf(total(newest.sums)) ? newest : before
}
const total = (sums) => sums.reduce((a, b) => a + b, 0)
const levelOf = (n) => LEVEL_FROM.filter((from) => n >= from).length

// ── The tree ──
const bayer = (x, y) => {
  let v = 0
  for (let b = 0; b < 3; b++) v = (v << 2) | ((((x >> b) ^ (y >> b)) & 1) << 1) | ((y >> b) & 1)
  return ((v + 0.5) / 64) * 255
}
const blur = (src, side) => {
  const mid = 1 - 2 * side
  const a = src.map((v, i) => v * mid + ((i % TREE ? src[i - 1] : 0) + (i % TREE < TREE - 1 ? src[i + 1] : 0)) * side)
  return a.map((v, i) => v * mid + ((a[i - TREE] ?? 0) + (a[i + TREE] ?? 0)) * side)
}
const levels = [1, 2, 3, 4, 5, 6].map((level) => {
  const { w, data } = art(`level-${level}`)
  return Array.from({ length: FRAMES }, (_, f) => {
    const at = (i) => ((((i / TREE) | 0) * w) + f * TREE + (i % TREE)) * 4
    const solid = Float32Array.from({ length: TREE * TREE }, (_, i) => (data[at(i) + 3] > 127 ? 1 : 0))
    const lit = solid.map((v, i) => (v && data[at(i)] > 120 ? 1 : 0))
    const near = blur(solid, 0.22)
    // The art's own checkerboard shading averages out into real mid-tones.
    return { mask: blur(solid, 0.1), light: blur(lit, 0.22).map((v, i) => (near[i] > 0.05 ? Math.min(1, v / near[i]) : 0)) }
  })
})
/** How brightly each of n×n dots is lit, 0..255. */
function tone(level, frame, n) {
  const { mask, light } = levels[Math.max(1, level) - 1][frame]
  const out = new Float32Array(n * n)
  const place = (i) => Math.max(0, Math.min(TREE - 1.001, ((i + 0.5) * TREE) / n - 0.5))
  for (let y = 0; y < n; y++) {
    const v = place(y)
    if (level === 0 && v < RIM - 0.5) continue
    for (let x = 0; x < n; x++) {
      const u = place(x)
      const i = (v | 0) * TREE + (u | 0)
      const [fx, fy] = [u % 1, v % 1]
      const at = (a) => (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + TREE] * (1 - fx) + a[i + TREE + 1] * fx) * fy
      if (at(mask) > 0.5) out[y * n + x] = 255 * (0.2 + 0.8 * at(light))
    }
  }
  return out
}

// ── The picture ──
const palette = []
const known = new Map()
const colour = (r, g, b) => {
  const key = (r << 16) | (g << 8) | b
  if (!known.has(key)) {
    if (palette.length === 255) throw new Error('too many colours')
    known.set(key, palette.push([r, g, b]))
  }
  return known.get(key)
}
/** Bone at one of 16 strengths on the ink. */
const shade = (a) => colour(...INK.map((v, i) => Math.round(v + (BONE[i] - v) * Math.round(a * 15) / 15)))
const dogs = [art('chanel'), art('coco')]

function draw(size, { light, split, frame, count, year, grown, sums }) {
  const [W, H] = [size.w * S, size.h * S]
  const px = new Uint8Array(W * H).fill(shade(0))
  const rect = (x, y, w, h, c) => { for (let j = Math.max(0, y); j < Math.min(H, y + h); j++) px.fill(c, j * W + Math.max(0, x), j * W + Math.min(W, x + w)) }
  const text = (font, words, x, y, strength, middle = false) => {
    const { h, chars } = glyphs[font]
    if (middle) x -= [...words].reduce((s, c) => s + chars[c].step, 0) / 2
    for (const c of words) {
      const { w, left, step, a } = chars[c]
      const bits = Buffer.from(a, 'base64')
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        if (bits[j * w + i] > 8) px[(y + j) * W + Math.round(x) + left + i] = shade((bits[j * w + i] / 255) * strength)
      }
      x += step
    }
  }
  const floor = H - (size.pad + 44) * S // where the pot and the dogs stand

  const n = size.tree
  const dot = 2 * S
  const x0 = Math.round((W - n * dot) / 2)
  const y0 = floor - Math.round((n * (TREE - FOOT)) / TREE) * dot
  const whole = Math.floor(split)
  const part = split - whole
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const at = (d) => (x + d < 0 || x + d >= n ? 0 : light[y * n + x + d])
    const th = bayer(x, y)
    const red = at(whole) * (1 - part) + at(whole + 1) * part > th
    const cyan = at(-whole) * (1 - part) + at(-whole - 1) * part > th
    if (red || cyan) rect(x0 + x * dot, y0 + y * dot, dot, dot, red && cyan ? shade(1) : red ? colour(255, 112, 48) : colour(92, 146, 255))
  }

  dogs.forEach(({ w, h, data }, d) => {
    const wide = w / FRAMES
    for (let y = 0; y < h; y++) for (let x = 0; x < wide; x++) {
      const i = (y * w + ((frame + d * 3) % FRAMES) * wide + x) * 4
      if (data[i + 3] > 127) rect(size.dogs[d] * S - wide + x * S, floor - h * S + y * S, S, S, colour(data[i], data[i + 1], data[i + 2]))
    }
  })

  const pad = size.pad * S
  text(size.big, count.toLocaleString('en-US'), pad, pad - 8 * S, 1)
  text('small', 'contributions', pad, pad - 8 * S + glyphs[size.big].h + 2 * S, 0.66)
  text('small', `in ${year}`, pad, pad - 8 * S + glyphs[size.big].h + 22 * S, 0.66)

  // The months: how much of each cell is inked says how busy it was.
  const cell = (W - 2 * pad) / 12
  const top = floor
  sums.forEach((sum, i) => {
    const [a, b] = [Math.round(pad + i * cell), Math.round(pad + (i + 1) * cell)]
    const ink = i <= grown ? [1, 10, 50, 200].filter((from) => sum >= from).length : 0
    rect(a, top, b - a, 18 * S, shade(0.28))
    rect(a + S, top + S, b - a - 2 * S, 16 * S, shade(0))
    for (let y = 0; y < 8; y++) for (let x = 0; x < ((b - a - 2 * S) / dot) | 0; x++) {
      const on = [false, (x % 4 === 0 && y % 4 === 0) || (x % 4 === 2 && y % 4 === 2), x % 2 === 0 && y % 2 === 0, (x + y) % 2 === 0, true][ink]
      if (on) rect(a + S + x * dot, top + S + y * dot, dot, dot, shade(1))
    }
    if (ink === 4) rect(a + S, top + S, b - a - 2 * S, 16 * S, shade(1))
    text('small', 'JFMAMJJASOND'[i], (a + b) / 2, top + 22 * S, i <= grown ? 0.8 : 0.4, true)
  })
  return px
}

const { year, sums } = await months()
const last = sums.reduce((at, n, i) => (n > 0 ? i : at), 0)
const all = total(sums)
const out = new URL('../dist/', import.meta.url)
mkdirSync(out, { recursive: true })

for (const size of SIZES) {
  const tones = new Map()
  const lit = (level, frame) => {
    const key = level * FRAMES + frame
    if (!tones.has(key)) tones.set(key, tone(level, frame, size.tree))
    return tones.get(key)
  }
  const frames = []
  // Growing
  let level = 0
  let now = lit(0, 0)
  let before = now
  let since = -Infinity
  const end = (GROW_MS * (last + 1)) / 12 + CHANGE_MS
  for (let t = 0; t < end; t += STEP_MS) {
    const p = (t / GROW_MS) * 12
    const grown = Math.min(last, Math.floor(p))
    const sofar = total(sums.slice(0, grown))
    const count = Math.round(sofar + sums[grown] * Math.min(1, p - grown))
    if (levelOf(count) !== level) { level = levelOf(count); before = now; since = t - STEP_MS }
    const k = Math.min(1, (t - since) / CHANGE_MS)
    const frame = Math.floor(t / FRAME_MS) % FRAMES
    const to = lit(level, frame)
    now = to.map((v, i) => before[i] + (v - before[i]) * k)
    frames.push({ delay: STEP_MS, px: draw(size, { light: now, split: SPLIT + (SPLIT_CHANGE - SPLIT) * 4 * k * (1 - k), frame, count, year, grown, sums }) })
  }
  // Swaying
  const round = Array.from({ length: FRAMES }, (_, frame) => ({ delay: FRAME_MS, px: draw(size, { light: lit(levelOf(all), frame), split: SPLIT, frame, count: all, year, grown: last, sums }) }))
  for (let i = 0; i < SWAYS; i++) frames.push(...round)

  const picture = { w: size.w * S, h: size.h * S, still: round[0].px }
  for (const [name, moving] of [[size.name, frames], [`${size.name}-still`, []]]) {
    const file = write({ ...picture, palette, frames: moving })
    writeFileSync(new URL(`${name}.png`, out), file)
    console.log(`${name}.png  ${Math.round(file.length / 1024)} KB  ${all} contributions in ${year}, tree ${levelOf(all)}`)
  }
}
