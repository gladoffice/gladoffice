// SPDX-License-Identifier: Apache-2.0
// A contact sheet of the brush media and a stroke of each preset by the editor's own stroke
// (src/paint.ts), for the owner to look at (docs/spec/image-editor.md, Brush engine): WebP
// pictures and an index.html beside them.
import { drawPaper, drawTip } from '../../src/brush/draw-media'
import { sampleGrain, type GrayMap } from '../../src/brush/grain'
import { PAPER_IDS, TIP_IDS, isTipId, type PaperId } from '../../src/brush/ids'
import { mediaFiles } from '../../src/brush/media'
import { BRUSH_PRESETS, type BrushPreset, type PresetValues } from '../../src/brush/presets'
import { strokeCoverage, type StrokeMaps } from '../../src/brush/preview'
import { en } from '../../src/late/locales/en'
import { webpLossless } from '../../src/formats/webp-lossless'

type Rgb = [number, number, number]
type Point = [number, number, number]
const PAPER_TONE: Rgb = [246, 241, 228]
const INK: Rgb = [18, 16, 15]

/** a map as the lossless WebP file the editor loads */
export function encodeGray(m: GrayMap): Uint8Array {
  const data = new Uint8ClampedArray(m.data.length * 4)
  for (let i = 0; i < m.data.length; i++) data.set([m.data[i]!, m.data[i]!, m.data[i]!, 255], i * 4)
  return webpLossless({ width: m.width, height: m.height, data })
}

const COLOURS: Record<string, Rgb> = {
  'flat-oil': [178, 64, 38],
  'bristle-oil': [36, 84, 140],
  'palette-knife': [222, 170, 40],
  'round-wash': [40, 110, 170],
  'flat-wash': [46, 128, 84],
  'wet-on-wet': [190, 70, 110],
  chalk: [200, 72, 96],
  'soft-pastel': [70, 140, 160],
  marker: [230, 120, 20],
  airbrush: [120, 60, 160],
}

/** the paper each group is shown on (in the app the paper is the picture's) */
const GROUP_PAPER: Record<BrushPreset['group'], PaperId> = {
  basic: 'smooth',
  ink: 'xuan',
  oil: 'canvas',
  watercolour: 'watercolour',
  dry: 'pastel',
  pens: 'smooth',
}

/** a picture of `cov` (0–1) in `colour` over paper shaded by `paper`, its relief `relief` deep */
function compose(
  w: number,
  h: number,
  cov: Float32Array,
  colour: Rgb,
  paper: GrayMap | null,
  relief = 0.08,
): Uint8Array {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      const shade = paper ? 1 - relief + relief * sampleGrain(paper, x + 0.5, y + 0.5, 1) : 1
      for (let c = 0; c < 3; c++)
        data[p * 4 + c] = PAPER_TONE[c]! * shade * (1 - cov[p]!) + colour[c]! * cov[p]!
      data[p * 4 + 3] = 255
    }
  return webpLossless({ width: w, height: h, data })
}

/** an S curve across a w × h box, the pressure rising from 0.3 to 1 and falling to 0.6 */
function sCurve(w: number, h: number, margin: number): Point[] {
  return Array.from({ length: 60 }, (_, i) => {
    const t = i / 59
    return [
      margin + t * (w - 2 * margin),
      h / 2 + (h / 2 - margin) * Math.sin(t * 2 * Math.PI) * 0.8,
      t < 0.5 ? 0.3 + 1.4 * t : 1 - 0.8 * (t - 0.5),
    ]
  })
}

const mapsOf = (values: PresetValues, paper: GrayMap, seed = 1): StrokeMaps => {
  const shape = values.tip?.shape
  return { tipMaps: isTipId(shape) ? drawTip(shape) : null, paper, seed }
}

const preset = (id: string) => BRUSH_PRESETS.find((p) => p.id === id)!.values

/** the demo strokes the owner judges the media by: flying white, xieyi, oil and chalk */
export function demos(papers: Map<PaperId, GrayMap>): [string, Uint8Array, string][] {
  const out: [string, Uint8Array, string][] = []
  const xuan = papers.get('xuan')!
  const white = preset('flying-white')
  const fast: Point[] = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39
    return [40 + 1120 * t, 90 - 25 * Math.sin(t * Math.PI) + 10 * t, 1]
  })
  const fw = { ...white, size: 60 }
  out.push([
    'demo-flying-white-long.webp',
    compose(1200, 180, strokeCoverage(1200, 180, fw, fast, mapsOf(fw, xuan)), INK, xuan),
    'Flying white, one long stroke at 60 px on xuan paper: wet and solid at first, then gaps that start at random places and lengthen as the ink runs out, each hair with its own ink, ragged ends',
  ])
  const strokes = new Float32Array(1200 * 360)
  for (let k = 0; k < 4; k++) {
    const pts: Point[] = Array.from({ length: 30 }, (_, i) => {
      const t = i / 29
      return [
        60 + 250 * k + 200 * t,
        40 + 280 * t + 30 * Math.sin(t * 3 + k),
        0.6 + 0.4 * Math.sin(t * Math.PI),
      ]
    })
    strokeCoverage(1200, 360, white, pts, mapsOf(white, xuan, 7 + k), strokes)
  }
  out.push([
    'demo-flying-white-strokes.webp',
    compose(1200, 360, strokes, INK, xuan),
    'Flying white at its preset size, four strokes, each with its own seed',
  ])
  const xieyi = { ...preset('xieyi'), size: 90, texture: { grain: 30 } }
  const big = strokeCoverage(
    1024,
    640,
    xieyi,
    Array.from({ length: 80 }, (_, i): Point => {
      const t = i / 79
      return [
        120 + 780 * t,
        470 - 320 * t + 90 * Math.sin(t * Math.PI * 1.5),
        Math.min(1, 0.45 + 1.6 * t * (1 - t) + 0.3 * t),
      ]
    }),
    mapsOf(xieyi, xuan),
  )
  out.push([
    'demo-xieyi-large.webp',
    compose(1024, 640, big, INK, xuan, 0.3),
    'Xieyi brush at 90 px on xuan paper (its relief exaggerated), grain 30 %: rich black where loaded, the hairs showing as the ink thins',
  ])
  const canvas = papers.get('canvas')!
  const oil = new Float32Array(1000 * 300)
  for (const [k, id] of (['flat-oil', 'bristle-oil'] as const).entries()) {
    const v = preset(id)
    strokeCoverage(
      1000,
      300,
      v,
      sCurve(1000, 150, 40).map(([x, y, p]): Point => [x, y + 150 * k, p]),
      mapsOf(v, canvas),
      oil,
    )
  }
  out.push([
    'demo-oil.webp',
    compose(1000, 300, oil, COLOURS['flat-oil']!, canvas),
    'Flat oil (top) and Bristle oil (bottom) on canvas',
  ])
  const pastel = papers.get('pastel')!
  const chalk = new Float32Array(1000 * 300)
  for (const [k, id] of (['chalk', 'soft-pastel', 'charcoal'] as const).entries()) {
    const v = preset(id)
    strokeCoverage(
      1000,
      300,
      v,
      sCurve(1000, 100, 30).map(([x, y, p]): Point => [x, y + 100 * k, p]),
      mapsOf(v, pastel),
      chalk,
    )
  }
  out.push([
    'demo-chalk.webp',
    compose(1000, 300, chalk, COLOURS.chalk!, pastel),
    'Chalk, Soft pastel and Charcoal on pastel paper',
  ])
  return out
}

export function contactSheet(): [string, Uint8Array | string][] {
  const files: [string, Uint8Array | string][] = []
  const html: string[] = []
  const figure = (src: string, caption: string) =>
    html.push(`<figure><img src="${src}" alt=""><figcaption>${caption}</figcaption></figure>`)

  html.push('<h2>Bitmap tips (x: the tip\'s long axis)</h2><div class="row">')
  for (const id of TIP_IDS)
    drawTip(id).forEach((m, i) => {
      const name = mediaFiles(id)[i]!
      const cov = Float32Array.from(m.data, (v) => v / 255)
      files.push([`tip-${name}`, compose(m.width, m.height, cov, INK, null)])
      figure(`tip-${name}`, `${name} (${m.width} px)`)
    })
  html.push('</div><h2>Papers (2 × 2 tiles, to show the seams)</h2><div class="row">')
  const papers = new Map(PAPER_IDS.map((id) => [id, drawPaper(id)]))
  for (const [id, g] of papers) {
    const n = g.width * 2
    const data = new Uint8ClampedArray(n * n * 4)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const v = g.data[(y % g.height) * g.width + (x % g.width)]!
        data.set([v, v, v, 255], (y * n + x) * 4)
      }
    files.push([`paper-${id}.webp`, webpLossless({ width: n, height: n, data })])
    figure(`paper-${id}.webp`, id)
  }
  html.push('</div><h2>Presets: an S curve, pen pressure 0.3 → 1 → 0.6</h2><div class="col">')
  const W = 760
  const H = 200
  for (const p of BRUSH_PRESETS) {
    const paperId = GROUP_PAPER[p.group]
    const paper = papers.get(paperId)!
    // the small pens at twice their size, so the sheet shows their texture
    const values = (p.values.size ?? 16) < 10 ? { ...p.values, size: 2 * p.values.size! } : p.values
    const cov = strokeCoverage(W, H, values, sCurve(W, H, 40), mapsOf(values, paper))
    files.push([`preset-${p.id}.webp`, compose(W, H, cov, COLOURS[p.id] ?? INK, paper)])
    const wet = p.values.wet ? '; looks complete with batch 3 (wet)' : ''
    figure(
      `preset-${p.id}.webp`,
      `${p.group} · ${en[p.name]} (${p.id}): tip ${values.tip?.shape ?? 'round'}, size ${values.size ?? 16}, on ${paperId} paper${wet}`,
    )
  }
  html.push('</div><h2>Demos</h2><div class="col">')
  for (const [name, bytes, caption] of demos(papers)) {
    files.push([name, bytes])
    figure(name, caption)
  }
  html.push('</div>')
  files.push([
    'index.html',
    `<!doctype html><meta charset="utf-8"><title>Brush media and presets</title><style>body{font:14px system-ui;margin:24px;background:#ddd}figure{display:inline-block;margin:8px;vertical-align:top}figcaption{max-width:760px}img{display:block;background:#fff}.col figure{display:block}</style><h1>Brush media and presets (the editor's stroke; generated, deterministic)</h1>${html.join('')}`,
  ])
  return files
}
