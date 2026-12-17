// SPDX-License-Identifier: Apache-2.0
import type { ShapeElement } from '../types'

/** A shape's outline as SVG draws it (docs/spec/editors.md, Shape outline). */

export function strokeDash(
  el: Pick<ShapeElement, 'strokeStyle' | 'strokeDash' | 'strokeWidth'>,
): string | undefined {
  if (el.strokeDash) return el.strokeDash.values.map((v) => v * el.strokeWidth).join(' ')
  return el.strokeStyle === 'dashed'
    ? '8 6'
    : el.strokeStyle === 'dotted'
      ? '2 4'
      : el.strokeStyle === 'dash-dot'
        ? '8 4 2 4'
        : undefined
}

/**
 * A dashed outline that draws on keeps its dashes: it draws by pieces, even as one piece,
 * which a mask reveals the dashes through (motion/build-foundation.md, Dashed strokes). A
 * drawn line kind and a compound line draw their own way.
 */
export const dashedDraw = (
  el: Pick<
    ShapeElement,
    'strokeStyle' | 'strokeDash' | 'strokeWidth' | 'strokeKind' | 'strokeCompound'
  >,
): boolean => !!strokeDash(el) && !el.strokeKind && !compoundBands(el.strokeCompound).length

export const strokeLinecap = (el: ShapeElement): 'butt' | 'round' | 'square' =>
  el.strokeCap === 'round' ? 'round' : el.strokeCap === 'square' ? 'square' : 'butt'

export const strokeLinejoin = (el: ShapeElement): 'round' | 'bevel' | 'miter' =>
  el.strokeJoin ?? 'round'

/**
 * A compound line as mask strokes over the full width, widest first: white keeps, black
 * cuts. Double keeps two thirds in two bands; triple three fifths in three. Thick-thin
 * and thin-thick have bands off the centre line, which a centred stroke cannot draw:
 * they draw as double.
 */
export function compoundBands(
  compound: ShapeElement['strokeCompound'],
): Array<{ width: number; keep: boolean }> {
  if (!compound) return []
  if (compound === 'tri')
    return [
      { width: 1, keep: true },
      { width: 3 / 5, keep: false },
      { width: 1 / 5, keep: true },
    ]
  return [
    { width: 1, keep: true },
    { width: 1 / 3, keep: false },
  ]
}
