// SPDX-License-Identifier: Apache-2.0
import { editor } from '../../store/editorStore.svelte'
import {
  baseStyle,
  clearRunStyles,
  rangeStyle,
  styleRange,
  styleWhole,
  type ResolvedRunStyle,
} from '../../text/runs'
import type { TextElement, TextRunStyle } from '../../types'
import type { TextToggle } from '../canvas/bridge'

/**
 * Text toolbar commands (docs/spec/editors.md, Rich text): with part of the text selected
 * in the in-place editor they style that selection; otherwise every selected text box,
 * clearing the runs' own value of the property.
 */

/** the selected range inside the box being edited, when it is not collapsed */
export function selectedRange(): { id: string; start: number; end: number } | null {
  const s = editor.textSelection
  return s && editor.editingTextId === s.id && s.end > s.start ? s : null
}

/** the style the toolbar shows for a box: the selection's common style, else the base */
export function shownStyle(el: TextElement): TextRunStyle {
  const range = selectedRange()
  return range?.id === el.id ? rangeStyle(el, range.start, range.end) : baseStyle(el)
}

export function styleText(
  ids: string[],
  patch: TextRunStyle | ((style: ResolvedRunStyle) => TextRunStyle),
  opts: { transient?: boolean } = {},
): void {
  const range = selectedRange()
  editor.updateElements(
    range ? [range.id] : ids,
    (el) => {
      if (el.type !== 'text') return
      if (range) styleRange(el, range.start, range.end, patch)
      else styleWhole(el, patch)
    },
    opts,
  )
}

/** switch a style on, or off when the whole selection (or box) already has it */
export function toggleText(ids: string[], el: TextElement, style: TextToggle): void {
  const shown = shownStyle(el)
  if (style === 'bold') styleText(ids, { fontWeight: (shown.fontWeight ?? 0) >= 600 ? 400 : 700 })
  else if (style === 'superscript' || style === 'subscript') {
    const baseline = style === 'superscript' ? 'super' : 'sub'
    styleText(ids, { baseline: shown.baseline === baseline ? 'none' : baseline })
  } else styleText(ids, { [style]: shown[style] !== true })
}

/** remove the runs' own styles: in the selection, else in every selected box */
export function clearFormatting(ids: string[]): void {
  const range = selectedRange()
  editor.updateElements(range ? [range.id] : ids, (el) => {
    if (el.type !== 'text') return
    if (range) styleRange(el, range.start, range.end, () => baseStyle(el))
    else clearRunStyles(el)
  })
}
