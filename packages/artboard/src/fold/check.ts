// SPDX-License-Identifier: Apache-2.0
// Whether a page's `fold` is one (docs/spec/leaflets.md, Model), for the file reader and the op.
import { FOLD_TYPES, type FoldType } from '../types-fold'

/** how many panels a type may have; the first is also its own number, but for an accordion's 4 */
export const PANEL_COUNTS: Record<FoldType, readonly [number, number]> = {
  half: [2, 2],
  roll: [3, 3],
  z: [3, 3],
  gate: [3, 3],
  accordion: [3, 12],
  cross: [2, 8],
}
export const defaultPanels = (type: FoldType): number =>
  type === 'accordion' ? 4 : PANEL_COUNTS[type][0]

/** why `fold` is not one, or null */
export function foldProblem(fold: unknown): string | null {
  const f = fold as Record<string, unknown> | null
  if (!f || typeof f !== 'object' || Array.isArray(f)) return 'is not an object'
  if (!(FOLD_TYPES as readonly unknown[]).includes(f.type))
    return `has no type of ${FOLD_TYPES.join(', ')}`
  if (f.direction !== undefined && f.direction !== 'horizontal')
    return 'has a direction other than horizontal'
  if (f.side !== undefined && f.side !== 'inside') return 'has a side other than inside'
  if (f.panels === undefined) return null
  const [min, max] = PANEL_COUNTS[f.type as FoldType]
  const ok =
    Array.isArray(f.panels) &&
    f.panels.length >= min &&
    f.panels.length <= max &&
    f.panels.every((w) => typeof w === 'number' && Number.isFinite(w) && w > 0)
  return ok ? null : `takes ${min === max ? min : `${min} to ${max}`} panel widths above 0`
}
