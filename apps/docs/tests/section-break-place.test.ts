// SPDX-License-Identifier: Apache-2.0
/** Layout > Breaks puts a section break at the caret, as Word does (docs-insert-ui.md, Place). */
import { flushSync } from 'svelte'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { fixture } from './helpers/agent-controller-fixture'

type Opened = Awaited<ReturnType<typeof fixture>>

/** a Next Page break `offset` characters into the paragraph that starts with `words` */
function breakAt({ controller: c }: Opened, words: string, offset: number) {
  c.editor.state.doc.forEach((node, pos) => {
    if (node.textContent.startsWith(words)) c.editor.commands.setTextSelection(pos + 1 + offset)
  })
  flushSync()
  c.ribbonActions.onInsertSectionBreak('nextPage')
  flushSync()
}
/** the saved paragraphs: their text, and § where a section ends */
async function written({ serialize }: Opened) {
  const zip = await JSZip.loadAsync((await serialize()).bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  return [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].map(
    ([p]) =>
      [...p.matchAll(/<w:t[ >][^<]*/g)].map(([t]) => t.slice(t.indexOf('>') + 1)).join('') +
      (p.includes('<w:sectPr') ? '§' : ''),
  )
}

it('stands before the paragraph the caret starts, and between the halves of one', async () => {
  const before = await fixture()
  breakAt(before, 'Beta', 0)
  expect(await written(before)).toEqual(['Alpha source.', '§', 'Beta source.', 'Manual area.'])

  const between = await fixture()
  breakAt(between, 'Beta', 4)
  expect(await written(between)).toEqual(['Alpha source.', 'Beta', '§', ' source.', 'Manual area.'])
})

it('at the end of the text the next letter goes into the new section', async () => {
  const opened = await fixture()
  breakAt(opened, 'Manual', 12)
  opened.controller.editor.commands.insertContent('Next')
  const lines = await written(opened)
  expect(lines.slice(-3)).toEqual(['Manual area.', '§', 'Next'])
})

it('in the paragraph that ends a section it makes a section of the text before it', async () => {
  const opened = await fixture('09-sections-orientation.docx')
  breakAt(opened, 'This title page', 10)
  expect((await written(opened)).slice(0, 4)).toEqual([
    'Monthly Output Pack',
    'This title',
    '§',
    ' page is centred vertically on an A4 portrait page.§',
  ])
})

it('the status line says when the pages show the new section', async () => {
  const opened = await fixture()
  breakAt(opened, 'Beta', 0)
  expect(opened.controller.status).toBe(
    'Section break inserted (Next Page); the pages show it after you save the file and open it again',
  )
})
