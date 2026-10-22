// SPDX-License-Identifier: Apache-2.0
import { HOSTED } from './hosted'

/**
 * Hosted narrower siblings of hosted families, with their width in percent of the
 * family's normal width (measured on the Latin letters at weight 400, 2026-10-22).
 * Formats without a width setting (PowerPoint) name the sibling nearest a text's width
 * (docs/spec/editors.md, Font width and variable axes).
 */
const SIBLINGS: Record<string, [family: string, width: number][]> = {
  Archivo: [['Archivo Narrow', 81]],
  Barlow: [
    ['Barlow Semi Condensed', 88],
    ['Barlow Condensed', 74],
  ],
  'PT Sans': [['PT Sans Narrow', 81]],
  Roboto: [['Roboto Condensed', 88]],
  Saira: [
    ['Saira Semi Condensed', 87],
    ['Saira Condensed', 74],
  ],
}

/**
 * The family that draws `family` at `stretch` percent without a width axis: the hosted
 * sibling nearest to it when that is nearer than the family's own normal width, else
 * the family itself.
 */
export function widthFamily(family: string, stretch = 100): string {
  let best = family
  let distance = Math.abs(stretch - 100)
  for (const [sibling, width] of SIBLINGS[family] ?? []) {
    if (!HOSTED[sibling]) continue
    const d = Math.abs(stretch - width)
    if (d < distance) [best, distance] = [sibling, d]
  }
  return best
}
