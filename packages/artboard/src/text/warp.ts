// SPDX-License-Identifier: Apache-2.0
import { presetPolylines } from '../data/ooxml-geometry'
import { OOXML_WARPS } from '../data/ooxml-warps'
import type { TextElement } from '../types'
import { resolveStyle, textParagraphs, type ResolvedRunStyle } from './runs'

/**
 * WordArt text warp (docs/spec/editors.md, WordArt): PowerPoint's `prstTxWarp` presets
 * that follow a line (arches, circles, waves) draw the text along that line, stretched to
 * fill it. Envelope presets (inflate, chevron, slant…) stretch each line between the
 * preset's top and bottom lines (ECMA-376's presetTextWarpDefinitions), glyph by glyph.
 * The buttons draw unwarped (approx).
 */

/** the presets drawn along a path; the pour variants draw as their single-line forms */
const PATHS: Record<string, string> = {
  textArchUp: 'archUp',
  textArchUpPour: 'archUp',
  textArchDown: 'archDown',
  textArchDownPour: 'archDown',
  textCircle: 'circle',
  textCirclePour: 'circle',
  textWave1: 'wave1',
  textWave2: 'wave2',
  textWave4: 'wave2',
  textDoubleWave1: 'doubleWave',
}

/** the envelope presets: each pair of paths is a band's top and bottom line */
const ENVELOPES = new Set([
  'textPlain',
  'textStop',
  'textTriangle',
  'textTriangleInverted',
  'textChevron',
  'textChevronInverted',
  'textRingInside',
  'textRingOutside',
  'textCurveUp',
  'textCurveDown',
  'textCanUp',
  'textCanDown',
  'textInflate',
  'textDeflate',
  'textInflateBottom',
  'textDeflateBottom',
  'textInflateTop',
  'textDeflateTop',
  'textDeflateInflate',
  'textDeflateInflateDeflate',
  'textFadeRight',
  'textFadeLeft',
  'textFadeUp',
  'textFadeDown',
  'textSlantUp',
  'textSlantDown',
  'textCascadeUp',
  'textCascadeDown',
])

/** whether a preset draws warped here: along a path, or in an envelope */
export const warpDrawn = (preset: string | undefined): boolean =>
  !!preset && (preset in PATHS || ENVELOPES.has(preset))

/** whether a preset draws as an envelope */
export const warpEnvelope = (preset: string | undefined): boolean =>
  !!preset && ENVELOPES.has(preset)

/** PowerPoint's warp gallery (Text Effects › Transform), in its order */
export const WARP_GALLERY: Array<{ group: 'Follow path' | 'Warp'; presets: string[] }> = [
  {
    group: 'Follow path',
    presets: ['textArchUp', 'textArchDown', 'textCircle', 'textButton'],
  },
  {
    group: 'Warp',
    presets: [
      'textPlain',
      'textStop',
      'textTriangle',
      'textTriangleInverted',
      'textChevron',
      'textChevronInverted',
      'textRingInside',
      'textRingOutside',
      'textArchUpPour',
      'textArchDownPour',
      'textCirclePour',
      'textButtonPour',
      'textCurveUp',
      'textCurveDown',
      'textCanUp',
      'textCanDown',
      'textWave1',
      'textWave2',
      'textDoubleWave1',
      'textWave4',
      'textInflate',
      'textDeflate',
      'textInflateBottom',
      'textDeflateBottom',
      'textInflateTop',
      'textDeflateTop',
      'textDeflateInflate',
      'textDeflateInflateDeflate',
      'textFadeRight',
      'textFadeLeft',
      'textFadeUp',
      'textFadeDown',
      'textSlantUp',
      'textSlantDown',
      'textCascadeUp',
      'textCascadeDown',
    ],
  },
]

/** one glyph of an envelope warp: its character, its run's look and where it is drawn */
export interface WarpGlyph {
  char: string
  style: ResolvedRunStyle
  /** the SVG transform from the glyph's own space (baseline at 0, advancing from 0) */
  matrix: [number, number, number, number, number, number]
}

/** the line's height at x: a polyline (left to right) read at x, held at its ends */
function heightAt(line: Array<[number, number]>, x: number): number {
  if (!line.length) return 0
  const pts = line[0]![0] <= line[line.length - 1]![0] ? line : [...line].reverse()
  if (x <= pts[0]![0]) return pts[0]![1]
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!
    const [x0, y0] = pts[i - 1]!
    if (x <= x1) return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  return pts[pts.length - 1]![1]
}

let context: CanvasRenderingContext2D | null | undefined
/** a character's advance in px: the browser's measure, else an average glyph */
function advanceOf(char: string, style: ResolvedRunStyle): number {
  if (context === undefined)
    context =
      typeof document === 'undefined'
        ? null
        : (() => {
            try {
              return document.createElement('canvas').getContext('2d')
            } catch {
              return null
            }
          })()
  if (!context) return style.fontSize * (char === ' ' ? 0.3 : 0.6)
  context.font = `${style.italic ? 'italic ' : ''}${style.fontWeight} ${style.fontSize}px '${style.fontFamily}', sans-serif`
  return context.measureText(char).width || style.fontSize * 0.3
}

/** the glyph's height above and below its baseline, as fractions of its size */
const ASCENT = 0.8
const DESCENT = 0.2

/**
 * An envelope warp's glyphs (null for other presets): each paragraph is a line stretched
 * over the box's width, between the band's top and bottom lines (the lines of a band share
 * it from top to bottom; a preset with several bands takes the lines in turn). Each glyph
 * is scaled to the band's height at its middle and slanted with it (approx: a glyph keeps
 * straight sides).
 */
export function warpGlyphs(
  el: TextElement,
  advance: (char: string, style: ResolvedRunStyle) => number = advanceOf,
): WarpGlyph[] | null {
  const preset = el.warp?.preset
  const def = preset && ENVELOPES.has(preset) ? OOXML_WARPS[preset] : undefined
  if (!def) return null
  const w = Math.max(1, el.width)
  const h = Math.max(1, el.height)
  const paths = presetPolylines(def, w, h, el.warp!.adj)
  const bands = Math.floor(paths.length / 2)
  const lines = textParagraphs(el)
    .map((p) =>
      p.runs.flatMap((run) => {
        const style = resolveStyle(el, run)
        const text = el.textTransform === 'uppercase' ? run.text.toUpperCase() : run.text
        return [...text].map((char) => ({ char, style, width: advance(char, style) }))
      }),
    )
    .filter((line) => line.length)
  const out: WarpGlyph[] = []
  lines.forEach((line, i) => {
    // the band this line falls in, and its share of the band
    const band = Math.min(bands - 1, Math.floor((i * bands) / lines.length))
    const inBand = lines.filter((_, j) => Math.floor((j * bands) / lines.length) === band)
    const k = inBand.indexOf(line)
    const top = paths[band * 2]!
    const bottom = paths[band * 2 + 1]!
    const edge = (x: number, f: number) => {
      const t = heightAt(top, x)
      return t + (heightAt(bottom, x) - t) * f
    }
    const from = k / inBand.length
    const to = (k + 1) / inBand.length
    const natural = line.reduce((sum, g) => sum + g.width, 0) || 1
    const sx = w / natural
    let x = 0
    for (const g of line) {
      const x0 = x * sx
      const gw = g.width * sx
      x += g.width
      if (!g.char.trim()) continue
      const xc = x0 + gw / 2
      const step = Math.max(1, gw / 2)
      const t = edge(xc, from)
      const b = edge(xc, to)
      // the band's slope at the glyph: the mean of its top and bottom lines' slopes
      const slope =
        (edge(xc + step, from) -
          edge(xc - step, from) +
          edge(xc + step, to) -
          edge(xc - step, to)) /
        (4 * step)
      const size = g.style.fontSize
      const sy = (b - t) / (size * (ASCENT + DESCENT))
      const r = (n: number) => Math.round(n * 1000) / 1000
      out.push({
        char: g.char,
        style: g.style,
        matrix: [
          r(sx),
          r(slope * sx),
          0,
          r(sy),
          r(x0),
          r(t + size * ASCENT * sy + slope * (x0 - xc)),
        ],
      })
    }
  })
  return out
}

const n = (v: number) => Math.round(v * 100) / 100

/**
 * The line a warped box's text runs along, in the box's px (null: drawn unwarped). An
 * arch or circle keeps the glyphs inside the box: its baseline is one ascent in from the
 * edge it follows.
 */
export function warpPath(
  el: Pick<TextElement, 'warp' | 'width' | 'height' | 'fontSize'>,
): string | null {
  const kind = el.warp && PATHS[el.warp.preset]
  if (!kind) return null
  const w = Math.max(1, el.width)
  const h = Math.max(1, el.height)
  const cx = w / 2
  const cy = h / 2
  const ascent = Math.min(el.fontSize * 0.8, cx, cy)
  if (kind === 'archUp' || kind === 'circle') {
    const rx = Math.max(1, cx - ascent)
    const ry = Math.max(1, cy - ascent)
    const left = `M ${n(cx - rx)} ${n(cy)}`
    const over = `A ${n(rx)} ${n(ry)} 0 0 1 ${n(cx + rx)} ${n(cy)}`
    // a circle runs on round under the box's middle, back to where it started
    return kind === 'circle'
      ? `${left} ${over} A ${n(rx)} ${n(ry)} 0 0 1 ${n(cx - rx)} ${n(cy)}`
      : `${left} ${over}`
  }
  if (kind === 'archDown') {
    // the glyphs stand on the lower arc, their tops towards the middle
    const rx = Math.max(1, cx - el.fontSize * 0.2)
    const ry = Math.max(1, cy - el.fontSize * 0.2)
    return `M ${n(cx - rx)} ${n(cy)} A ${n(rx)} ${n(ry)} 0 0 0 ${n(cx + rx)} ${n(cy)}`
  }
  // waves: a sine through the middle, the baseline half an ascent below it
  const periods = kind === 'doubleWave' ? 2 : 1
  const sign = kind === 'wave2' ? -1 : 1
  const amp = Math.max(0, Math.min(h * 0.18, (h - el.fontSize) / 2))
  const base = cy + ascent / 2
  const points: string[] = []
  for (let i = 0; i <= 48; i++) {
    const x = (w * i) / 48
    const y = base - sign * amp * Math.sin((2 * Math.PI * periods * i) / 48)
    points.push(`${i ? 'L' : 'M'} ${n(x)} ${n(y)}`)
  }
  return points.join(' ')
}

/** the path's length, to stretch the text over (an ellipse by Ramanujan's formula) */
export function warpLength(
  el: Pick<TextElement, 'warp' | 'width' | 'height' | 'fontSize'>,
): number {
  const d = warpPath(el)
  if (!d) return 0
  const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
  if (d.includes('A')) {
    const [rx, ry] = [nums[2]!, nums[3]!]
    const full = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)))
    return d.split('A').length > 2 ? full : full / 2
  }
  let length = 0
  for (let i = 2; i + 1 < nums.length; i += 2)
    length += Math.hypot(nums[i]! - nums[i - 2]!, nums[i + 1]! - nums[i - 1]!)
  return length
}
