// SPDX-License-Identifier: Apache-2.0
/**
 * wedgeRoundRectCallout as ECMA-376 draws it (presetShapeDefinitions): the tail is part of the
 * outline, on the edge that faces the tip, from 2/12 to 5/12 or from 7/12 to 10/12 of it.
 * Upstream lays a separate triangle over the box, whose base an outline shows.
 */
export function roundRectCallout(w: number, h: number, adjust?: Record<string, number>): string {
  const dx = (w * (adjust?.adj1 ?? -20833)) / 100000
  const dy = (h * (adjust?.adj2 ?? 62500)) / 100000
  const r = (Math.min(w, h) * (adjust?.adj3 ?? 16667)) / 100000
  const vertical = Math.abs(dy) > Math.abs((dx * h) / w)
  const [x1, x2] = dx > 0 ? [(w * 7) / 12, (w * 10) / 12] : [w / 6, (w * 5) / 12]
  const [y1, y2] = dy > 0 ? [(h * 7) / 12, (h * 10) / 12] : [h / 6, (h * 5) / 12]
  // a quarter circle's control points stand this far from its corner
  const c = r * (1 - (4 / 3) * Math.tan(Math.PI / 8))
  const at = (...v: number[]) => v.map((n) => Math.round(n * 100) / 100).join(' ')
  const tail = (faces: boolean) => (faces ? [`L ${at(w / 2 + dx, h / 2 + dy)}`] : [])
  return [
    `M ${at(0, r)}`,
    `C ${at(0, c, c, 0, r, 0)}`,
    `L ${at(x1, 0)}`,
    ...tail(vertical && dy <= 0),
    `L ${at(x2, 0)}`,
    `L ${at(w - r, 0)}`,
    `C ${at(w - c, 0, w, c, w, r)}`,
    `L ${at(w, y1)}`,
    ...tail(!vertical && dx > 0),
    `L ${at(w, y2)}`,
    `L ${at(w, h - r)}`,
    `C ${at(w, h - c, w - c, h, w - r, h)}`,
    `L ${at(x2, h)}`,
    ...tail(vertical && dy > 0),
    `L ${at(x1, h)}`,
    `L ${at(r, h)}`,
    `C ${at(c, h, 0, h - c, 0, h - r)}`,
    `L ${at(0, y2)}`,
    ...tail(!vertical && dx <= 0),
    `L ${at(0, y1)}`,
    'Z',
  ].join(' ')
}
