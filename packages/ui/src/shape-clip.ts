// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from the former packages/ui/src/shape-gallery.tsx so
// React-free code (packages/docs-core) can import it.
import { isPillPreset, presetPath, presetPolygon } from '@gladoffice/pptx-render/preset-geometry'

export const round2 = (v: number) => Math.round(v * 100) / 100

export function polygonPathD(pts: number[]): string {
  const parts: string[] = []
  for (let i = 0; i < pts.length; i += 2) {
    parts.push(`${i === 0 ? 'M' : 'L'} ${round2(pts[i]!)} ${round2(pts[i + 1]!)}`)
  }
  return parts.join(' ') + ' Z'
}

export function roundRectPathD(w: number, h: number, r: number): string {
  return (
    `M ${round2(r)} 0 L ${round2(w - r)} 0 A ${round2(r)} ${round2(r)} 0 0 1 ${round2(w)} ${round2(r)} L ${round2(w)} ${round2(h - r)} ` +
    `A ${round2(r)} ${round2(r)} 0 0 1 ${round2(w - r)} ${round2(h)} L ${round2(r)} ${round2(h)} A ${round2(r)} ${round2(r)} 0 0 1 0 ${round2(h - r)} ` +
    `L 0 ${round2(r)} A ${round2(r)} ${round2(r)} 0 0 1 ${round2(r)} 0 Z`
  )
}

/** Open V arrowhead stroke at (x2,y2), pointing away from (x1,y1). */
export function arrowHeadD(x1: number, y1: number, x2: number, y2: number, len: number): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const l = Math.hypot(dx, dy) || 1
  const ux = dx / l
  const uy = dy / l
  const bx = x2 - ux * len
  const by = y2 - uy * len
  const wl = len * 0.6
  return `M ${round2(bx - uy * wl)} ${round2(by + ux * wl)} L ${round2(x2)} ${round2(y2)} L ${round2(bx + uy * wl)} ${round2(by - ux * wl)}`
}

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
    for (let i = 0; i < poly.length; i += 2)
      pts.push(`${round2(poly[i]!)}% ${round2(poly[i + 1]!)}%`)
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

/** Track one shape gesture. The editor decides how to preview, insert and cancel it. */
export function listenForShapeDraw(
  host: HTMLElement,
  win: Window,
  handlers: {
    preview: (rect: DrawRectPx) => void
    finish: (rect: DrawRectPx, isClick: boolean) => void
    cancel: () => void
    isCurrent?: () => boolean
  },
): () => void {
  let start: { x: number; y: number } | null = null
  let x = 0
  let y = 0

  function dragRect(x: number, y: number, shift: boolean) {
    if (!start || Math.hypot(x - start.x, y - start.y) <= 3) return null
    return resolveDrawRect(start.x, start.y, x, y, shift)
  }

  function preview(shift: boolean) {
    const rect = dragRect(x, y, shift)
    if (rect) handlers.preview(rect)
  }

  function down(e: MouseEvent) {
    if (handlers.isCurrent && !handlers.isCurrent()) {
      e.preventDefault()
      e.stopPropagation()
      handlers.cancel()
      return
    }
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    x = e.clientX
    y = e.clientY
    start = { x, y }
    win.addEventListener('mousemove', move, true)
    win.addEventListener('mouseup', up, true)
  }
  function move(e: MouseEvent) {
    x = e.clientX
    y = e.clientY
    preview(e.shiftKey)
  }
  function up(e: MouseEvent) {
    if (!start) return
    const rect = dragRect(e.clientX, e.clientY, e.shiftKey)
    handlers.finish(rect ?? { ...start, w: 0, h: 0 }, rect === null)
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') handlers.cancel()
    if (e.key === 'Shift') preview(e.type === 'keydown')
  }

  host.addEventListener('mousedown', down, true)
  win.addEventListener('keydown', key, true)
  win.addEventListener('keyup', key, true)
  return () => {
    host.removeEventListener('mousedown', down, true)
    win.removeEventListener('mousemove', move, true)
    win.removeEventListener('mouseup', up, true)
    win.removeEventListener('keydown', key, true)
    win.removeEventListener('keyup', key, true)
    start = null
  }
}
