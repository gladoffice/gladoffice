// SPDX-License-Identifier: Apache-2.0
// Bookmarks survive typing into their paragraph or table cell (docs/spec/docs-source-roundtrip.md,
// Bookmarks): the real-file round trip (tools/roundtrip) found them lost or left unpaired.
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const start = (id: number, name: string) => `<w:bookmarkStart w:id="${id}" w:name="${name}"/>`
const end = (id: number) => `<w:bookmarkEnd w:id="${id}"/>`
const cell = (inner: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p>${inner}</w:p></w:tc>`
const table = (cells: string[]) =>
  `<w:tbl><w:tblPr/><w:tblGrid>${cells.map(() => '<w:gridCol w:w="2000"/>').join('')}</w:tblGrid>` +
  `<w:tr>${cells.map(cell).join('')}</w:tr></w:tbl><w:p>${run('After')}</w:p>`

/** every bookmark of `xml` by id: its name, how many starts and ends it has, and whether an
 * end comes before its start */
function bookmarks(xml: string) {
  const out = new Map<string, { name?: string; starts: number; ends: number; backwards: boolean }>()
  const get = (id: string) =>
    out.get(id) ?? out.set(id, { starts: 0, ends: 0, backwards: false }).get(id)!
  for (const m of xml.matchAll(/<w:bookmark(Start|End)\b[^>]*?w:id="(\d+)"[^>]*>/g)) {
    const b = get(m[2]!)
    if (m[1] === 'Start') {
      b.starts++
      b.name = /w:name="([^"]*)"/.exec(m[0])?.[1]
    } else {
      b.ends++
      if (!b.starts) b.backwards = true
    }
  }
  return [...out.values()]
}

/** each name once, each with one start and then one end */
function expectPaired(xml: string, names: string[]) {
  const all = bookmarks(xml)
  expect(all.map((b) => b.name).sort()).toEqual([...names].sort())
  for (const b of all) expect(b, b.name).toMatchObject({ starts: 1, ends: 1, backwards: false })
}

const typeAt = (text: string) => (editor: Parameters<Parameters<typeof editAndSave>[1]>[0]) => {
  editor.commands.insertContentAt(after(editor, text, 0), 'typed ')
}

describe('bookmarks survive typing', () => {
  it('typing into a paragraph keeps the bookmark around its text', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${start(3, 'Intro')}${run('Hello world')}${end(3)}</w:p>`,
        typeAt('world'),
      ),
    )
    // the original id, around the typed text
    expect(out.xml).toMatch(
      /<w:bookmarkStart w:id="3" w:name="Intro"\/>.*typed.*<w:bookmarkEnd w:id="3"\/>/,
    )
    expectPaired(out.xml, ['Intro'])
  })

  it("typing into a paragraph keeps Word's own _GoBack and _Toc bookmarks", async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${start(0, '_Toc1')}${run('Heading')}${end(0)}${start(1, '_GoBack')}${end(1)}</w:p>`,
        typeAt('Heading'),
      ),
    )
    expectPaired(out.xml, ['_Toc1', '_GoBack'])
  })

  it('typing into the first paragraph of a bookmark over two paragraphs leaves it paired', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${start(5, 'Span')}${run('First')}</w:p><w:p>${run('Second')}${end(5)}</w:p>`,
        typeAt('First'),
      ),
    )
    expectPaired(out.xml, ['Span'])
  })

  it('typing into the last paragraph of a bookmark over two paragraphs leaves it paired', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${start(5, 'Span')}${run('First')}</w:p><w:p>${run('Second')}${end(5)}</w:p>`,
        typeAt('Second'),
      ),
    )
    expectPaired(out.xml, ['Span'])
  })

  it('a bookmark removed from a paragraph is not written back', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${start(3, 'Intro')}${run('Hello world')}${end(3)}${start(4, 'Keep')}${end(4)}</w:p>`,
        (editor) => {
          typeAt('world')(editor)
          const $at = editor.state.doc.resolve(after(editor, 'world'))
          const para = $at.before($at.depth)
          editor.view.dispatch(
            editor.state.tr.setNodeMarkup(para, undefined, {
              ...$at.parent.attrs,
              bookmarks: ['Keep'],
            }),
          )
        },
      ),
    )
    expectPaired(out.xml, ['Keep'])
  })

  it('typing into a table cell keeps a bookmark that starts between its paragraphs', async () => {
    // Fax_content_control_.docx: the start sits between the cell's two paragraphs
    const out = saved(
      await editAndSave(
        table([`${run('To:')}</w:p>${start(9, 'Start')}<w:p>${run('Name')}${end(9)}`, run('Two')]),
        typeAt('To:'),
      ),
    )
    expectPaired(out.xml, ['Start'])
  })

  it('typing into a table cell keeps a bookmark that ends after its paragraph', async () => {
    // Docx4j_GettingStarted.docx: the end sits right after the paragraph its start is in
    const out = saved(
      await editAndSave(
        table([
          `${run('Fonts:')}${start(86, '_Hlk1')}${run('Carlito')}</w:p>${end(86)}<w:p>${run('More')}`,
          run('Two'),
        ]),
        typeAt('Fonts:'),
      ),
    )
    expectPaired(out.xml, ['_Hlk1'])
  })

  it('typing into a table cell keeps the bookmarks in its row', async () => {
    const out = saved(
      await editAndSave(
        table([
          `${start(7, 'Cell')}${run('One')}${end(7)}`,
          `${start(8, '_GoBack')}${end(8)}${run('Two')}`,
        ]),
        typeAt('One'),
      ),
    )
    expect(out.xml).toContain('typed')
    expectPaired(out.xml, ['Cell', '_GoBack'])
  })
})
