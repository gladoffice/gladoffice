// SPDX-License-Identifier: Apache-2.0
import { HOSTED, hostedWidth } from './hosted'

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

/** a difference in width that shows, in percent of the normal width: Archivo Narrow for Archivo at 75 % does not */
const SHOWS = 8

function nearest(family: string, stretch: number): [family: string, distance: number] {
  let best = family
  let distance = Math.abs(stretch - 100)
  for (const [sibling, width] of SIBLINGS[family] ?? []) {
    if (!HOSTED[sibling]) continue
    const d = Math.abs(stretch - width)
    if (d < distance) [best, distance] = [sibling, d]
  }
  return [best, distance]
}

/**
 * The family that draws `family` at `stretch` percent without a width axis: the hosted
 * sibling nearest to it when that is nearer than the family's own normal width, else
 * the family itself.
 */
export const widthFamily = (family: string, stretch = 100): string => nearest(family, stretch)[0]

/**
 * Whether `widthFamily` has no family near the width `family` draws. A family without a width
 * axis loses none: a narrower sibling (Barlow Condensed) is then nearer to what was asked.
 */
export const widthLost = (family: string, stretch?: number): boolean =>
  nearest(family, hostedWidth(family, stretch))[1] > SHOWS
