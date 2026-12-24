// SPDX-License-Identifier: Apache-2.0
import { editor } from '../../store/editorStore.svelte'
import {
  alignBox,
  baseStyle,
  clearRunStyles,
  formatParagraphs,
  paragraphsIn,
  textParagraphs,
  rangeStyle,
  styleRange,
  styleWhole,
  type ResolvedRunStyle,
} from '../../text/runs'
import type { ParagraphProps, TextAlign, TextElement, TextRunStyle } from '../../types'
import type { TextToggle } from '../canvas/bridge'
import { resolveKind } from '../../export/html/kind'
import { stepFontPx } from '../../utils/fontSteps'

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

/** Grow or shrink font: PowerPoint's sizes in a deck, 2 px in a design (utils/fontSteps). */
export function stepFont(ids: string[], dir: 1 | -1, fine = false): void {
  const deck = resolveKind(editor.doc) === 'deck'
  styleText(ids, (s) => ({ fontSize: stepFontPx(s.fontSize, dir, deck, fine) }))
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

/** the box being edited and its selection or caret: paragraph commands work there */
function paragraphRange(): { id: string; start: number; end: number } | null {
  const s = editor.textSelection
  return s && editor.editingTextId === s.id ? s : null
}

/** the paragraph the toolbar shows: the first one the selection touches, else the first */
export function shownParagraph(el: TextElement): ParagraphProps & { align: TextAlign } {
  const range = paragraphRange()
  const at = range?.id === el.id ? (paragraphsIn(el, range.start, range.end)[0] ?? 0) : 0
  const { runs: _runs, ...props } = textParagraphs(el)[at] ?? { runs: [] }
  return { ...props, align: range?.id === el.id ? (props.align ?? el.align) : el.align }
}

/** change the paragraphs at the selection in the editor, else every paragraph of the boxes */
export function formatText(
  ids: string[],
  fn: (p: ParagraphProps) => ParagraphProps,
  opts: { transient?: boolean } = {},
): void {
  const range = paragraphRange()
  editor.updateElements(
    range ? [range.id] : ids,
    (el) => {
      if (el.type === 'text') formatParagraphs(el, range, fn)
    },
    opts,
  )
}

/** Left-to-right and Right-to-left of the Text direction menu */
export function directText(ids: string[], rtl: boolean): void {
  for (const id of ids) editor.directedByHand.add(id)
  formatText(ids, ({ rtl: _was, ...p }) => (rtl ? { ...p, rtl } : p))
}

/** align: in the editor the paragraphs at the selection, else the whole boxes */
export function alignText(ids: string[], align: TextAlign): void {
  if (paragraphRange()) formatText(ids, (p) => ({ ...p, align }))
  else
    editor.updateElements(ids, (el) => {
      if (el.type === 'text') alignBox(el, align)
    })
}

/** Increase or Decrease List Level (0–8) */
export function indentText(ids: string[], by: 1 | -1): void {
  formatText(ids, (p) => ({ ...p, level: Math.min(8, Math.max(0, (p.level ?? 0) + by)) }))
}
