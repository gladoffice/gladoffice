// SPDX-License-Identifier: Apache-2.0
import type { TextElement } from '../../types'
import { scaleTextFrom } from '../../text/runs'

/** a selection handle: corners are two letters, edges one */
export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

/** a text box always shows all eight (docs/spec/editors.md, Resizing a text box) */
export const TEXT_HANDLES: HandleId[] = ['nw', 'ne', 'se', 'sw', 'e', 'w', 'n', 's']

/**
 * One step of a resize drag on a text box: `start` is the box as the drag began, `next`
 * its new frame. Corners scale the type, left and right change the width only (a growing
 * box re-measures its height), top and bottom set the height and make it fixed. `free`
 * (Shift on a corner): the corner sets the width and a fixed height, the type keeps its size.
 */
export function resizeTextBox(
  draft: TextElement,
  start: TextElement,
  handle: HandleId,
  next: { x: number; y: number; width: number; height: number },
  free = false,
) {
  draft.x = next.x
  draft.y = next.y
  draft.width = next.width
  if (handle.length === 2 && !free) {
    scaleTextFrom(draft, start, next.width / start.width, 2)
    draft.height = next.height
  } else if (handle.length === 2 || handle === 'n' || handle === 's') {
    draft.height = next.height
    // a shrinking box keeps its autofit and refits to the new height
    draft.autoHeight = false
  }
}

export type Autofit = 'none' | 'shrink' | 'resize'

/** the Autofit option a text box has (`setAutofit` sets it) */
export const autofitOf = (el: TextElement): Autofit =>
  el.autofit === 'shrink' ? 'shrink' : el.autoHeight === false ? 'none' : 'resize'

/** Text box options › Autofit: do not autofit, shrink text on overflow, or resize the box */
export function setAutofit(el: TextElement, value: Autofit) {
  if (value === 'resize') return fitHeightToText(el)
  el.autoHeight = false
  if (value === 'shrink') el.autofit = 'shrink'
  else {
    delete el.autofit
    delete el.fontScale
    delete el.lnSpcReduction
  }
}

/** Text box options › Resize shape to fit text: the height follows the text again */
export function fitHeightToText(el: TextElement) {
  el.autoHeight = true
  delete el.autofit
  delete el.fontScale
  delete el.lnSpcReduction
}
