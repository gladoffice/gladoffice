// SPDX-License-Identifier: Apache-2.0
// A stroke fading out over the last part of its length (docs/spec/editors/design-formatting.md,
// Stroke fade): which shapes fade (fade-cuts.ts: the slices that hide it). Pure.
import type { ShapeElement } from '../types'
import { shapeGeometry } from '../data/shapes'
import { compoundBands } from './outline'
import { splitSubpaths } from './pathCommands'

/**
 * The share of `el`'s stroke that fades out at its end (0–1), 0 when none: a plain stroke
 * of one piece with a width; a value that is not a number in 0–1 counts as none.
 */
export function strokeFadeOf(
  el: Pick<
    ShapeElement,
    'strokeFade' | 'strokeWidth' | 'strokeKind' | 'strokeCompound' | 'shapeId' | 'path'
  > &
    Partial<Pick<ShapeElement, 'width' | 'height' | 'adjust' | 'fillRule'>>,
): number {
  const share = Number(el.strokeFade)
  if (!(share > 0) || !(el.strokeWidth > 0) || el.strokeKind) return 0
  if (compoundBands(el.strokeCompound).length) return 0
  const geometry = shapeGeometry({ width: 100, height: 100, ...el })
  if (splitSubpaths(geometry.line ?? geometry.d).length !== 1) return 0
  return Math.min(1, share)
}

