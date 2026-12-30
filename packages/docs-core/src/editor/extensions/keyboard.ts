// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension, type Editor } from '@tiptap/core'
import { IS_MAC } from '@gladoffice/i18n'
import type { Node as PmNode } from '@tiptap/pm/model'
import { AllSelection, TextSelection } from '@tiptap/pm/state'
import {
  FORMAT_MARKS,
  firstParaFormatIn,
  firstTextMarksIn,
  paraFormatIsDefault,
  serializeMarks,
} from '../caret-marks'
import { keptRun } from '../convert/run-kept'
import { insertColumnBreak, insertPageBreak } from '../page-break'
import { moveBlocks } from '../move-block'

/**
 * TipTap core's clearDocument plugin runs clearNodes() after a select-all
 * deletion, replacing the surviving paragraph with an attribute-less default
 * one — a generic-editor convenience (reset a heading to a paragraph) that is
 * the opposite of Word: Word keeps the paragraph formatting on the surviving
 * paragraph mark, so a select-all + Delete (or Enter) must not reset the
 * paragraph style, the paragraph-mark font, alignment or indents to the
 * theme (r176 follow-up). The plugin is keyed, so it can be removed exactly.
 */
export const WordSelectAllDelete = Extension.create({
  name: 'wordSelectAllDelete',
  onBeforeCreate() {
    // on 'mount', not onCreate: tiptap defers the create event to a timeout,
    // which would leave the first user edit with the plugin still active
    this.editor.on('mount', () => this.editor.unregisterPlugin('clearDocument'))
  },
})

/**
 * Enter must replace ANY non-empty selection with a paragraph break (Word).
 * Two selection shapes broke the default chain:
 * - Ctrl+A's AllSelection: every command in the split chain declines
 *   (splitBlock needs a textblock-depth selection; AllSelection's ends sit at
 *   doc depth 0) — the press was a silent no-op.
 * - A cross-block TextSelection with BOTH ends at block starts (what
 *   Shift+Right from a paragraph end followed by Shift+Down produces):
 *   TipTap's one-shot splitBlock THROWS "Inserted content deeper than
 *   insertion position" mid-dispatch, so the press did nothing while plain
 *   typing over the same selection worked.
 * Replacing the one-shot with separate delete + split dispatches sidesteps
 * both: the delete settles the document (and block merge) first, the split
 * then runs on an ordinary caret.
 */
/**
 * Enter at the end of a heading starts a body paragraph (Word: a heading's
 * next style is Normal). splitBlock already switches the node type but keeps
 * the paragraph attributes, so the heading's w:pStyle would ride along and the
 * new line would still look and count as a heading.
 */
export const HeadingEnterNextStyle = Extension.create({
  name: 'headingEnterNextStyle',
  priority: 1001,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { $from, empty } = this.editor.state.selection
        const parent = $from.parent
        if (
          !empty ||
          parent.type.name !== 'docHeading' ||
          parent.content.size === 0 ||
          $from.parentOffset !== parent.content.size ||
          parent.attrs.styleId == null
        )
          return false
        return this.editor
          .chain()
          .splitBlock()
          .command(({ state, tr, dispatch }) => {
            const $caret = state.selection.$from
            const block = $caret.parent
            if (block.type.name !== 'docParagraph' || block.attrs.styleId == null) return true
            if (dispatch) {
              // keepOnSplit already keeps the page break on the heading; stated here so
              // this end-of-paragraph split never clones it onto the body line
              tr.setNodeMarkup($caret.before($caret.depth), undefined, {
                ...block.attrs,
                styleId: null,
                pageBreakBefore: false,
              })
            }
            return true
          })
          .run()
      },
    }
  },
})

export const EnterReplacesSelection = Extension.create({
  name: 'enterReplacesSelection',
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const sel = this.editor.state.selection
        // Word keeps the formatting of the START of the replaced selection
        // for what is typed next; the split-off caret often sits in an
        // EMPTIED paragraph with no neighbor to inherit from, so the first
        // deleted character's marks must ride along explicitly (keyboard
        // whole-line selections otherwise type in the theme font)
        // paragraph formatting of the START of the replaced range: when the
        // selection consumes whole paragraphs the delete leaves a DEFAULT
        // filler block, so style-derived fonts, alignment and the
        // paragraph-mark font all reset to the theme (r176 follow-up) —
        // captured before the delete, applied to both emptied halves below
        const paraFormat = firstParaFormatIn(sel.$from.doc, sel.from, sel.to)
        const carryMarks = () => {
          // first TEXT node in the replaced range (an AllSelection's $from
          // sits at doc depth 0, where nodeAt returns the block, not a run)
          const marks = firstTextMarksIn(sel.$from.doc, sel.from, sel.to)
          // formatting only: comment/link/ins/del must not reattach to new
          // typing (they are inclusive:false for the same reason)
          const found = (marks ?? sel.$from.marks()).filter((mark) =>
            FORMAT_MARKS.has(mark.type.name),
          )
          const tr = this.editor.state.tr.setMeta('addToHistory', false)
          let changed = false
          // Word keeps the pending format on BOTH empty paragraphs the
          // replace leaves behind. The caret-marks memory stamps only the
          // block the caret sits in (the second), so arrowing up to the
          // FIRST emptied line reverted typing to the theme font and the
          // font box to "(Body)" (r133 residual). The stamp step must
          // precede setStoredMarks: a doc-changing step resets the
          // transaction's stored marks.
          const $head = this.editor.state.selection.$from
          const boundary = $head.before($head.depth)
          const caretBlock = $head.parent
          const prev = this.editor.state.doc.resolve(boundary).nodeBefore
          const restoreOn = (pos: number, node: PmNode, extras: Record<string, unknown>) => {
            const restore =
              paraFormat && node.content.size === 0 && paraFormatIsDefault(node) ? paraFormat : null
            if (!restore && Object.keys(extras).length === 0) return
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...restore, ...extras })
            changed = true
          }
          if (prev && prev.isTextblock && prev.content.size === 0 && 'caretMarks' in prev.attrs) {
            restoreOn(
              boundary - prev.nodeSize,
              prev,
              found.length > 0 ? { caretMarks: serializeMarks(found) } : {},
            )
          }
          if (caretBlock.isTextblock && 'caretMarks' in caretBlock.attrs) {
            restoreOn(boundary, caretBlock, {})
          }
          if (found.length > 0) {
            tr.setStoredMarks([...found])
            changed = true
          }
          if (changed) this.editor.view.dispatch(tr)
        }
        if (sel instanceof AllSelection) {
          // an AllSelection maps to itself through the delete (it always
          // spans the whole doc), so hand the split a real caret explicitly
          this.editor.commands.deleteSelection()
          this.editor.chain().setTextSelection(1).splitBlock().run()
          carryMarks()
          return true
        }
        if (sel.empty || !(sel instanceof TextSelection)) return false
        if (sel.$from.sameParent(sel.$to)) return false // default chain is fine
        this.editor.commands.deleteSelection()
        this.editor.commands.splitBlock()
        carryMarks()
        return true
      },
    }
  },
})

/**
 * Word's insert-and-move chords that must only fire with editor focus. Kept
 * out of the application menu on purpose: a menu accelerator would
 * swallow Cmd+Enter from the renderer inputs that submit with it (comments
 * panel, prompt modal).
 */
export const WordEditorShortcuts = Extension.create({
  name: 'wordEditorShortcuts',
  addKeyboardShortcuts() {
    return {
      // Enter inside a break paragraph: exactly ONE half keeps the break.
      // Word's page break is a character right before the paragraph content,
      // so the break stays with the half that starts with the original
      // content — at offset 0 that is the second half (the new empty line
      // above must not steal it), everywhere else the first (splitting must
      // not clone the break onto the new paragraph and turn Enter into
      // another page jump). TipTap's keepOnSplit only
      // filters end-of-paragraph splits, so mid-splits are fixed up here.
      Enter: () => {
        const { $from, empty } = this.editor.state.selection
        if (!empty) return false
        const parent = $from.parent
        // the end mark of a field over several paragraphs stays with the field's last word
        const mark = $from.nodeAfter
        if (keptRun(mark?.attrs).linkEnd && $from.pos + 1 === $from.end())
          this.editor.commands.setTextSelection($from.end())
        if (!parent.isTextblock || parent.attrs.pageBreakBefore !== true) return false
        // empty block / list item: lift-out and list splits have their own semantics
        if (parent.content.size === 0 || parent.type.name === 'docListItem') return false
        const atStart = $from.parentOffset === 0
        return this.editor
          .chain()
          .splitBlock()
          .command(({ state, tr, dispatch }) => {
            const caret = state.selection.$from
            const secondPos = caret.before(caret.depth)
            const firstHalf = state.doc.resolve(secondPos).nodeBefore
            if (!firstHalf || !('pageBreakBefore' in firstHalf.attrs)) return false
            if (dispatch) {
              if (atStart) {
                tr.setNodeMarkup(secondPos - firstHalf.nodeSize, undefined, {
                  ...firstHalf.attrs,
                  pageBreakBefore: false,
                })
                tr.setNodeMarkup(secondPos, undefined, {
                  ...caret.parent.attrs,
                  pageBreakBefore: true,
                })
              } else if (caret.parent.attrs.pageBreakBefore === true) {
                tr.setNodeMarkup(secondPos, undefined, {
                  ...caret.parent.attrs,
                  pageBreakBefore: false,
                })
              }
              dispatch(tr.scrollIntoView())
            }
            return true
          })
          .run()
      },
      'Mod-Enter': () => insertPageBreak(this.editor),
      'Mod-Shift-Enter': () => insertColumnBreak(this.editor),
      // U+00A0 and U+2011: the characters Word inserts for these two chords
      'Mod-Shift-Space': () => this.editor.commands.insertContent('\u00a0'),
      'Mod-Shift--': () => this.editor.commands.insertContent('\u2011'),
      'Alt-Shift-ArrowUp': () => moveBlocks(this.editor, -1),
      'Alt-Shift-ArrowDown': () => moveBlocks(this.editor, 1),
    }
  },
})

const caretAtEdge = ({ state, view }: Editor, side: 'left' | 'right') =>
  state.selection instanceof TextSelection &&
  state.selection.empty &&
  view.endOfTextblock(side, state)

/**
 * ⌃H is Word for Mac's Replace, and the Docs list shows it (the window's key handler opens
 * Find and Replace): on a Mac the editor must not also take it as the system's Backspace,
 * which TipTap's core keymap binds to Control-H there (quality.md, Shortcut display).
 *
 * ⌘← and ⌘→ go to the ends of the line. With the caret already there ProseMirror takes them for
 * a plain arrow and selects a picture beyond, which the next letter typed then replaces.
 */
export const MacKeys = Extension.create<{ mac: boolean }>({
  name: 'macKeys',
  // before TipTap's core keymap
  priority: 1001,
  addOptions: () => ({ mac: IS_MAC }),
  addKeyboardShortcuts() {
    const { mac } = this.options
    return {
      'Ctrl-h': () => mac,
      'Meta-ArrowLeft': () => mac && caretAtEdge(this.editor, 'left'),
      'Meta-ArrowRight': () => mac && caretAtEdge(this.editor, 'right'),
    }
  },
})
