// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { ChainedCommands, Editor } from '@tiptap/core'
import { besideSelection, insertInline } from './place'

/**
 * Word's Ctrl+Enter / Insert→Page Break: the paragraph content AFTER the
 * caret starts the next page — no extra empty line. Inserting a fresh empty
 * break-paragraph left a blank line coupled to the break (deleting the line
 * killed the break). Mid-paragraph we split and the
 * second half takes the pageBreakBefore attribute; an empty second half
 * (caret at paragraph end) matches Word, whose break then lives on an empty
 * line at the next page top; at a paragraph start the block itself takes the
 * attribute. The DOCUMENT start is special: pagination deliberately ignores
 * breaks that land on a blank page except for a leading w:br on the first
 * content (Word's blank-first-page case), and the attribute alone would be a
 * no-op there — only that spot inserts a break character instead. Every path
 * dispatches once, so a single undo reverts the whole break.
 */
export function insertPageBreak(editor: Editor): boolean {
  const { $to } = editor.state.selection
  const start = (): ChainedCommands => editor.chain().focus().command(besideSelection)
  const markCaretBlock = (chain: ChainedCommands): ChainedCommands =>
    chain.command(({ state, tr, dispatch }) => {
      const caret = state.selection.$from
      if (!caret.parent.isTextblock) return false
      if (!('pageBreakBefore' in caret.parent.attrs)) return false
      if (dispatch) {
        tr.setNodeMarkup(caret.before(caret.depth), undefined, {
          ...caret.parent.attrs,
          pageBreakBefore: true,
        })
        dispatch(tr.scrollIntoView())
      }
      return true
    })

  if ($to.parent.isTextblock && 'pageBreakBefore' in $to.parent.attrs) {
    if ($to.parentOffset === 0) {
      if ($to.before($to.depth) === 0) {
        return start()
          .insertContent({ type: 'hardBreak', attrs: { pageBreak: true } })
          .run()
      }
      return markCaretBlock(start()).run()
    }
    return markCaretBlock(start().splitBlock()).run()
  }
  // non-textblock contexts keep the explicit break paragraph
  return start()
    .insertContent({ type: 'docParagraph', attrs: { pageBreakBefore: true } })
    .run()
}

export function insertColumnBreak(editor: Editor): boolean {
  return insertInline(editor, { type: 'hardBreak', attrs: { colBreak: true } }, editor.chain())
}

/** Word's Layout > Breaks > Text Wrapping: a line break whose next line clears the floats */
export function insertTextWrappingBreak(editor: Editor): boolean {
  return insertInline(editor, { type: 'hardBreak', attrs: { wrapBreak: true } }, editor.chain())
}
