// SPDX-License-Identifier: Apache-2.0
/**
 * SVG path data for preset shapes, shared by the shape gallery previews
 * (`@gladoffice/ui/shape-library`) and the Docs shape backgrounds
 * (packages/docs-core editor/shape-svg.ts). No imports: it rides the FileMenu chunk the
 * editors open with (apps/web/config/shared-helpers.ts, editorHelpers).
 */

/** Rounds a coordinate to two decimals. */
export const R = (v: number): number => Math.round(v * 100) / 100

/** A closed path through a flat [x0, y0, x1, y1, …] point list. */
export function polygonPathD(pts: number[]): string {
  const parts: string[] = []
  for (let i = 0; i < pts.length; i += 2) {
    parts.push(`${i === 0 ? 'M' : 'L'} ${R(pts[i]!)} ${R(pts[i + 1]!)}`)
  }
  return parts.join(' ') + ' Z'
}

function roundRectPathD(w: number, h: number, r: number): string {
  return (
    `M ${R(r)} 0 L ${R(w - r)} 0 A ${R(r)} ${R(r)} 0 0 1 ${R(w)} ${R(r)} L ${R(w)} ${R(h - r)} ` +
    `A ${R(r)} ${R(r)} 0 0 1 ${R(w - r)} ${R(h)} L ${R(r)} ${R(h)} A ${R(r)} ${R(r)} 0 0 1 0 ${R(h - r)} ` +
    `L 0 ${R(r)} A ${R(r)} ${R(r)} 0 0 1 ${R(r)} 0 Z`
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
  return `M ${R(bx - uy * wl)} ${R(by + ux * wl)} L ${R(x2)} ${R(y2)} L ${R(bx + uy * wl)} ${R(by - ux * wl)}`
}

/**
 * The presets drawn from native primitives once the polygon and path channels have no
 * geometry for them: rounded rectangles (Alternate Process too), pills (`pill`: the
 * caller's `isPillPreset`), ellipses and rectangles. Null for anything else.
 */
export function primitiveShapePathD(
  prst: string,
  w: number,
  h: number,
  pill: boolean,
): string | null {
  // Alternate Process is a rounded rectangle, not a pill like Terminator
  if (prst === 'roundRect' || prst === 'flowChartAlternateProcess')
    return roundRectPathD(w, h, Math.min(w, h) * 0.16667)
  if (pill) return roundRectPathD(w, h, Math.min(w, h) / 2)
  if (prst === 'ellipse') {
    const rx = w / 2
    const ry = h / 2
    return `M 0 ${R(ry)} A ${R(rx)} ${R(ry)} 0 1 1 ${R(w)} ${R(ry)} A ${R(rx)} ${R(ry)} 0 1 1 0 ${R(ry)} Z`
  }
  if (prst === 'rect' || prst === 'flowChartProcess')
    return `M 0 0 L ${R(w)} 0 L ${R(w)} ${R(h)} L 0 ${R(h)} Z`
  return null
}
