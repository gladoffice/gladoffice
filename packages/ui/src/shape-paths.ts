// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from shape-clip.ts so Docs' page rendering can draw a shape
// without the shape gallery and the draw gesture, which load on use (the shapes chunk).
/** SVG path builders for preset shapes: Docs' shape backgrounds and the gallery previews. */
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
