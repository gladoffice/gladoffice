// SPDX-License-Identifier: Apache-2.0
import type { Shadow } from '../types'

/**
 * PowerPoint's shadows (docs/spec/editors.md, Shape and picture effects): outer, inner
 * and perspective. An outer shadow at full size is a CSS drop shadow; the others are
 * drawn as the element's silhouette.
 */

export const SHADOW_ALIGNS = ['t', 'b', 'l', 'r', 'tl', 'tr', 'bl', 'br', 'ctr'] as const

/** a shadow CSS drop-shadow draws as it is: outer, at full size, not skewed */
export function isPlainShadow(s: Shadow): boolean {
  return !s.inner && (s.sx ?? 1) === 1 && (s.sy ?? 1) === 1 && !s.kx && !s.ky
}

/** the point a perspective silhouette scales and skews around, in the element's px */
function anchor(align: string | undefined, w: number, h: number): [number, number] {
  const a = align === 'ctr' ? '' : (align ?? 'b')
  const x = a.includes('l') ? 0 : a.includes('r') ? w : w / 2
  const y = a.startsWith('t') ? 0 : a.startsWith('b') ? h : h / 2
  return [x, y]
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4

/**
 * The silhouette's transform (an SVG or CSS `matrix`) in the element's px: scaled and
 * skewed around its anchor, then moved by the offset.
 */
export function shadowMatrix(s: Shadow, w: number, h: number): string {
  const [ax, ay] = anchor(s.align, w, h)
  const a = s.sx ?? 1
  const d = s.sy ?? 1
  const b = Math.tan(((s.ky ?? 0) * Math.PI) / 180)
  const c = Math.tan(((s.kx ?? 0) * Math.PI) / 180)
  const e = ax + s.x - (a * ax + c * ay)
  const f = ay + s.y - (b * ax + d * ay)
  return `matrix(${[a, b, c, d, e, f].map(r4).join(' ')})`
}

/** the offset as PowerPoint's distance (px) and angle (degrees clockwise from the right) */
export function shadowPolar(s: Shadow): { distance: number; angle: number } {
  const distance = Math.hypot(s.x, s.y)
  const angle = distance ? ((((Math.atan2(s.y, s.x) * 180) / Math.PI) % 360) + 360) % 360 : 0
  return { distance: Math.round(distance * 100) / 100, angle: Math.round(angle) }
}

/** the offset for a distance and angle */
export function shadowOffset(distance: number, angle: number): { x: number; y: number } {
  const rad = (angle * Math.PI) / 180
  return {
    x: Math.round(Math.cos(rad) * distance * 100) / 100,
    y: Math.round(Math.sin(rad) * distance * 100) / 100,
  }
}

interface Preset {
  /** px on a 1080-high page */
  distance: number
  angle: number
  blur: number
  color: string
  inner?: boolean
  sx?: number
  sy?: number
  kx?: number
}

const outer = (angle: number): Preset => ({ distance: 6, angle, blur: 8, color: '#00000066' })
const inner = (angle: number): Preset => ({
  distance: 8,
  angle,
  blur: 10,
  color: '#00000080',
  inner: true,
})

/**
 * PowerPoint's shadow gallery in its order (3 × 3 outer and inner, then perspective):
 * 3 pt outer offsets with 4 pt blur, 4 pt inner ones with 5 pt blur, and ground shadows
 * (a silhouette flipped and squashed to 23 or 30 %, leaning by its skew).
 */
export const SHADOW_PRESETS: Record<string, Preset> = {
  'outer-br': outer(45),
  'outer-b': outer(90),
  'outer-bl': outer(135),
  'outer-r': outer(0),
  'outer-c': { distance: 0, angle: 0, blur: 10, color: '#00000066' },
  'outer-l': outer(180),
  'outer-tr': outer(315),
  'outer-t': outer(270),
  'outer-tl': outer(225),
  'inner-tl': inner(45),
  'inner-t': inner(90),
  'inner-tr': inner(135),
  'inner-l': inner(0),
  'inner-c': { distance: 0, angle: 0, blur: 18, color: '#00000080', inner: true },
  'inner-r': inner(180),
  'inner-bl': inner(315),
  'inner-b': inner(270),
  'inner-br': inner(225),
  'perspective-ul': { distance: 0, angle: 225, blur: 12, color: '#00000033', sy: -0.23, kx: 13.34 },
  'perspective-ur': {
    distance: 0,
    angle: 315,
    blur: 12,
    color: '#00000033',
    sy: -0.23,
    kx: -13.34,
  },
  'perspective-b': { distance: 12, angle: 90, blur: 12, color: '#00000033', sy: -0.23 },
  'perspective-ll': { distance: 18, angle: 90, blur: 12, color: '#00000040', sy: -0.3, kx: 20 },
  'perspective-lr': { distance: 18, angle: 90, blur: 12, color: '#00000040', sy: -0.3, kx: -20 },
}

/** a preset's shadow on a page `scale` times 1080 px high; a colour of the user's own keeps its RGB */
export function presetShadow(key: string, scale = 1, color?: string): Shadow {
  const p = SHADOW_PRESETS[key]!
  const rgb = color && /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : p.color.slice(0, 7)
  return {
    ...shadowOffset(p.distance * scale, p.angle),
    blur: Math.round(p.blur * scale * 100) / 100,
    color: rgb + p.color.slice(7),
    ...(p.inner ? { inner: true } : {}),
    ...(p.sy !== undefined ? { sx: p.sx ?? 1, sy: p.sy, align: 'b' } : {}),
    ...(p.kx ? { kx: p.kx } : {}),
  }
}
