// SPDX-License-Identifier: Apache-2.0
// Insert Caption. Beside references.ts, not in it: Docs' first open needs that file, and numbering
// the captions again brings the `docs-text` chunk.
import type { Editor, JSONContent } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import type { Block } from '@gladoffice/docx-engine'
import { renumberCaptions } from './caption-numbers'
import { FIELD_UPDATE } from './control-locks'
import { newFieldId } from './convert/to-pm-inline'
import { cellOf, insertBlock, insertInline } from './place'
import { nextCaptionNumber } from './references'

function captionParagraph(label: string, number: number, description: string): JSONContent {
  const look = { type: 'docTextStyle', attrs: { color: '44546A', sizeHalfPoints: 18 } }
  const instr = ` SEQ ${/\s/.test(label) ? `"${label}"` : label} \\* ARABIC `
  return {
    type: 'docParagraph',
    attrs: { align: 'center' },
    content: [
      { type: 'text', text: `${label} `, marks: [look] },
      {
        type: 'text',
        text: String(number),
        marks: [look, { type: 'instrField', attrs: { instr, fieldId: newFieldId() } }],
      },
      ...(description ? [{ type: 'text', text: ` ${description}`, marks: [look] }] : []),
    ],
  }
}
/** Inserts a caption and numbers those after it again, as Word does, in one Undo step. */
export function insertReferenceCaption(
  editor: Editor,
  blocks: Block[],
  label: string,
  text: string,
) {
  let inserted: Transaction | undefined
  const note = ({ transaction }: { transaction: Transaction }) => {
    if (transaction.docChanged) inserted ??= transaction
  }
  editor.on('transaction', note)
  insertCaption(editor, blocks, label, text)
  editor.off('transaction', note)
  const { tr } = editor.state
  if (inserted && renumberCaptions(tr, blocks))
    editor.view.dispatch(tr.setMeta(FIELD_UPDATE, true).setMeta('appendedTransaction', inserted))
}
function insertCaption(editor: Editor, blocks: Block[], label: string, text: string) {
  const number = nextCaptionNumber(editor, blocks, label)
  const description = text.trim()
  const caption = captionParagraph(label, number, description)
  if (cellOf(editor.state)) insertInline(editor, caption)
  else
    insertBlock(editor, {
      ...caption,
      attrs: { ...caption.attrs, spaceBefore: 80, spaceAfter: 200 },
    })
}
