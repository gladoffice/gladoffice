// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Mark, ResolvedPos } from '@tiptap/pm/model'
import type { DocDefaults, StyleInfo } from '@gladoffice/docx-engine'
import { wordUnitAt } from './word-range'

export interface PainterSource {
  styles?: ReadonlyMap<string, StyleInfo>
  docDefaults?: DocDefaults
}

export interface PainterFormat {
  marks: Array<{ type: string; attrs: Record<string, unknown> }>
  /** source paragraph's node type + formatting attrs (null when the caret is not in a paintable block) */
  block: { type: string; attrs: Record<string, unknown> } | null
}

/** Character-formatting marks the painter transfers; semantic marks (links,
 *  comments, revisions, fields) are neither picked up nor stripped from the target. */
const PAINTER_MARK_TYPES = ['bold', 'italic', 'underline', 'strike', 'docTextStyle']

/** Paragraph-formatting attrs the painter transfers. Identity/anchor attrs
 *  (docxIndex, bookmarks, comment ranges, revisions, sdtShell…) stay with the target. */
const PAINTER_PARA_KEYS = [
  'styleId',
  'align',
  'lineSpacing',
  'lineRule',
  'lineRawTwips',
  'snapToGrid',
  'indentLeft',
  'indentRight',
  'indentFirstLine',
  'spaceBefore',
  'spaceAfter',
  'pageBreakBefore',
  'bidi',
  'autoSpace',
  'shadingFill',
  'emptyRunSize',
  'borders',
  'borderLines',
  'tabStops',
]

/** Per-block-type attrs that define the block's identity as formatting (heading level, list numbering) */
const PAINTER_BLOCK_EXTRA: Record<string, string[]> = {
  docParagraph: [],
  docHeading: ['level'],
  docListItem: ['kind', 'numId', 'ilvl'],
}

/** the word under a painter click: Word brushes the word and its trailing spaces */
export function painterWordRangeAt($pos: ResolvedPos): { from: number; to: number } | null {
  const para = $pos.parent
  if (!para.isTextblock) return null
  const text = para.textBetween(0, para.content.size, '\0', '\0')
  const base = $pos.start()
  const span = wordUnitAt(text, $pos.parentOffset)
  // no word under the pointer: nothing to mark, the paragraph format still applies
  if (!span) return { from: base + $pos.parentOffset, to: base + $pos.parentOffset }
  return { from: base + span.start, to: base + span.end }
}

export function applyPainterFormat(
  editor: Editor,
  fmt: PainterFormat,
  from: number,
  to: number,
  caretAfter: number | null,
): void {
  if (editor.isDestroyed || !editor.isEditable) return
  // Word: every brush stroke is its own undo step, even quick strokes on
  // neighbouring paragraphs that history would otherwise merge into one
  let c = editor
    .chain()
    .focus()
    .command(({ tr }) => {
      closeHistory(tr)
      return true
    })
    .setTextSelection({ from, to })
  if (to > from) {
    // strip only formatting marks, then re-add the picked-up ones: semantic
    // marks on the target (links, comments, revisions) survive the brush
    for (const t of PAINTER_MARK_TYPES) c = c.unsetMark(t)
    for (const m of fmt.marks) c = c.setMark(m.type, m.attrs)
  }
  c = c.command(({ tr }) => {
    const block = fmt.block
    if (!block) return true
    const type = editor.schema.nodes[block.type]
    if (!type) return true
    const sel = tr.selection
    const jobs: Array<{ pos: number; attrs: Record<string, unknown> }> = []
    tr.doc.nodesBetween(sel.from, sel.to, (node, pos) => {
      if (!(node.type.name in PAINTER_BLOCK_EXTRA)) return true
      // keep the target's identity attrs, overwrite every formatting attr
      // (explicit nulls in block.attrs reset what the source didn't set)
      jobs.push({ pos, attrs: { ...node.attrs, ...block.attrs } })
      return false
    })
    for (const job of jobs) tr.setNodeMarkup(job.pos, type, job.attrs)
    return true
  })
  if (caretAfter != null) c = c.setTextSelection(caretAfter)
  c.run()
}

/** format painter pickup: the formatting at the caret / of the selection's first run */
export function pickUpPainterFormat(
  editor: Editor,
  { styles, docDefaults }: PainterSource = {},
): PainterFormat | null {
  if (editor.isDestroyed || !editor.isEditable) return null
  const { state } = editor
  const { $from, $head, from, to, empty } = state.selection
  // Word picks up the FIRST character's formatting of a range selection (a
  // triple-clicked paragraph whose last run is plain must still pick up the
  // leading run's look); a collapsed caret reads the marks at the caret.
  const picked: Mark[] = []
  if (empty) {
    picked.push(...$head.marks())
  } else {
    let found = false
    state.doc.nodesBetween(from, to, (node) => {
      if (found) return false
      if (node.isText) {
        found = true
        picked.push(...node.marks)
        return false
      }
      return true
    })
  }
  // Paragraph formatting is picked up per Word's ¶-mark rule: a caret pickup
  // or a cross-paragraph selection carries the block identity (heading
  // level / list numbering / styleId) — which then applies to whole target
  // paragraphs. A PARTIAL in-paragraph drag copies character formatting
  // only — but a selection covering the paragraph's ENTIRE content counts
  // as including the ¶ mark, exactly like Word's triple-click ("select whole
  // paragraph → painter" dropped line spacing/indents while a caret pickup
  // carried them — backwards to any user).
  const { $to } = state.selection
  const coversWholeParagraph =
    !empty &&
    $from.parent.isTextblock && // AllSelection's parent is the doc
    $from.sameParent($to) &&
    $from.parentOffset === 0 &&
    $to.parentOffset === $to.parent.content.size
  const includesParaMark = empty || !$from.sameParent($to) || coversWholeParagraph
  const marks = picked
    .filter((m) => PAINTER_MARK_TYPES.includes(m.type.name) && m.type.name !== 'docTextStyle')
    .map((m) => ({ type: m.type.name, attrs: { ...m.attrs } as Record<string, unknown> }))
  const tsMark = picked.find((m) => m.type.name === 'docTextStyle')
  const ts: Record<string, unknown> = { ...(tsMark?.attrs ?? {}) }
  // raw rPr pass-through belongs to the source run; stamping it on foreign
  // runs would smuggle unmodeled properties across the document
  delete ts.rawRPr
  // the side of a run is its text's, no format
  delete ts.rtl
  delete ts.cs
  if (!includesParaMark) {
    // Char-only brush: resolve the EFFECTIVE character formatting (direct
    // marks → character style → paragraph style → docDefaults) and record it
    // as direct formatting, so the brush reproduces what the source LOOKS
    // like even when that look comes from a style. Without this, picking up
    // plain body text (no marks at all) and brushing heading-styled text
    // changes nothing. When the block travels (¶ pickup) it carries the
    // style itself, so no resolved values are stamped there.
    const styleDisplayOf = (id: unknown) =>
      typeof id === 'string' && id ? styles?.get(id)?.display : undefined
    const charStyle = styleDisplayOf(tsMark?.attrs.styleId)
    const paraStyle = styleDisplayOf($from.parent.attrs.styleId)
    for (const t of ['bold', 'italic', 'underline', 'strike'] as const) {
      const styleFlag =
        charStyle?.[t] ??
        paraStyle?.[t] ??
        (t === 'bold' ? docDefaults?.bold : t === 'italic' ? docDefaults?.italic : undefined)
      if (styleFlag && !picked.some((m) => m.type.name === t)) marks.push({ type: t, attrs: {} })
    }
    ts.sizeHalfPoints ??=
      charStyle?.sizeHalfPoints ?? paraStyle?.sizeHalfPoints ?? docDefaults?.sizeHalfPoints ?? null
    ts.color ??= charStyle?.color ?? paraStyle?.color ?? docDefaults?.color ?? null
    ts.fontAscii ??= charStyle?.fontAscii ?? paraStyle?.fontAscii ?? docDefaults?.asciiFont ?? null
    if (ts.font == null) {
      // an empty-EA-theme-slot backfill face is not a document font choice — don't stamp it
      if (charStyle?.font && !charStyle.eaSlotEmpty) ts.font = charStyle.font
      else if (paraStyle?.font && !paraStyle.eaSlotEmpty) ts.font = paraStyle.font
      else if (docDefaults?.eastAsiaFont && !docDefaults.eaSlotEmpty)
        ts.font = docDefaults.eastAsiaFont
    }
    ts.csFont ??= charStyle?.csFont ?? paraStyle?.csFont ?? null
    ts.charSpacingTwips ??= charStyle?.charSpacingTwips ?? paraStyle?.charSpacingTwips ?? null
  }
  if (Object.values(ts).some((v) => v != null)) marks.push({ type: 'docTextStyle', attrs: ts })
  const para = $from.parent
  let block: PainterFormat['block'] = null
  const extra = PAINTER_BLOCK_EXTRA[para.type.name]
  if (includesParaMark && extra) {
    const attrs: Record<string, unknown> = {}
    for (const k of [...PAINTER_PARA_KEYS, ...extra]) attrs[k] = para.attrs[k]
    block = { type: para.type.name, attrs }
  }
  return { marks, block }
}
