// sheet.mjs — draws the parts of the README that don't change by themselves, into sheet/
//
//   npm install --no-save puppeteer && node make/sheet.mjs
//
// The bone sheet is the Work list of ajiangart.com: a picture per row, so that each can be
// a link. To add a project, add it to work.json, run this, and add its row to README.md.
// Its picture is the site's own (public/thumbnail). Also makes glyphs.json, the numbers
// and letters bonsai.mjs writes with. CHROME=path uses a browser that is already there.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import puppeteer from 'puppeteer'

const works = JSON.parse(readFileSync(new URL('work.json', import.meta.url), 'utf8'))
const name = readFileSync(new URL('wordmark.svg', import.meta.url), 'utf8')
const LINKS = ['Portfolio', 'Resume', 'LinkedIn', 'Instagram']
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '')
const THUMB = [144, 80] // dots, finer than the site's so that small pictures can be read

const css = `
* { margin: 0; box-sizing: border-box; }
body { background: #eeece7; color: #0e0e10; font: 400 15px/1.5 'Instrument Sans'; width: var(--w); -webkit-font-smoothing: antialiased; }
.part { width: var(--w); padding: 0 var(--pad); position: relative; overflow: hidden; background: #eeece7; }
.top { height: 432px; padding-top: 44px; }
.top canvas { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: pixelated; }
.top > :not(canvas) { position: relative; }
.top svg { display: block; width: 100%; fill: #0e0e10; }
.top p { font-size: 17px; line-height: 1.55; max-width: 590px; margin-top: 12px; color: rgb(14 14 16 / 0.8); }
.top p:first-of-type { margin-top: 34px; }
.top b { font-weight: 600; color: #0e0e10; }
h2 { font: 300 68px/0.95 Grenze; letter-spacing: -0.03em; }
.head { height: 138px; padding-top: 8px; }
.head p { margin-top: 12px; font-size: 16px; color: rgb(14 14 16 / 0.72); }
.row { height: 104px; }
.row > div { height: 100%; border-top: 1px solid rgb(14 14 16 / 0.28); display: flex; align-items: center; }
.name { font: 300 43px/1 Grenze; white-space: nowrap; }
.role { font-size: 14px; line-height: 1.3; margin-top: 5px; color: rgb(14 14 16 / 0.68); }
.facts { margin-left: auto; display: grid; grid-template-columns: 104px 40px; gap: 16px; font-size: 14px; color: rgb(14 14 16 / 0.72); font-variant-numeric: tabular-nums; }
.row canvas { flex: none; width: ${THUMB[0]}px; height: ${THUMB[1]}px; image-rendering: pixelated; margin-left: 24px; outline: 1px solid #0e0e10; }
.end { height: 40px; }
.end > div { border-top: 1px solid rgb(14 14 16 / 0.28); }
.link { width: calc(var(--w) / 4); height: 84px; padding: 0; display: grid; place-items: center; font: 400 23px/1 Grenze; }
.small .top { height: 398px; padding-top: 28px; }
.small .top p:first-of-type { margin-top: 24px; }
.small .head { height: 142px; }
.small h2 { font-size: 52px; }
.small .row { height: 100px; }
.small .name { font-size: 29px; white-space: normal; line-height: 0.98; }
.small .role { display: none; }
.small .facts { display: flex; gap: 12px; margin: 7px 0 0; }
.small .row canvas { margin-left: auto; }
.small .link { font-size: 21px; }
`
const html = (small) => `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400..700&family=Grenze:wght@300;400&display=block">
<style>:root { --w: ${small ? 398 : 846}px; --pad: ${small ? 20 : 36}px; }${css}</style>
<body class="${small ? 'small' : ''}">
<div class="part top" data-as="top"><canvas></canvas>${name}
<p>Hi there! I’m a computer science student at <b>Queens College</b> in New York, looking for <b>software engineering internships</b>.</p>
<p>I’m <b>President of Code For All</b>, a coding community of over 2,000 on campus, and I lead development of the platform behind <b>HackKnight</b>, our hackathon for 200+ people.</p></div>
<div class="part head" data-as="work"><h2>Selected Work</h2><p>Websites, games and tools I’ve designed and built, alone and with teams.</p></div>
${works.map((w) => {
  const facts = `<div class="facts"><span>${w.kind}</span><span>${w.year}</span></div>`
  return `<div class="part row" data-as="${slug(w.title)}"><div><div><div class="name">${w.title.replace('&', '&amp;')}</div><div class="role">${w.role}</div>${small ? facts : ''}</div>${small ? '' : facts}<canvas data-src="https://www.ajiangart.com/thumbnail/${w.picture}"></canvas></div></div>`
}).join('\n')}
<div class="part end" data-as="end"><div></div></div>
${LINKS.map((l) => `<div class="part link" data-as="${slug(l)}">${l}</div>`).join('')}`

// In the page: the ink behind the name, the two-tone pictures, and the glyphs.
function paint([tw, th]) {
  const bayer = (x, y) => { let v = 0; for (let b = 0; b < 3; b++) v = (v << 2) | ((((x >> b) ^ (y >> b)) & 1) << 1) | ((y >> b) & 1); return (v + 0.5) / 64 }
  const rand = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
  const noise = (x, y) => {
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const f = (t) => t * t * (3 - 2 * t)
    const [u, v] = [f(x - i), f(y - j)]
    return (rand(i, j) * (1 - u) + rand(i + 1, j) * u) * (1 - v) + (rand(i, j + 1) * (1 - u) + rand(i + 1, j + 1) * u) * v
  }
  const top = document.querySelector('.top canvas')
  const [w, h] = [top.width = Math.round(top.clientWidth / 2), top.height = Math.round(top.clientHeight / 2)]
  const pen = top.getContext('2d')
  pen.fillStyle = '#a9a8a8'
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Folded over itself, as the liquid on the site is.
    const [a, b] = [x / 105, y / 105]
    const q = noise(a * 1.3 + 4, b * 1.3) * 3
    const vein = 1 - Math.abs(noise(a + q, b + q * 0.7 + 9) * 2 - 1)
    const ink = Math.max(0, vein - 0.5) * 1.5 * Math.max(0, 1 - (y / h) * 1.7)
    if (ink > bayer(x, y)) pen.fillRect(x, y, 1, 1)
  }
  return Promise.all([...document.querySelectorAll('.row canvas')].map(async (c) => {
    const img = new Image()
    img.src = c.dataset.src
    await img.decode()
    c.width = tw; c.height = th
    const p = c.getContext('2d')
    const k = Math.max(tw / img.naturalWidth, th / img.naturalHeight)
    p.imageSmoothingQuality = 'high'
    p.drawImage(img, (tw - img.naturalWidth * k) / 2, (th - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k)
    const d = p.getImageData(0, 0, tw, th)
    const light = Array.from({ length: tw * th }, (_, i) => (d.data[i * 4] * 0.299 + d.data[i * 4 + 1] * 0.587 + d.data[i * 4 + 2] * 0.114) / 255)
    const sorted = [...light].sort((a, b) => a - b)
    const [lo, hi] = [sorted[Math.floor(sorted.length * 0.03)], sorted[Math.floor(sorted.length * 0.97)]]
    light.forEach((v, i) => {
      const on = (v - lo) / Math.max(0.2, hi - lo) > bayer(i % tw, Math.floor(i / tw))
      d.data.set(on ? [238, 236, 231, 255] : [14, 14, 16, 255], i * 4)
    })
    p.putImageData(d, 0, 0)
  }))
}
function glyphs() {
  const S = 2
  const set = (font, size, chars, tab) => {
    const c = document.createElement('canvas')
    const pen = c.getContext('2d', { willReadFrequently: true })
    const f = `${font.replace('$', `${size * S}px`)}`
    pen.font = f
    const wide = tab ? Math.max(...[...'0123456789'].map((d) => pen.measureText(d).width)) : 0
    const h = Math.ceil(size * S * 1.15)
    const out = {}
    for (const ch of new Set(chars)) {
      pen.font = f
      const own = pen.measureText(ch).width
      const step = tab && ch !== ',' ? wide : own
      const [w, left] = [Math.ceil(step) + 8, -4]
      c.width = w; c.height = h
      pen.font = f
      pen.textBaseline = 'alphabetic'
      pen.fillText(ch, 4 + (step - own) / 2, size * S * 0.88)
      const { data } = pen.getImageData(0, 0, w, h)
      let a = ''
      for (let i = 3; i < data.length; i += 4) a += String.fromCharCode(data[i])
      out[ch] = { w, left, step: Math.round(step * 100) / 100, a: btoa(a) }
    }
    return { h, chars: out }
  }
  const digits = '0123456789,'
  return { big: set('300 $ Grenze', 72, digits, true), mid: set('300 $ Grenze', 54, digits, true), small: set("400 $ 'Instrument Sans'", 15, 'contributions in 0123456789JFMASOND') }
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage()
mkdirSync(new URL('../sheet/', import.meta.url), { recursive: true })
// The pictures are read back dot by dot, which a page may only do with its own.
await page.setBypassCSP(true)
for (const small of [false, true]) {
  await page.setViewport({ width: small ? 398 : 846, height: 1200, deviceScaleFactor: 2 })
  await page.goto('https://www.ajiangart.com/robots.txt')
  await page.setContent(html(small), { waitUntil: 'networkidle0' })
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(paint, THUMB)
  for (const part of await page.$$('[data-as]')) {
    const as = await part.evaluate((e) => e.dataset.as)
    const box = await part.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height] })
    await part.screenshot({ path: new URL(`../sheet/${as}${small ? '-small' : ''}.png`, import.meta.url).pathname })
    if (!small) console.log(as, box.join('×'))
  }
  if (!small) writeFileSync(new URL('glyphs.json', import.meta.url), JSON.stringify(await page.evaluate(glyphs)) + '\n')
}
await browser.close()
