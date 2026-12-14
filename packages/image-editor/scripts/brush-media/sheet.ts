// SPDX-License-Identifier: Apache-2.0
// A contact sheet of the brush media and a demo stroke of each preset, for the owner to look
// at (docs/spec/image-editor.md, Brush engine): WebP pictures and an index.html beside them.
import { sampleGrain, type GrayMap } from '../../src/brush/grain'
import { PAPER_IDS, TIP_IDS, mediaFiles, type PaperId, type TipId } from '../../src/brush/media'
import { BRUSH_PRESETS, type BrushPreset, type BrushValues } from '../../src/brush/presets'
import type { StrokePoint } from '../../src/brush/resample'
import { webpLossless } from '../../src/formats/webp-lossless'
import { drawPaper, drawTip } from './generate'
import { paintStroke } from './stamp'

type Rgb = [number, number, number]
const PAPER_TONE: Rgb = [246, 241, 228]
const INK: Rgb = [24, 22, 20]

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
function sCurve(w: number, h: number, margin: number): StrokePoint[] {
  return Array.from({ length: 60 }, (_, i) => {
    const t = i / 59
    return {
      x: margin + t * (w - 2 * margin),
      y: h / 2 + (h / 2 - margin) * Math.sin(t * 2 * Math.PI) * 0.8,
      pressure: t < 0.5 ? 0.3 + 1.4 * t : 1 - 0.8 * (t - 0.5),
    }
  })
}

const tipsOf = (values: BrushValues) => {
  const shape = values.tip?.shape
  return shape && (TIP_IDS as readonly string[]).includes(shape) ? drawTip(shape as TipId) : null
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
      files.push([
        `tip-${name}`,
        compose(
          m.width,
          m.height,
          Float32Array.from(m.data, (v) => v / 255),
          INK,
          null,
        ),
      ])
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
  for (const preset of BRUSH_PRESETS) {
    const paperId = GROUP_PAPER[preset.group]
    const paper = papers.get(paperId)!
    // the small pens at twice their size, so the sheet shows their texture
    const values =
      (preset.values.size ?? 16) < 10
        ? { ...preset.values, size: 2 * preset.values.size! }
        : preset.values
    const cov = paintStroke(W, H, sCurve(W, H, 40), values, tipsOf(values), paper)
    files.push([`preset-${preset.id}.webp`, compose(W, H, cov, COLOURS[preset.id] ?? INK, paper)])
    const wet = preset.values.wet ? '; looks complete with batch 3 (wet)' : ''
    figure(
      `preset-${preset.id}.webp`,
      `${preset.group} · ${preset.name} (${preset.id}): tip ${values.tip?.shape ?? 'round'}, size ${values.size ?? 16}, on ${paperId} paper${wet}`,
    )
  }
  const preset = (id: string) => BRUSH_PRESETS.find((p) => p.id === id)!.values
  const xuan = papers.get('xuan')!
  // a large piece of xuan paper with one ink stroke, the paper's relief shown as raking light would
  const xieyi = { ...preset('xieyi'), size: 90, texture: { grain: 30 } }
  const big = paintStroke(
    1024,
    640,
    Array.from({ length: 80 }, (_, i) => {
      const t = i / 79
      return {
        x: 120 + 780 * t,
        y: 470 - 320 * t + 90 * Math.sin(t * Math.PI * 1.5),
        pressure: Math.min(1, 0.45 + 1.6 * t * (1 - t) + 0.3 * t),
      }
    }),
    xieyi,
    tipsOf(xieyi),
    xuan,
  )
  files.push(['demo-xuan-large.webp', compose(1024, 640, big, INK, xuan, 0.3)])
  figure(
    'demo-xuan-large.webp',
    'Xuan paper at 1:1 (1024 × 640 of the 512 px tile, its relief exaggerated) with one Xieyi stroke at 90 px, grain 30 %',
  )
  const white = preset('flying-white')
  const fast = [
    { x: 40, y: 90 },
    { x: 600, y: 70 },
    { x: 1160, y: 95 },
  ]
  const long = paintStroke(1200, 160, fast, { ...white, size: 60 }, tipsOf(white), xuan)
  files.push(['demo-flying-white-long.webp', compose(1200, 160, long, INK, xuan)])
  figure(
    'demo-flying-white-long.webp',
    'Flying white, one long stroke at 60 px: solid while wet, the gaps open as the ink runs out',
  )
  const splash = preset('splashed-ink')
  const splashCov = new Float32Array(1200 * 260)
  for (let k = 0; k < 7; k++)
    paintStroke(
      1200,
      260,
      [{ x: 90 + k * 165, y: 130 + 40 * Math.sin(k) }],
      splash,
      tipsOf(splash),
      xuan,
      k + 1,
      splashCov,
    )
  files.push(['demo-splashed-ink.webp', compose(1200, 260, splashCov, INK, xuan)])
  figure(
    'demo-splashed-ink.webp',
    'Splashed ink: single dabs, a variant, a turn and a scatter per seed',
  )
  html.push('</div>')
  files.push([
    'index.html',
    `<!doctype html><meta charset="utf-8"><title>Brush media, batch 2b</title><style>body{font:14px system-ui;margin:24px;background:#ddd}figure{display:inline-block;margin:8px;vertical-align:top}figcaption{max-width:760px}img{display:block;background:#fff}.col figure{display:block}</style><h1>Brush media and presets (batch 2b; generated, deterministic)</h1>${html.join('')}`,
  ])
  return files
}
