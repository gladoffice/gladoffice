// SPDX-License-Identifier: Apache-2.0
// Which paragraph each line of a contents field names, for its page number
// (docs/spec/docs-layout-fields.md, docs-references-ui.md).
import { Editor } from '@tiptap/core'
import { parseDocx } from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { updateReferencesToc } from '@gladoffice/docs-core/editor/references'
import { tocTargets } from '@gladoffice/docs-core/editor/toc-field'
import { applyTocPageDisplays } from '@gladoffice/docs-core/editor/toc-refresh'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'

const run = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`
const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const heading = (level: number, s: string, mark = '') =>
  `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/><w:outlineLvl w:val="${level - 1}"/></w:pPr>${mark}${run(s)}</w:p>`
const bookmark = (name: string) =>
  `<w:bookmarkStart w:id="9" w:name="${name}"/><w:bookmarkEnd w:id="9"/>`
/** `page` null: a line that shows no number */
type Line = { title: string; level?: number; anchor?: string; page?: string | null }
const line = (title: string, rest: Omit<Line, 'title'> = {}): Line => ({ title, ...rest })
const table = (lines: Line[], code = ' TOC \\o "1-3" ') =>
  lines
    .map(({ title, level = 1, anchor, page = '1' }, i) => {
      const text = run(title) + (page === null ? '' : `<w:r><w:tab/></w:r>${run(page)}`)
      return (
        `<w:p><w:pPr><w:pStyle w:val="TOC${level}"/><w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs></w:pPr>` +
        (i
          ? ''
          : `${char('begin')}<w:r><w:instrText>${code}</w:instrText></w:r>${char('separate')}`) +
        (anchor ? `<w:hyperlink w:anchor="${anchor}">${text}</w:hyperlink>` : text) +
        (i === lines.length - 1 ? char('end') : '') +
        '</w:p>'
      )
    })
    .join('')

let editor: Editor
afterEach(() => editor.destroy())
async function open(body: string, extraStylesXml = '') {
  const { blocks, styles } = await parseDocx(await buildDocx({ bodyXml: body, extraStylesXml }))
  editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(blocks) as never,
  })
  editor.storage.listNumbering.styles = styles
  return blocks
}
const indexAt = (pos: number) => editor.state.doc.resolve(pos).index(0)
/** each contents line with the index, among all blocks, of the block it names */
function named(blocks: Awaited<ReturnType<typeof open>>) {
  const targets = tocTargets(editor, blocks)
  const out: (number | undefined)[] = []
  editor.state.doc.forEach((node, pos) => {
    if (node.attrs.fieldDisplay?.kind !== 'tocLine') return
    const target = targets.get(pos)
    out.push(target === undefined ? undefined : indexAt(target))
  })
  return out
}
/** the lines as shown after a layout that puts block i on page i */
function refreshed(blocks: Awaited<ReturnType<typeof open>>) {
  const { tr } = editor.state
  applyTocPageDisplays(tr, tocTargets(editor, blocks), (pos) => String(indexAt(pos)), blocks)
  editor.view.dispatch(tr)
  return editor.state.doc.children.flatMap(({ attrs: { fieldDisplay: field } }) =>
    field?.kind === 'tocLine' ? `${field.left}=${field.right ?? ''}` : [],
  )
}

describe('TOC entry pages', () => {
  it('an entry without an anchor takes the page of the heading with its text', async () => {
    const blocks = await open(
      table([line('Intro'), line('Costs', { level: 2 }), line('Costs', { level: 2 }), line('No')]) +
        heading(1, 'Intro') +
        `<w:p>${run('Costs')}</w:p>` +
        heading(2, 'Costs') +
        heading(2, ' Costs '),
    )
    expect(named(blocks)).toEqual([4, 6, 7, undefined])
  })

  it('a numbered heading, drawn as a list item, is a heading of its level', async () => {
    const styled = (level: number) =>
      `<w:style w:type="paragraph" w:styleId="Num${level}"><w:name w:val="Num ${level}"/><w:pPr><w:numPr><w:ilvl w:val="${level - 1}"/><w:numId w:val="7"/></w:numPr><w:outlineLvl w:val="${level - 1}"/></w:pPr></w:style>`
    const costs = (props: string) => `<w:p><w:pPr>${props}</w:pPr>${run('Costs')}</w:p>`
    const blocks = await open(
      table([line('Costs', { level: 2 })]) +
        costs('<w:pStyle w:val="Num1"/>') +
        costs('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr>') +
        costs('<w:pStyle w:val="Num2"/>'),
      styled(1) + styled(2),
    )
    expect(editor.state.doc.child(3).type.name).toBe('docListItem')
    expect(named(blocks)).toEqual([3])
  })

  it('an entry with a link takes the heading its bookmark is on, whatever the titles', async () => {
    const blocks = await open(
      table([line('Costs', { anchor: '_Toc1' }), line('Old title', { anchor: '_Toc2' })]) +
        heading(1, 'Costs') +
        heading(1, 'New title', bookmark('_Toc2')) +
        heading(1, 'Costs', bookmark('_Toc1')),
    )
    expect(named(blocks)).toEqual([4, 3])
  })

  it('a bookmark that starts between paragraphs is of the next, its name read as the link has it', async () => {
    const [start, end] = bookmark('A&amp;B').split(/(?<=\/>)/)
    const blocks = await open(
      table([line('Costs', { anchor: 'A&amp;B' })]) + start + heading(1, 'Costs') + end,
    )
    expect(named(blocks)).toEqual([2])
    expect(editor.state.doc.child(2).textContent).toBe('Costs')
  })

  it('an unresolved link gives no page, and no line of its table one by title', async () => {
    const blocks = await open(
      table([line('Costs', { anchor: '_TocGone' }), line('Costs')]) +
        heading(1, 'Costs') +
        heading(1, 'Costs'),
    )
    expect(named(blocks)).toEqual([undefined, undefined])
  })

  it('each table of contents matches headings from the start', async () => {
    const blocks = await open(
      table([line('Intro'), line('Costs')]) +
        table([line('Intro')]) +
        heading(1, 'Intro') +
        heading(1, 'Costs'),
    )
    expect(named(blocks)).toEqual([3, 4, 3])
  })

  it('an entry takes a heading of its own level', async () => {
    const blocks = await open(
      table([line('Costs', { level: 2 })]) + heading(1, 'Costs') + heading(2, 'Costs'),
    )
    expect(named(blocks)).toEqual([2])
  })

  const PARTS =
    heading(1, 'Part A') +
    heading(2, 'Summary') +
    '<w:bookmarkStart w:id="7" w:name="B"/>' +
    heading(1, 'Part B') +
    heading(2, 'Summary') +
    '<w:bookmarkEnd w:id="7"/>' +
    heading(1, 'End')

  it('a table of a bookmarked part keeps the pages of that part after a layout', async () => {
    const lines = [line('Part B'), line('Summary', { level: 2 })]
    const blocks = await open(table(lines, ' TOC \\o "1-3" \\b B ') + PARTS)
    // the bookmark's start is a block of its own
    expect(refreshed(blocks)).toEqual(['Part B=5', 'Summary=6'])
    expect(updateReferencesToc(editor, blocks, t, () => [1, 2, 3, 12, 20])).toBeUndefined()
    expect(refreshed(blocks)).toEqual(['Part B=5', 'Summary=6'])
  })

  it('a line without a page number gets none from a layout', async () => {
    const blocks = await open(
      table([line('One'), line('Two', { level: 2, page: null })], ' TOC \\o "1-3" \\n 2-3 ') +
        heading(1, 'One') +
        heading(2, 'Two'),
    )
    expect(refreshed(blocks)).toEqual(['One=2'])
    updateReferencesToc(editor, blocks, t, () => [4, 5])
    expect(refreshed(blocks)).toEqual(['One=2', 'Two='])
  })

  it('a linked line without a page number gets none from a layout', async () => {
    const blocks = await open(
      table([line('One', { anchor: '_Toc1' }), line('Two', { anchor: '_Toc2', page: '' })]) +
        heading(1, 'One', bookmark('_Toc1')) +
        heading(1, 'Two', bookmark('_Toc2')),
    )
    expect(refreshed(blocks)).toEqual(['One=2', 'Two='])
  })

  it('a line with a chapter number keeps it before its new page, in the file too', async () => {
    const field = (code: string, result: string) =>
      `${char('begin')}<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>${char('separate')}${run(result)}${char('end')}`
    const entry = (title: string, anchor: string, chapter: string, page: string) =>
      `<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr><w:hyperlink w:anchor="${anchor}">${run(title)}<w:r><w:tab/></w:r>` +
      `${field(`SEQ chapter ${anchor} \\* ARABIC`, chapter)}${run('-')}${field(`PAGEREF ${anchor} \\h`, page)}</w:hyperlink></w:p>`
    const body =
      entry('One', '_Toc1', '1', '3') +
      entry('Two', '_Toc2', '2', '14') +
      heading(1, 'One', bookmark('_Toc1')) +
      heading(1, 'Two', bookmark('_Toc2'))
    const blocks = await open(body)
    expect(refreshed(blocks)).toEqual(['One=1-2', 'Two=2-3'])
    const { saveBlocks } = pmDocToSavePlan(editor.getJSON() as PmNode, blocks)
    expect(saveBlocks.slice(0, 2)).toMatchObject([
      { xml: entry('One', '_Toc1', '1', '2') },
      { xml: entry('Two', '_Toc2', '2', '3') },
    ])
  })
})
