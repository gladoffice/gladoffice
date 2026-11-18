// SPDX-License-Identifier: Apache-2.0
// An element's own mask and blend mode (docs/spec/motion/masks-blend.md): `clipShape`, one
// shape in the element's box, and `blend`, a mode CSS and canvas 2D share by name. The rules
// are template-rules/composite-rules.mjs, which the template validator runs too.
import { BLEND_MODES, blendProblem, clipShapeProblem } from '../template-rules/composite-rules.mjs'
import type { CanvasElement } from '../types'
import type { MotionFrame } from './frame'

/** one shape in % of the element's box (circle's radius: of the diagonal ÷ √2, as CSS) */
export type ClipShape =
  | { inset: [number, number, number, number]; round?: number }
  | { circle: [number, number, number] }
  | { ellipse: [number, number, number, number] }
  | { polygon: number[] }

export type BlendMode = (typeof BLEND_MODES)[number]

/** an element's own mask and blend (every element type: types.ts ElementBase) */
export interface ElementComposite {
  /** one shape in its box; on a group it clips every child, which moves under it */
  clipShape?: ClipShape
  /** how it mixes with what lies below (not on groups); absent: normal */
  blend?: BlendMode
}

/** a clipShape as the reader keeps it: well formed, else undefined */
export function cleanClipShape(raw: unknown): ClipShape | undefined {
  if (clipShapeProblem(raw)) return undefined
  // the checked fields only, copied (a file's object may carry anything else)
  const v = raw as Record<string, number | number[]>
  const out: Record<string, number | number[]> = {}
  for (const k of ['inset', 'round', 'circle', 'ellipse', 'polygon'])
    if (v[k] !== undefined) out[k] = Array.isArray(v[k]) ? [...v[k]] : v[k]
  return out as ClipShape
}

/** whether `v` is a blend an element of `type` takes */
export const isBlend = (v: unknown, type: string): v is BlendMode =>
  v !== undefined && !blendProblem(v, type)

/** canvas 2D's name for a blend mode (CSS `plus-lighter` is canvas `lighter`) */
export const canvasBlend = (mode: BlendMode): GlobalCompositeOperation =>
  mode === 'plus-lighter' ? 'lighter' : mode

/**
 * How far an element draws outside its box, in page px (masks-blend.md 10.2): the largest of
 * half a shape's stroke, its glow and an outer shadow's larger offset plus its blur; a clip
 * shape is measured in the box grown by it. 0 for a group (a window clips to its box).
 */
export function clipOutset(el: CanvasElement): number {
  let o = 0
  if (
    (el.type === 'shape' || el.type === 'line') &&
    el.strokeWidth > 0 &&
    el.stroke &&
    el.stroke !== 'transparent'
  )
    o = el.strokeWidth / 2
  if ((el.type === 'shape' || el.type === 'image' || el.type === 'line') && el.glow)
    o = Math.max(o, el.glow.size)
  if (el.type === 'shape' || el.type === 'image' || el.type === 'text') {
    const sh = el.shadow
    if (sh && !sh.inner) o = Math.max(o, Math.max(Math.abs(sh.x), Math.abs(sh.y)) + sh.blur)
  }
  return Math.ceil(o)
}

const r = (n: number) => Math.round(n * 1e4) / 1e4
const pct = (n: number) => `${r(n)}%`

/**
 * the CSS `clip-path` of a shape (the player and frameCss write the same for a frame); `boxed`:
 * in the margin box, where the renderer puts an element's outset (10.2)
 */
export function clipShapeCss(s: ClipShape, boxed = false): string {
  return boxed ? `${clipShapeFn(s)} margin-box` : clipShapeFn(s)
}

function clipShapeFn(s: ClipShape): string {
  if ('circle' in s) return `circle(${pct(s.circle[0])} at ${pct(s.circle[1])} ${pct(s.circle[2])})`
  if ('ellipse' in s) {
    const [rx, ry, cx, cy] = s.ellipse
    return `ellipse(${pct(rx)} ${pct(ry)} at ${pct(cx)} ${pct(cy)})`
  }
  if ('polygon' in s) {
    const pts: string[] = []
    for (let i = 0; i + 1 < s.polygon.length; i += 2)
      pts.push(`${pct(s.polygon[i]!)} ${pct(s.polygon[i + 1]!)}`)
    return `polygon(${pts.join(',')})`
  }
  const round = s.round ? ` round ${r(s.round)}px` : ''
  return `inset(${s.inset.map(pct).join(' ')}${round})`
}

/**
 * A frame's clip as a shape: its polygon, else its ellipse, circle or inset (with `round`),
 * as CSS keeps the last one the player writes; none when it has no clip
 */
export function frameClip(f: MotionFrame): ClipShape | null {
  if (f.polygon) return { polygon: f.polygon }
  if (f.ellipse) return { ellipse: f.ellipse }
  if (f.circle) return { circle: f.circle }
  if (f.inset) return f.round ? { inset: f.inset, round: f.round } : { inset: f.inset }
  return null
}

/** a file's element as the reader keeps it: its clipShape and blend well formed, else gone */
export function sanitizeComposite(el: { type: string } & ElementComposite): void {
  if (el.clipShape !== undefined) {
    const clip = cleanClipShape(el.clipShape)
    if (clip) el.clipShape = clip
    else delete el.clipShape
  }
  if (el.blend !== undefined && !isBlend(el.blend, el.type)) delete el.blend
}
