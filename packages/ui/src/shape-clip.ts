// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from the former packages/ui/src/shape-gallery.tsx so
// React-free code (packages/docs-core) can import it.
import { isPillPreset, presetPath, presetPolygon } from '@gladoffice/pptx-render/preset-geometry'

const R = (v: number) => Math.round(v * 100) / 100

/**
 * CSS clip for rendering a filled prstGeom shape as a plain DOM box (docs
 * pages): polygon presets clip with size-independent percentages; path-channel
 * presets need the box size for an absolute path() clip. roundRect/ellipse
 * stay border-radius so CSS borders keep working. Returns undefined when the
 * geometry channels don't cover the preset (callers fall back to a plain box).
 */
export function shapeClipCss(
  prst: string,
  wPx?: number,
  hPx?: number,
): { clipPath?: string; borderRadius?: string } | undefined {
  if (prst === 'rect') return undefined
  if (prst === 'roundRect') return { borderRadius: '12%' }
  if (prst === 'ellipse') return { borderRadius: '50%' }
  if (isPillPreset(prst)) return { borderRadius: '9999px' }
  const poly = presetPolygon(prst, 100, 100)
  if (poly) {
    const pts: string[] = []
    for (let i = 0; i < poly.length; i += 2) pts.push(`${R(poly[i]!)}% ${R(poly[i + 1]!)}%`)
    return { clipPath: `polygon(${pts.join(', ')})` }
  }
  const w = wPx ?? 100
  const h = hPx ?? 100
  const path = presetPath(prst, w, h)
  if (path) {
    const d = path.fillPath ?? path.path
    if (d) return { clipPath: `path('${d}')` }
  }
  return undefined
}

/** A shape-draw gesture's rectangle in viewport px. */
export interface DrawRectPx {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Resolve a drag (viewport px) into the rectangle to draw (Docs and Sheets shape draw
 * mode). Shift locks a square on the larger delta, growing in the drag direction.
 */
export function resolveDrawRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  shift: boolean,
): DrawRectPx {
  let dx = x2 - x1
  let dy = y2 - y1
  if (shift) {
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    dx = dx < 0 ? -side : side
    dy = dy < 0 ? -side : side
  }
  return {
    x: Math.min(x1, x1 + dx),
    y: Math.min(y1, y1 + dy),
    w: Math.abs(dx),
    h: Math.abs(dy),
  }
}
