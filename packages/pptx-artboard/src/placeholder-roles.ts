// SPDX-License-Identifier: Apache-2.0
import type { PlaceholderRole } from '@gladoffice/artboard/model'

const TITLES = new Set(['title', 'ctrTitle'])

const BODIES = new Set(['body', 'obj', ''])

/**
 * The roles of a layout's text placeholders, in reading order: title, subtitle, then the
 * bodies (Comparison's two short ones on top are headings).
 */
export function placeholderRoles(
  types: { type: string; x: number; y: number; cy: number }[],
  slideH: number,
) {
  const out = new Map<number, PlaceholderRole>()
  types.forEach((p, i) => {
    if (TITLES.has(p.type)) out.set(i, 'title')
    else if (p.type === 'subTitle') out.set(i, 'subtitle')
  })
  const bodies = types
    .map((p, i) => ({ ...p, i }))
    .filter((p) => BODIES.has(p.type))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  const short = bodies.length >= 4 ? bodies.filter((p) => p.cy < slideH * 0.15).slice(0, 2) : []
  short.sort((a, b) => a.x - b.x).forEach((p, k) => out.set(p.i, k ? 'heading2' : 'heading'))
  bodies
    .filter((p) => !short.includes(p))
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .slice(0, 2)
    .forEach((p, k) => out.set(p.i, k ? 'body2' : 'body'))
  return out
}
