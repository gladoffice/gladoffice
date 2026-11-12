// SPDX-License-Identifier: Apache-2.0
// Quality bench of the content-aware fill (docs/spec/picture-editor.md, Content-aware fill).
// Run by hand, single-threaded:
//
//   bunx tsx packages/picture-editor/bench/patch-quality.ts [options] [photo.ppm …]
//
//   --out <dir>        write side-by-side PNGs there (truth | hole | baseline | current)
//   --baseline <file>  a copy of an earlier patchmatch.ts to compare against
//   --large            also time a 4000 × 3000 picture with a 300 px hole
//   --only <a,b>       only the pictures with these names
//
// Pictures: procedural textures made here from a fixed seed, and any photographs given as
// binary PPM (P6), e.g. `magick photo.webp -crop 512x384+0+0 photo.ppm`. Each picture gets
// three holes (a small blob, a 60 px square, a long stroke); for each the bench prints
//   ratio  texture energy (mean luminance gradient) inside the fill ÷ the truth's (1 = same)
//   mae    mean absolute error against the truth, 0–255 (a blur scores well here, unfairly)
//   seam   mean step across the hole's edge ÷ the truth's step across the same pixel pairs
//   ms     CPU time of the fill, cropped as the editor crops it (fillSelection); CPU time,
//          not wall time, so a busy machine does not skew the comparison
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { zlibSync } from 'fflate'
import { fillSelection } from '../src/patch'
import { inpaint, type Picture } from '../src/patchmatch'

type Inpaint = typeof inpaint

function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

function picture(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Picture {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y)
      data.set([r, g, b, 255], (y * w + x) * 4)
    }
  return { width: w, height: h, data }
}

/** smooth value noise with the given cell size */
function valueNoise(seed: number, cell: number) {
  const random = rng(seed)
  const n = 64
  const grid = Float32Array.from({ length: n * n }, () => random())
  const at = (i: number, j: number) => grid[(((j % n) + n) % n) * n + (((i % n) + n) % n)]!
  return (x: number, y: number) => {
    const fx = x / cell
    const fy = y / cell
    const i = Math.floor(fx)
    const j = Math.floor(fy)
    const u = fx - i
    const v = fy - j
    const su = u * u * (3 - 2 * u)
    const sv = v * v * (3 - 2 * v)
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * su
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * su
    return a + (b - a) * sv
  }
}

const S = 384

function procedural(): [string, Picture][] {
  const grain = rng(7)
  const n1 = valueNoise(1, 24)
  const n2 = valueNoise(2, 6)
  const n3 = valueNoise(3, 2)
  const noise = picture(S, S, (x, y) => {
    const v = 0.5 * n1(x, y) + 0.3 * n2(x, y) + 0.2 * n3(x, y)
    return [60 + 120 * v, 90 + 130 * v, 40 + 60 * v]
  })
  const bricks = rng(11)
  const shade = Float32Array.from({ length: 4096 }, () => bricks())
  const brick = picture(S, S, (x, y) => {
    const row = Math.floor(y / 16)
    const off = row % 2 ? 16 : 0
    const col = Math.floor((x + off) / 32)
    const mortar = y % 16 < 2 || (x + off) % 32 < 2
    const g = (grain() - 0.5) * 30
    if (mortar) return [190 + g, 185 + g, 175 + g]
    const s = shade[(row * 64 + col) & 4095]! * 50
    return [150 + s + g, 70 + s / 2 + g, 50 + g]
  })
  const stones = rng(13)
  const blobs = Array.from({ length: 900 }, () => [stones() * S, stones() * S, 3 + stones() * 7, 80 + stones() * 120])
  const cells = new Map<number, number[][]>()
  for (const b of blobs) {
    const k = Math.floor(b[1]! / 16) * 64 + Math.floor(b[0]! / 16)
    cells.set(k, [...(cells.get(k) ?? []), b])
  }
  const gravel = picture(S, S, (x, y) => {
    let v = 60
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++)
        for (const [bx, by, r, c] of cells.get((Math.floor(y / 16) + j) * 64 + Math.floor(x / 16) + i) ?? []) {
          const d = Math.hypot(x - bx!, y - by!)
          if (d < r!) v = c! * (1 - (0.5 * (x - bx! + y - by!)) / (2 * r!))
        }
    const g = (grain() - 0.5) * 16
    return [v + g, v * 0.9 + g, v * 0.75 + g]
  })
  const sky = picture(S, S, (_x, y) => {
    const t = y / S
    const g = (grain() - 0.5) * 8
    return [90 + 120 * t + g, 140 + 80 * t + g, 230 - 10 * t + g]
  })
  const smooth = picture(S, S, (x, y) => [40 + (150 * x) / S, 80 + (100 * y) / S, 200 - (60 * (x + y)) / (2 * S)])
  const warp = valueNoise(5, 40)
  const wood = picture(S, S, (x, y) => {
    const d = Math.hypot(x - 0.3 * S, (y + 0.8 * S) * 0.25) + 18 * warp(x, y)
    const ring = 0.5 + 0.5 * Math.sin(d * 0.6)
    const g = (grain() - 0.5) * 10
    return [150 + 50 * ring + g, 100 + 35 * ring + g, 55 + 20 * ring + g]
  })
  // structure: a straight sloping edge between grass-like noise and plain grain
  const edge = picture(S, S, (x, y) => {
    const g = (grain() - 0.5) * 10
    if (y > 0.45 * S + 0.25 * (x - S / 2)) {
      const v = 0.6 * n2(x, y) + 0.4 * n3(x, y)
      return [50 + 60 * v, 110 + 90 * v, 40 + 30 * v]
    }
    return [200 + g, 205 + g, 215 + g]
  })
  return [
    ['noise', noise],
    ['brick', brick],
    ['gravel', gravel],
    ['wood', wood],
    ['sky', sky],
    ['smooth', smooth],
    ['edge', edge],
  ]
}

function readPpm(path: string): Picture {
  const bytes = readFileSync(path)
  const head = bytes.subarray(0, 64).toString('latin1')
  const m = /^P6\s+(?:#.*\s+)*(\d+)\s+(\d+)\s+(\d+)\s/.exec(head)
  if (!m || m[3] !== '255') throw new Error(`${path}: not an 8-bit binary PPM`)
  const w = Number(m[1])
  const h = Number(m[2])
  const rgb = bytes.subarray(m[0].length)
  const data = new Uint8ClampedArray(w * h * 4)
  for (let q = 0; q < w * h; q++) data.set([rgb[q * 3]!, rgb[q * 3 + 1]!, rgb[q * 3 + 2]!, 255], q * 4)
  return { width: w, height: h, data }
}

function holes(w: number, h: number): [string, Uint8Array][] {
  const cx = w >> 1
  const cy = h >> 1
  const make = (inside: (x: number, y: number) => boolean) => {
    const m = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) m[y * w + x] = 255
    return m
  }
  // a stroke 8 px wide from (cx − 75, cy − 40) to (cx + 75, cy + 40)
  const [ax, ay, bx, by] = [cx - 75, cy - 40, cx + 75, cy + 40]
  const len2 = (bx - ax) ** 2 + (by - ay) ** 2
  return [
    ['blob', make((x, y) => (x - cx) ** 2 + ((y - cy) * 1.3) ** 2 < 11 ** 2)],
    ['rect', make((x, y) => Math.abs(x - cx) < 30 && Math.abs(y - cy) < 30)],
    [
      'stroke',
      make((x, y) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2))
        return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) < 4
      }),
    ],
  ]
}

const lum = (d: Uint8ClampedArray, q: number) => 0.299 * d[q * 4]! + 0.587 * d[q * 4 + 1]! + 0.114 * d[q * 4 + 2]!

interface Score {
  ratio: number
  mae: number
  seam: number
  ms: number
}

function score(truth: Picture, out: Uint8ClampedArray, hole: Uint8Array, ms: number): Score {
  const { width: w, height: h } = truth
  let gOut = 0
  let gTruth = 0
  let err = 0
  let px = 0
  let sOut = 0
  let sTruth = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const q = y * w + x
      if (!hole[q]) continue
      px++
      for (let c = 0; c < 3; c++) err += Math.abs(out[q * 4 + c]! - truth.data[q * 4 + c]!)
      for (const [nq, ok] of [
        [q + 1, x + 1 < w],
        [q + w, y + 1 < h],
      ] as const) {
        if (!ok || !hole[nq]) continue
        gOut += Math.abs(lum(out, q) - lum(out, nq))
        gTruth += Math.abs(lum(truth.data, q) - lum(truth.data, nq))
      }
      for (const [nq, ok] of [
        [q - 1, x > 0],
        [q + 1, x + 1 < w],
        [q - w, y > 0],
        [q + w, y + 1 < h],
      ] as const) {
        if (!ok || hole[nq]) continue
        sOut += Math.abs(lum(out, q) - lum(out, nq))
        sTruth += Math.abs(lum(truth.data, q) - lum(truth.data, nq))
      }
    }
  return {
    ratio: gOut / Math.max(gTruth, 1e-6),
    mae: err / (3 * px),
    seam: sOut / Math.max(sTruth, 1e-6),
    ms,
  }
}

async function run(fill: Inpaint, truth: Picture, hole: Uint8Array): Promise<[Uint8ClampedArray, number]> {
  const p = { width: truth.width, height: truth.height, data: new Uint8ClampedArray(truth.data) }
  // what was under the hole is unknown: paint it magenta, as the tests do
  for (let q = 0; q < hole.length; q++) if (hole[q]) p.data.set([255, 0, 255, 255], q * 4)
  const t = process.cpuUsage()
  await fillSelection(p as never, hole, async (picture, h) => {
    fill(picture, h)
    return picture.data
  })
  const used = process.cpuUsage(t)
  return [p.data, (used.user + used.system) / 1000]
}

// PNG writer (RGBA, no filter) for the side-by-side pictures
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = crcTable[(c ^ b) & 255]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function png(w: number, h: number, rgba: Uint8ClampedArray): Uint8Array {
  const raw = new Uint8Array(h * (w * 4 + 1))
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(body.length + 12)
    const view = new DataView(out.buffer)
    view.setUint32(0, body.length)
    out.set(new TextEncoder().encode(type), 4)
    out.set(body, 8)
    view.setUint32(body.length + 8, crc(out.subarray(4, body.length + 8)))
    return out
  }
  const ihdr = new Uint8Array(13)
  const v = new DataView(ihdr.buffer)
  v.setUint32(0, w)
  v.setUint32(4, h)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlibSync(raw)),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** the hole's box grown by 24 px, from each picture, side by side, at 2× */
function sideBySide(pictures: Uint8ClampedArray[], w: number, h: number, hole: Uint8Array): Uint8Array {
  let [x0, y0, x1, y1] = [w, h, 0, 0]
  for (let q = 0; q < hole.length; q++)
    if (hole[q]) {
      const x = q % w
      const y = (q / w) | 0
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
    }
  ;[x0, y0, x1, y1] = [Math.max(0, x0 - 24), Math.max(0, y0 - 24), Math.min(w - 1, x1 + 24), Math.min(h - 1, y1 + 24)]
  const cw = x1 - x0 + 1
  const ch = y1 - y0 + 1
  const gap = 4
  const W = (cw * 2 + gap) * pictures.length
  const H = ch * 2
  const out = new Uint8ClampedArray(W * H * 4).fill(255)
  pictures.forEach((pic, k) => {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < cw * 2; x++) {
        const q = (y0 + (y >> 1)) * w + x0 + (x >> 1)
        out.set(pic.subarray(q * 4, q * 4 + 4), (y * W + k * (cw * 2 + gap) + x) * 4)
      }
  })
  return png(W, H, out)
}

async function main() {
  const args = process.argv.slice(2)
  let outDir: string | null = null
  let baseline: Inpaint | null = null
  let large = false
  let only: string[] | null = null
  const photos: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--out') outDir = resolve(args[++i]!)
    else if (a === '--baseline')
      baseline = ((await import(pathToFileURL(resolve(args[++i]!)).href)) as { inpaint: Inpaint }).inpaint
    else if (a === '--large') large = true
    else if (a === '--only') only = args[++i]!.split(',')
    else photos.push(a)
  }
  if (outDir) mkdirSync(outDir, { recursive: true })
  const set: [string, string, Picture][] = [
    ...procedural().map(([name, p]) => ['texture', name, p] as [string, string, Picture]),
    ...photos.map((path) => ['photo', basename(path).replace(/\.ppm$/, ''), readPpm(path)] as [string, string, Picture]),
  ]
  const fmt = (s: Score) =>
    `${s.ratio.toFixed(2).padStart(5)} ${s.mae.toFixed(1).padStart(5)} ${s.seam.toFixed(2).padStart(5)} ${s.ms.toFixed(0).padStart(5)}`
  const head = '  ratio   mae  seam    ms'
  if (baseline) console.log(`${''.padEnd(26)}baseline${''.padEnd(19)}current`)
  console.log(`${'picture'.padEnd(18)}${'hole'.padEnd(8)}${baseline ? `${head} |` : ''}${head}`)
  const classes = new Map<string, { base: Score[]; cur: Score[] }>()
  for (const [kind, name, truth] of set) {
    if (only && !only.includes(name)) continue
    const cls = kind === 'photo' ? 'photo' : ['sky', 'smooth'].includes(name) ? 'smooth' : name === 'edge' ? 'edge' : 'texture'
    const bucket = classes.get(cls) ?? { base: [], cur: [] }
    classes.set(cls, bucket)
    for (const [hname, hole] of holes(truth.width, truth.height)) {
      const [cur, ms] = await run(inpaint, truth, hole)
      const sc = score(truth, cur, hole, ms)
      bucket.cur.push(sc)
      let line = `${`${kind}/${name}`.padEnd(18)}${hname.padEnd(8)}`
      const shown = [truth.data, Uint8ClampedArray.from(truth.data, (v, i) => (hole[i >> 2] && (i & 3) !== 3 ? [255, 0, 255][i & 3]! : v))]
      if (baseline) {
        const [base, bms] = await run(baseline, truth, hole)
        const bs = score(truth, base, hole, bms)
        bucket.base.push(bs)
        line += `${fmt(bs)} |`
        shown.push(base)
      }
      console.log(line + fmt(sc))
      shown.push(cur)
      if (outDir) writeFileSync(`${outDir}/${name}-${hname}.png`, sideBySide(shown, truth.width, truth.height, hole))
    }
  }
  console.log('\nmean per class (dev = mean |ln ratio|, 0 = the texture energy of the truth)')
  const mean = (xs: Score[]): Score => ({
    ratio: xs.reduce((s, x) => s + x.ratio, 0) / xs.length,
    mae: xs.reduce((s, x) => s + x.mae, 0) / xs.length,
    seam: xs.reduce((s, x) => s + x.seam, 0) / xs.length,
    ms: xs.reduce((s, x) => s + x.ms, 0) / xs.length,
  })
  const dev = (xs: Score[]) => (xs.reduce((s, x) => s + Math.abs(Math.log(x.ratio)), 0) / xs.length).toFixed(2).padStart(5)
  for (const [cls, { base, cur }] of classes)
    console.log(
      `${cls.padEnd(20)}${base.length ? `${dev(base)} ${fmt(mean(base))} |` : ''}${dev(cur)} ${fmt(mean(cur))}`,
    )
  if (large) {
    const n = valueNoise(9, 12)
    const big = picture(4000, 3000, (x, y) => {
      const v = n(x, y)
      return [80 + 100 * v, 120 + 80 * v, 60 + 40 * v]
    })
    const hole = new Uint8Array(4000 * 3000)
    for (let y = 1350; y < 1650; y++) hole.fill(255, y * 4000 + 1850, y * 4000 + 2150)
    for (const [label, fill] of [...(baseline ? ([['baseline', baseline]] as const) : []), ['current', inpaint] as const]) {
      const [, ms] = await run(fill, big, hole)
      console.log(`4000 × 3000, 300 px hole, ${label}: ${ms.toFixed(0)} ms`)
    }
  }
}

await main()
