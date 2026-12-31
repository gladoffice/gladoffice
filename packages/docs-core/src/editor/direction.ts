// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import {
  runSides,
  styleAlignOf,
  type StyleInfo,
  type TableCondFormat,
} from '@gladoffice/docx-engine'
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import { Extension } from '@tiptap/core'
import { Fragment, type Mark, type Node as PmNode, type ResolvedPos } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Transform } from '@tiptap/pm/transform'
import { createCarriedRanges, type Range } from './carried-ranges'
import { TRACK_IGNORE } from './revision-fields'
import { defaultParagraphStyle } from './text-style-resolve'

/** paragraph-like blocks that carry the bidi attribute */
const DIR_BLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])

/** effective direction: explicit w:bidi or the render-only inferred flag */
export function effectiveBidi(attrs: Record<string, unknown>): boolean {
  return attrs.bidi === true || attrs.bidiInferred === true
}

/** UI languages whose users get the paragraph direction buttons by default */
export function isRtlUiLang(lang: Lang): boolean {
  return lang === 'ar' || lang === 'he'
}

/** whether any paragraph-like block touched by the selection is RTL */
export function selectionHasBidi(editor: Editor): boolean {
  const { from, to } = editor.state.selection
  let found = false
  editor.state.doc.nodesBetween(from, to, (node) => {
    if (DIR_BLOCKS.has(node.type.name) && effectiveBidi(node.attrs)) found = true
    return !found
  })
  return found
}

/** bidi attr of the paragraph-like node at the cursor (false in textbox sub-editors, which have no bidi) */
export function activeBidi(editor: Editor): boolean {
  for (const name of ['docHeading', 'docListItem', 'docParagraph']) {
    if (editor.isActive(name)) return effectiveBidi(editor.getAttributes(name))
  }
  return false
}

type Align = 'left' | 'center' | 'right' | 'justify'
type Styles = Map<string, StyleInfo> | undefined

/** the alignment a paragraph without its own takes from its style */
export function styleAlign(styles: Styles, attrs: Record<string, unknown>): string | undefined {
  return (
    styles?.get(String(attrs.styleId ?? ''))?.display?.align ??
    defaultParagraphStyle(styles)?.display?.align
  )
}

/** the side the table style around `$pos` gives: its part for the cell, else the whole table's */
function tableAlign(styles: Styles, $pos: ResolvedPos | undefined): string | null {
  for (let depth = $pos?.depth ?? 0; depth > 0; depth--) {
    const { styleAlign, tblStyleId } = $pos!.node(depth).attrs
    if (styleAlign) return styleAlign as string
    if (tblStyleId) return styleAlignOf(styles?.get(String(tblStyleId))?.tableDisplay?.paraJc)
  }
  return null
}

/** the alignment the paragraph at `$pos` shows: its own, its style's, that of the style of its
 *  table, else its start side */
export function shownAlign(
  styles: Styles,
  attrs: Record<string, unknown>,
  $pos?: ResolvedPos,
): string {
  const named = (attrs.align as string | null | undefined) ?? styleAlign(styles, attrs)
  if (named) return named
  const side = tableAlign(styles, $pos) ?? 'start'
  if (side !== 'start' && side !== 'end') return side
  return (side === 'end') === effectiveBidi(attrs) ? 'left' : 'right'
}

/**
 * The align attr the "align left/right" ribbon buttons, menu items and ⌘L/⌘R
 * should write. align stores the visual value and null means "start", so in an
 * RTL paragraph null already renders right: aligning to the paragraph's start
 * side clears the attr, aligning to the end side sets it explicitly. Where a style
 * names an alignment (`styled`), cleared would mean the style's, so the side is written.
 */
export function alignAttrFor(align: Align, bidi: boolean, styled?: string): string | null {
  const start = bidi ? 'right' : 'left'
  // a style's own left or right means the other side in an RTL paragraph
  const cleared = !styled || (styled === align && !bidi)
  return align === start && cleared ? null : align
}

/** `alignAttrFor` for the paragraph at `pos`, with its style and that of its table */
export function alignAttrAt(doc: PmNode, pos: number, align: Align, styles: Styles): string | null {
  const { attrs } = doc.nodeAt(pos)!
  let styled = styleAlign(styles, attrs)
  const $pos = doc.resolve(pos)
  for (let depth = $pos.depth; !styled && depth > 0; depth--) {
    const look = styles?.get(String($pos.node(depth).attrs.tblStyleId ?? ''))?.tableDisplay
    const parts = look && [look, ...(Object.values(look) as TableCondFormat[])]
    // whichever part the cell is in: any other side than this one has to be overruled
    styled = parts?.find((part) => part.paraJc && part.paraJc !== align)?.paraJc
  }
  return alignAttrFor(align, effectiveBidi(attrs), styled)
}

/** `alignAttrAt` in the body or in the editor of a header, a note or a text box */
export function alignAttrIn(editor: Editor, pos: number, align: Align): string | null {
  const body = editor.storage.listNumbering
  // the others show a style's alignment as the paragraph's own: cleared, it would come back
  return body ? alignAttrAt(editor.state.doc, pos, align, body.styles) : align
}

/**
 * Attrs for flipping a paragraph's direction. Explicit left/right alignment
 * swaps: align stores the visual value, so the swap preserves the logical
 * (start/end) alignment, matching Word's behavior when toggling direction.
 */
export function dirFlipAttrs(
  attrs: Record<string, unknown>,
  bidi: boolean,
): Record<string, unknown> {
  let align = attrs.align as string | null
  if (align === 'left') align = 'right'
  else if (align === 'right') align = 'left'
  // an explicit direction choice supersedes the render-only inference
  return { ...attrs, bidi, align, bidiInferred: false }
}

/**
 * Apply alignment to every paragraph-like block in the selection, resolving
 * the stored attr per paragraph against its own direction (a mixed LTR/RTL
 * selection must not inherit the cursor paragraph's resolution). Selected
 * images keep receiving the visual value via imageAlign, as before.
 */
export function setSelectionAlign(editor: Editor, align: Align): boolean {
  return editor
    .chain()
    .focus()
    .command(({ state, tr, dispatch }) => {
      const { from, to } = state.selection
      let changed = false
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (DIR_BLOCKS.has(node.type.name)) {
          const value = alignAttrIn(editor, pos, align)
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: value })
          changed = true
        } else if (node.type.name === 'docProtected') {
          // alignment also applies to selected images (w:jc on the image paragraph)
          tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            imageAlign: alignAttrFor(align, false),
          })
          changed = true
        }
      })
      if (changed && dispatch) dispatch(tr)
      return changed
    })
    .run()
}

/** Set the writing direction of every paragraph-like block in the selection. */
export function setParagraphDirection(editor: Editor, dir: 'ltr' | 'rtl'): boolean {
  const bidi = dir === 'rtl'
  return editor
    .chain()
    .focus()
    .command(({ state, tr, dispatch }) => {
      const { from, to } = state.selection
      let changed = false
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!DIR_BLOCKS.has(node.type.name)) return
        if (node.attrs.bidi === undefined || effectiveBidi(node.attrs) === bidi) return
        turnParagraph(tr, pos, dirFlipAttrs(node.attrs, bidi))
        changed = true
      })
      if (changed && dispatch) dispatch(tr)
      return changed
    })
    .run()
}

const isRtl = (node: PmNode) =>
  node.marks.some((mark) => mark.type.name === 'docTextStyle' && mark.attrs.rtl)

const plainText = (para: PmNode) =>
  para.textBetween(0, para.content.size, '', (leaf) =>
    leaf.type.name === 'hardBreak' ? '\n' : '\ufffc',
  )

/** Marks the paragraph's text between two offsets w:rtl by script, as Word does (run-sides.ts). */
function markSides(tr: Transform, pos: number, from: number, to: number): void {
  const para = tr.doc.nodeAt(pos)!
  const text = plainText(para)
  const [first, last] = [from, to]
  // the spaces and signs beside new text go by the letters around them, so they are read again
  while (from > 0 && !/\p{L}/u.test(text[from - 1]!)) from--
  while (to < text.length && !/\p{L}/u.test(text[to]!)) to++
  const sides = runSides(text, effectiveBidi(para.attrs))
  const type = tr.doc.type.schema.marks.docTextStyle!
  para.forEach((child, offset) => {
    if (!child.isText || child.marks.some((mark) => mark.type.name === 'del')) return
    const style = child.marks.find((mark) => mark.type === type)?.attrs
    const end = offset + child.nodeSize
    // a field's result stays one run: cut in two it would be saved as two fields
    const field = child.marks.some((mark) => /^(instr|ref)Field$/.test(mark.type.name))
    const typedIn = field && first < end && last > offset
    const start = typedIn ? offset : Math.max(from, offset)
    const part = sides.slice(start, typedIn ? end : Math.max(start, Math.min(to, end)))
    if (field && part.length < child.nodeSize) return
    for (const { 0: side, index } of part.matchAll(field ? /.+/g : /l+|r+/g)) {
      const at = pos + 1 + start + index
      const rtl = side.includes('r')
      // a Latin word in a file's own right-to-left run keeps that run's format
      if (rtl === !!style?.rtl || (!rtl && style?.rawRPr)) continue
      const attrs = { ...style, rtl: rtl || null, cs: rtl || null }
      if (Object.values(attrs).some((value) => value !== null))
        tr.addMark(at, at + side.length, type.create(attrs))
      else tr.removeMark(at, at + side.length, type)
    }
  })
}

/** Turns a paragraph; the signs between its marked runs then stand on the other side. */
export function turnParagraph(tr: Transaction, pos: number, attrs: Record<string, unknown>): void {
  tr.setNodeMarkup(pos, undefined, attrs)
  const { content } = tr.doc.nodeAt(pos)!
  if (content.content.some(isRtl)) markSides(tr, pos, 0, content.size)
}

/** The document of a Markdown or text file, whose runs are not marked, as a Word file holds it. */
export function withSides(node: PmNode): PmNode {
  if (!node.isTextblock) return node.copy(Fragment.from(node.children.map(withSides)))
  // each paragraph by itself: every step in the whole document would keep a version of it
  const tr = new Transform(node.type.schema.topNodeType.create(null, node))
  if (node.attrs.bidiInferred)
    tr.setNodeMarkup(0, undefined, { ...node.attrs, bidi: true, bidiInferred: false })
  markSides(tr, 0, 0, node.content.size)
  return tr.doc.firstChild!
}

/** text a person or a tool put in: not a load, an Undo or what a plugin adds to an edit */
const putsIn = (tr: Transaction): boolean =>
  (tr.getMeta('appendedTransaction') ?? tr) === tr &&
  tr.getMeta('addToHistory') !== false &&
  tr.getMeta('preventUpdate') === undefined &&
  !tr.getMeta('history$')

/** where new text stands; `over`: letters stood there before */
interface Added extends Range {
  over: boolean
}

/**
 * The direction of new text, typed, pasted or written by a tool (docs-direction-controls-ui.md).
 * A paragraph follows its first letter (Word's "detect language"); one that had letters before
 * is never turned, so existing content and explicit choices survive edits. The runs are marked
 * by script, only where the text is new.
 */
export const AutoDirectionExtension = Extension.create({
  name: 'autoDirection',

  addProseMirrorPlugins() {
    const editor = this.editor
    // kept while an input method composes: new markup would break the text it holds
    const added = createCarriedRanges<Added>()
    return [
      new Plugin({
        key: new PluginKey('autoDirection'),
        props: {
          handleDOMEvents: {
            // ProseMirror often dispatches nothing when a composition ends
            compositionend: (view) => {
              setTimeout(() => {
                if (added.some() && !view.isDestroyed) view.dispatch(view.state.tr)
              }, 0)
              return false
            },
          },
        },
        appendTransaction(transactions, oldState, newState) {
          for (const tr of transactions)
            tr.steps.forEach((step, i) => {
              const old = tr.docs[i]!
              const map = step.getMap()
              const fresh: Added[] = []
              if (putsIn(tr)) {
                map.forEach((oldFrom, oldTo, from, to) => {
                  const over =
                    !!firstStrongDir(old.textBetween(oldFrom, oldTo)) &&
                    !added.holds(oldFrom, oldTo)
                  fresh.push({ from, to, over })
                })
                // Clear Formatting or a style takes the whole text style off, w:rtl with it
                const { mark, from, to } = step as { mark?: Mark; from?: number; to?: number }
                if (mark?.type.name === 'docTextStyle')
                  old.nodesBetween(from!, to!, (node, pos) => {
                    if (isRtl(node))
                      fresh.push({
                        from: Math.max(pos, from!),
                        to: Math.min(pos + node.nodeSize, to!),
                        over: true,
                      })
                  })
              }
              added.carry(map)
              fresh.forEach(added.add)
            })
          if (editor.view?.composing || transactions.some((tr) => tr.getMeta('composition')))
            return null
          const ranges = added.take().filter(({ from, to }) => from < to)

          const blocks = new Map<number, { node: PmNode; whole: boolean; parts: Added[] }>()
          for (const { from, to, over } of ranges)
            newState.doc.nodesBetween(from, to, (node, pos) => {
              if (!node.isTextblock) return true
              const block = blocks.get(pos) ?? { node, whole: false, parts: [] }
              const part = {
                from: Math.max(from - pos - 1, 0),
                to: Math.min(to - pos - 1, node.content.size),
                over,
              }
              if (part.from >= part.to) return false
              block.whole ||= from <= pos && to >= pos + node.nodeSize
              block.parts.push(part)
              blocks.set(pos, block)
              return false
            })

          const { tr } = newState
          let before: Set<unknown> | undefined
          for (const [pos, { node, whole, parts }] of blocks) {
            if (whole) {
              // a block that only moved, or changed its kind, holds no new text
              if (!before) {
                const old = (before = new Set<unknown>())
                oldState.doc.descendants((had) => void old.add(had.content))
              }
              if (before.has(node.content)) continue
            }
            const { attrs } = node
            const text = plainText(node)
            const dir = firstStrongDir(text)
            const bidi = dir === 'rtl'
            const others = () =>
              Array.from({ length: text.length }, (_, i) =>
                parts.some((part) => part.from <= i && i < part.to) ? '' : text[i],
              ).join('')
            if (
              dir &&
              attrs.bidi !== undefined &&
              (whole
                ? bidi && !attrs.bidi
                : bidi !== effectiveBidi(attrs) && !parts.some((part) => part.over)) &&
              !firstStrongDir(others())
            )
              tr.setNodeMarkup(
                pos,
                undefined,
                // a new block's alignment is the one to show already; at the caret it turns as
                // with the ribbon's button, so that the two round-trip
                whole ? { ...attrs, bidi, bidiInferred: false } : dirFlipAttrs(attrs, bidi),
              )
            // Markdown and text files hold no runs to mark
            if (newState.doc.attrs.markdownId) continue
            for (const { from, to } of parts) markSides(tr, pos, from, to)
          }
          if (!tr.docChanged) return null
          // part of the edit for Undo and Track Changes; what the caret carries stays
          if (newState.storedMarks) tr.setStoredMarks(newState.storedMarks)
          return tr.setMeta(TRACK_IGNORE, true)
        },
      }),
    ]
  },
})
