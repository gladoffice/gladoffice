// SPDX-License-Identifier: Apache-2.0
/**
 * A light field's targets sampled on the page (docs/spec/video.md, 14, Sampled targets):
 * each text drawn with its font (loaded first) and each picture decoded from its data URL
 * onto a canvas, its mask sampled (`targets.ts jitteredSamples`) into points in units, cached
 * by the target and the count. The drawing is synchronous and runs in the export's worker
 * too, so it never samples: the stage, the picture and the export's page side call this and
 * hand the points over (`FieldSamples`). Loaded on use, with the drawing.
 */
import { fnv1a } from '../animation/random'
import type { FieldTarget, LightField } from '../types-lightfield'
import { LAYER_PARAMS } from './params'
import { jitteredSamples, sampleKey, type FieldSamples } from './targets'

/** makes a family's face ready to draw (the app's hosted fonts; tests and the harness pass their own) */
export type LoadFont = (family: string, weight: number, text: string) => Promise<void>

const loadHosted: LoadFont = async (family, weight, text) => {
  const { ensureFont } = await import('@gladoffice/fonts')
  await ensureFont(family, weight, text).catch(() => undefined)
  await document.fonts?.load(`${weight} 16px ${JSON.stringify(family)}`, text).catch(() => [])
}

/** the most pixels a side of a mask */
const MAX_SIDE = 4096

const cache = new Map<string, Promise<Float32Array | null>>()

const canvasOf = (w: number, h: number) =>
  Object.assign(document.createElement('canvas'), { width: w, height: h })

/** a text's mask: drawn large, then cropped to its ink; its pixels per unit `k` */
async function textMask(t: FieldTarget, n: number, loadFont: LoadFont) {
  const family = t.font ?? 'Inter'
  const weight = t.weight ?? 700
  const size = t.size ?? 200
  const text = t.text!
  await loadFont(family, weight, text)
  const lines = text.split('\n')
  const longest = Math.max(...lines.map((l) => l.length))
  // a pixel a unit, more for a small text with many specks (cells of at least about a pixel)
  const guess = Math.sqrt((n * 4) / Math.max(1, size * size * 0.3 * longest * lines.length))
  let k = Math.min(4, Math.max(1, guess))
  const roomW = (longest * (size + Math.max(0, t.tracking ?? 0)) + size * 2) * k
  const roomH = (lines.length * size * 1.3 + size) * k
  k *= Math.min(1, MAX_SIDE / Math.max(roomW, roomH))
  const c = canvasOf(Math.ceil(Math.min(MAX_SIDE, roomW)), Math.ceil(Math.min(MAX_SIDE, roomH)))
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.font = `${weight} ${size * k}px ${JSON.stringify(family)}, sans-serif`
  g.textBaseline = 'alphabetic'
  g.textAlign = 'center'
  g.fillStyle = '#fff'
  const track = (t.tracking ?? 0) * k
  const spaced = 'letterSpacing' in (g as object)
  if (spaced) (g as unknown as { letterSpacing: string }).letterSpacing = `${track}px`
  lines.forEach((line, i) => {
    const y = size * k * (1 + i * 1.2)
    if (spaced || !track) return g.fillText(line, c.width / 2 + (spaced ? track / 2 : 0), y)
    // letter by letter where the canvas has no letter spacing
    const chars = [...line]
    const widths = chars.map((ch) => g.measureText(ch).width)
    let x = c.width / 2 - (widths.reduce((a, b) => a + b, 0) + track * (chars.length - 1)) / 2
    g.textAlign = 'left'
    chars.forEach((ch, j) => {
      g.fillText(ch, x, y)
      x += widths[j]! + track
    })
    g.textAlign = 'center'
  })
  const img = g.getImageData(0, 0, c.width, c.height)
  // the ink's box: the text is centred on it
  let x0 = c.width
  let y0 = c.height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (img.data[(y * c.width + x) * 4 + 3]! > 0) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  if (x1 < 0) return null
  return { img, k, cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2 }
}

/** a picture's mask: decoded from its data URL into its box */
async function pictureMask(t: FieldTarget) {
  const im = new Image()
  im.src = t.picture!
  await im.decode()
  const aspect =
    im.naturalWidth > 0 && im.naturalHeight > 0 ? im.naturalWidth / im.naturalHeight : 1
  const h = t.height ?? (t.width ? t.width / aspect : 540)
  const w = t.width ?? h * aspect
  const k = Math.min(2, MAX_SIDE / Math.max(w, h))
  const c = canvasOf(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(im, 0, 0, c.width, c.height)
  return { img: g.getImageData(0, 0, c.width, c.height), k, cx: c.width / 2, cy: c.height / 2 }
}

/** `n` points of `target` in units from the layer's centre, sorted by x; null when it has no ink */
export function sampleTarget(
  target: FieldTarget,
  n: number,
  loadFont: LoadFont = loadHosted,
): Promise<Float32Array | null> {
  const key = sampleKey(target, n)
  let hit = cache.get(key)
  if (!hit) {
    if (cache.size > 32) cache.clear()
    hit = (async () => {
      const mask = target.text ? await textMask(target, n, loadFont) : await pictureMask(target)
      if (!mask) return null
      const { img, k, cx, cy } = mask
      const pts = jitteredSamples(img.data, img.width, img.height, n, fnv1a(key))
      if (!pts) return null
      for (let i = 0; i < n; i++) {
        pts[i * 2] = (pts[i * 2]! - cx) / k + (target.x ?? 0)
        pts[i * 2 + 1] = -(pts[i * 2 + 1]! - cy) / k + (target.y ?? 0)
      }
      return pts
    })().catch(() => null)
    cache.set(key, hit)
  }
  return hit
}

/** whether a field has a target to sample */
export const hasTargets = (field: LightField): boolean =>
  field.layers.some((l) => l.kind === 'dust' && (l.from || l.to))

/**
 * Every target of `field` sampled (an unreadable one left out: its specks keep their
 * shape); `{}` for a field without targets.
 */
export async function sampleField(field: LightField, loadFont?: LoadFont): Promise<FieldSamples> {
  const out: FieldSamples = {}
  const jobs: Promise<void>[] = []
  for (const l of field.layers) {
    if (l.kind !== 'dust') continue
    const n = l.count ?? LAYER_PARAMS.count.dust!
    for (const t of [l.from, l.to]) {
      if (!t) continue
      const key = sampleKey(t, n)
      jobs.push(
        sampleTarget(t, n, loadFont).then((pts) => {
          if (pts) out[key] = pts
        }),
      )
    }
  }
  await Promise.all(jobs)
  return out
}
