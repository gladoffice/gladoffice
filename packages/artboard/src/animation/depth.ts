// SPDX-License-Identifier: Apache-2.0
// Depth (docs/spec/motion.md, 5.2): how far an element is from the page plane, which the
// camera and scroll parallax move it by.
import type { CanvasElement } from '../types'
import type { MotionFrame } from './frame'
import { fnv1a } from './random'

const NO_DEPTH_ROLES = new Set(['footer', 'page-number'])

/**
 * The element's depth: its own (`depth`), else inferred from what it is. −1 far … 1 near,
 * 0 the page plane, null fixed (textures, page furniture, masters).
 */
export function depthOf(el: CanvasElement, page: { width: number; height: number }): number | null {
  if (el.depth !== undefined) return el.depth
  if (el.master || el.deco === 'texture' || (el.role && NO_DEPTH_ROLES.has(el.role))) return null
  if (el.deco === 'ornament') {
    if (el.ornamentKind === 'corner') return 0.2
    if (el.ornamentKind === 'edge') return -0.2
    return fnv1a(el.id) % 2 ? 0.2 : -0.2
  }
  // a solid ground or band stays on the page plane: moving it would only show its edges
  if (el.type !== 'image') return 0
  if (el.deco === 'ground') return -1
  // a full-bleed picture: it spans the page's width or height edge to edge
  const fullWidth = el.x <= 1 && el.x + el.width >= page.width - 1
  const fullHeight = el.y <= 1 && el.y + el.height >= page.height - 1
  if (fullWidth || fullHeight) return -1
  if (el.width * el.height >= 0.15 * page.width * page.height) return -0.5
  return 0
}

/**
 * A far picture moved by (x, y) page px keeps its frame: it is scaled just enough to
 * cover the frame and clipped to it, so its edges never show (6.3). Nothing for other
 * elements, rotated ones, or no move.
 */
export function cover(
  el: { type: string; width: number; height: number; rotation: number },
  depth: number | null,
  x: number,
  y: number,
): MotionFrame {
  if (el.type !== 'image' || depth === null || depth >= 0 || el.rotation) return {}
  const w = Math.max(1, el.width)
  const h = Math.max(1, el.height)
  const s = 1 + 2 * Math.max(Math.abs(x) / w, Math.abs(y) / h)
  const margin = 0.5 * (1 - 1 / s)
  const pct = (n: number) => Math.round(n * 1e5) / 1e3
  return {
    scale: s,
    inset: [
      pct(margin - y / (s * h)),
      pct(margin + x / (s * w)),
      pct(margin + y / (s * h)),
      pct(margin - x / (s * w)),
    ],
  }
}
