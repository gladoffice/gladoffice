// SPDX-License-Identifier: Apache-2.0
// Insert Caption. Beside references.ts, not in it: Docs' first open needs that file, and numbering
// the captions again brings the `docs-text` chunk.
import type { Editor, JSONContent } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { generateCaptionXml, type Block } from '@gladoffice/docx-engine'
import type { TFunc } from '../i18n/locale'
import { renumberCaptions } from './caption-numbers'
import { FIELD_UPDATE } from './control-locks'
import { cellOf, insertBlock, insertInline } from './place'
import { nextCaptionNumber } from './references'

/** the look generateCaptionXml writes */
const CAPTION_LOOK = { color: '44546A', sizeHalfPoints: 18 }
/** a table cell holds a caption as a paragraph with its field */
function captionParagraph(label: string, number: number, description: string): JSONContent {
  const look = { type: 'docTextStyle', attrs: CAPTION_LOOK }
  const instr = ` SEQ ${/\s/.test(label) ? `"${label}"` : label} \\* ARABIC `
  return {
    type: 'docParagraph',
    attrs: { align: 'center' },
    content: [
      { type: 'text', text: `${label} `, marks: [look] },
      {
        type: 'text',
        text: String(number),
        marks: [look, { type: 'instrField', attrs: { instr, dirty: true } }],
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
  t: TFunc,
) {
  let inserted: Transaction | undefined
  const note = ({ transaction }: { transaction: Transaction }) => {
    if (transaction.docChanged) inserted ??= transaction
  }
  editor.on('transaction', note)
  insertCaption(editor, blocks, label, text, t)
  editor.off('transaction', note)
  const { tr } = editor.state
  if (inserted && renumberCaptions(tr, blocks))
    editor.view.dispatch(tr.setMeta(FIELD_UPDATE, true).setMeta('appendedTransaction', inserted))
}
function insertCaption(editor: Editor, blocks: Block[], label: string, text: string, t: TFunc) {
  const number = nextCaptionNumber(editor, blocks, label)
  const description = text.trim()
  if (cellOf(editor.state)) {
    insertInline(editor, captionParagraph(label, number, description))
    return
  }
  const texts = [`${label} `, String(number), ...(description ? [` ${description}`] : [])]
  insertBlock(editor, {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonCaption'),
      genXml: generateCaptionXml(label, number, description),
      fieldDisplay: {
        kind: 'text',
        left: texts.join(''),
        runs: texts.map((text) => ({ text, ...CAPTION_LOOK })),
        align: 'center',
        szHalfPoints: CAPTION_LOOK.sizeHalfPoints,
        spaceBeforeTwips: 80,
        spaceAfterTwips: 200,
      },
    },
  })
}
