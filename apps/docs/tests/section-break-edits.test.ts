// SPDX-License-Identifier: Apache-2.0
// A section break held by a paragraph with text stays when that paragraph is restyled, split or
// joined (docs-source-roundtrip.md, Section breaks stay).
import { collectRevisions, rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import type { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const BREAK =
  '<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/></w:sectPr>'
const LIST = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
const p = (text: string, pPr = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${run(text)}</w:p>`
const body = (pPr = '') => p('First') + p('Last line', pPr + BREAK) + p('Tail')

const press = (editor: Editor, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  return !!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
}
const caret = (editor: Editor, text: string, offset?: number) =>
  editor.commands.setTextSelection(after(editor, text, offset))
/** the paragraph holding `text` becomes a `type` */
const restyle = (editor: Editor, text: string, type: string, attrs: object) => {
  const $at = editor.state.doc.resolve(after(editor, text, 0))
  const next = { ...$at.parent.attrs, ...attrs }
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup($at.before(), editor.schema.nodes[type]!, next),
  )
}
/** the saved paragraphs: their text, and § where a section ends */
const written = (xml: string) =>
  [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].map(
    ([para]) =>
      [...para.matchAll(/<w:t[ >][^<]*/g)].map(([t]) => t.slice(t.indexOf('>') + 1)).join('') +
      (para.includes(BREAK) ? '§' : ''),
  )
const edited = async (docx: string, act: (editor: Editor) => void) =>
  saved(await editAndSave(docx, act)).xml

describe('a section break in a paragraph with text', () => {
  it('stays when the paragraph becomes a heading, a list item or plain text again', async () => {
    const heading = await edited(body(), (editor) =>
      restyle(editor, 'Last', 'docHeading', { level: 1 }),
    )
    expect(written(heading)).toEqual(['First', 'Last line§', 'Tail'])
    const bullet = await edited(body(), (editor) =>
      restyle(editor, 'Last', 'docListItem', { kind: 'bullet', numId: '1', ilvl: 0 }),
    )
    expect(written(bullet)).toEqual(['First', 'Last line§', 'Tail'])
    expect(bullet).toContain('<w:numId w:val="1"/>')
    const plain = await edited(body(LIST), (editor) => restyle(editor, 'Last', 'docParagraph', {}))
    expect(written(plain)).toEqual(['First', 'Last line§', 'Tail'])
    expect(plain).not.toContain('<w:numPr>')
  })

  it('goes with the last half of a split', async () => {
    for (const pPr of ['', LIST])
      for (const [offset, lines] of [
        [0, ['First', '', 'Last line§', 'Tail']],
        [4, ['First', 'Last', ' line§', 'Tail']],
        [9, ['First', 'Last line', '§', 'Tail']],
      ] as const) {
        const xml = await edited(body(pPr), (editor) => {
          caret(editor, 'Last line', offset)
          press(editor, 'Enter')
        })
        expect(written(xml), `${pPr && 'list '}${offset}`).toEqual(lines)
      }
  })

  it('stays when the paragraph is joined to the one before', async () => {
    const backspace = await edited(body(), (editor) => {
      caret(editor, 'Last', 0)
      press(editor, 'Backspace')
    })
    expect(written(backspace)).toEqual(['FirstLast line§', 'Tail'])
    const over = await edited(body(), (editor) => {
      editor.commands.deleteRange({ from: after(editor, 'Fir'), to: after(editor, 'Last ') })
    })
    expect(written(over)).toEqual(['Firline§', 'Tail'])
  })

  it('is back in its own paragraph when the join is undone', async () => {
    const xml = await edited(body(), (editor) => {
      caret(editor, 'Last', 0)
      press(editor, 'Backspace')
      editor.commands.undo()
    })
    expect(written(xml)).toEqual(['First', 'Last line§', 'Tail'])
  })

  it('goes with the whole paragraph when that is deleted', async () => {
    const xml = await edited(body(), (editor) => {
      const $at = editor.state.doc.resolve(after(editor, 'Last', 0))
      editor.view.dispatch(editor.state.tr.delete($at.before(), $at.after()))
    })
    expect(written(xml)).toEqual(['First', 'Tail'])
  })

  it('outlives Reject All of what was tracked around it', async () => {
    for (const offset of [0, 9]) {
      const track = (editor: Editor) => {
        editor.storage.trackChanges.enabled = true
        editor.storage.trackChanges.author = 'Me'
      }
      const xml = await edited(body(), (editor) => {
        track(editor)
        caret(editor, 'Last line', offset)
        press(editor, 'Enter')
        editor.commands.insertContent('new')
        caret(editor, 'Last', 0)
        press(editor, 'Backspace')
        rejectAllRevisions(editor)
        expect(collectRevisions(editor.state.doc)).toEqual([])
      })
      expect(xml.split(BREAK), String(offset)).toHaveLength(2)
      expect(written(xml).join('|')).toMatch(/^First\|Last line\|?§\|Tail$/)
    }
  })
})
