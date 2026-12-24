// SPDX-License-Identifier: Apache-2.0
// Random typing, Enter, Backspace and deletions with Track Changes on (docs-word-fidelity.md, 10,
// Splits and joins while tracking): Reject All gives every document its text back, in order,
// before and after a save, and Undo the document itself. A failure names the seed and the edits.
import {
  acceptAllRevisions,
  collectRevisions,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { editAndSave, run, saved } from './helpers/checked-save'

const p = (text: string, pPr = '') =>
  `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${text && run(text)}</w:p>`
const LIST = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
const SECTION = '<w:sectPr><w:pgSz w:w="15840" w:h="12240"/></w:sectPr>'
const DOCUMENTS = {
  plain: p('abcd') + p('efgh', '<w:jc w:val="center"/>') + p('') + p('ijkl') + p('mnop'),
  list: p('abcd') + p('efgh', LIST) + p('ijkl', LIST) + p('mnop'),
  sections: p('abcd') + p('efgh', SECTION) + p('ijkl', SECTION) + p('mnop'),
  'changes of another author':
    p('abcd') +
    `<w:p>${run('ef')}<w:ins w:id="50" w:author="Bob">${run('XY')}</w:ins>` +
    '<w:del w:id="51" w:author="Bob"><w:r><w:delText>gh</w:delText></w:r></w:del></w:p>' +
    p('ijkl') +
    p('mnop'),
}
const SEEDS = 20

function edit(editor: Editor, seed: number): string {
  let state = seed * 7919
  const random = (n: number) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    return (state >> 8) % n
  }
  const place = () => {
    const { doc } = editor.state
    let at = 0
    while (!doc.resolve(at).parent.inlineContent) at = 1 + random(doc.content.size - 1)
    return at
  }
  editor.storage.trackChanges.enabled = true
  editor.storage.trackChanges.author = 'Me'
  const done: string[] = []
  for (let left = 1 + random(4); left > 0; left--) {
    const a = place()
    const b = random(2) ? place() : a
    editor.commands.setTextSelection({ from: Math.min(a, b), to: Math.max(a, b) })
    const key = ['Backspace', 'Delete', 'Enter', 'X'][random(4)]!
    done.push(`${Math.min(a, b)}-${Math.max(a, b)} ${key}`)
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    if (key === 'X') editor.view.dispatch(editor.state.tr.insertText(key))
    else if (!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event)))
      if (a !== b) editor.commands.deleteSelection()
  }
  return done.join('; ')
}
/** the text Reject All must leave: all but insertions */
const original = (editor: Editor) => {
  let text = ''
  editor.state.doc.descendants((node) => {
    if (node.isText && !node.marks.some((mark) => mark.type.name === 'ins')) text += node.text
  })
  return text
}

for (const [name, body] of Object.entries(DOCUMENTS))
  it(`${name}: Reject All after random edits gives the text back`, async () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      let edits = ''
      let accepted = ''
      let before = ''
      const { xml } = saved(
        await editAndSave(body, (editor) => {
          before = original(editor)
          edits = `#${seed} ${edit(editor, seed)}`
        }),
      )
      await editAndSave(body, (editor) => {
        const { doc } = editor.state
        edit(editor, seed)
        rejectAllRevisions(editor)
        expect(editor.state.doc.textContent, edits).toBe(before)
        expect(collectRevisions(editor.state.doc), edits).toEqual([])
        while (editor.commands.undo());
        expect(editor.state.doc.eq(doc), `${edits}: undone`).toBe(true)
      })
      await editAndSave(body, (editor) => {
        edit(editor, seed)
        acceptAllRevisions(editor)
        expect(collectRevisions(editor.state.doc), edits).toEqual([])
        accepted = editor.state.doc.textContent
      })
      if (name === 'sections') expect(xml.split('<w:sectPr'), edits).toHaveLength(3)
      for (const [settle, text] of [
        [rejectAllRevisions, before],
        [acceptAllRevisions, accepted],
      ] as const)
        await editAndSave(xml.slice('<w:body>'.length), (editor) => {
          settle(editor)
          expect(editor.state.doc.textContent, `${edits}: reopened`).toBe(text)
        })
    }
  })
