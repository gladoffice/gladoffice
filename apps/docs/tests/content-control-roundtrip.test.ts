// SPDX-License-Identifier: Apache-2.0
// Content controls survive edits in their paragraph or table cell (docs/spec/docs-source-roundtrip.md,
// inline content control).
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const control = (id: number, content: string, pr = '') =>
  `<w:sdt><w:sdtPr><w:id w:val="${id}"/>${pr}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const item = '<w15:repeatingSectionItem/>'
const p = (text: string) => `<w:p>${run(text)}</w:p>`
const table = (cells: string[]) =>
  `<w:tbl><w:tblPr/><w:tblGrid>${cells.map(() => '<w:gridCol w:w="3000"/>').join('')}</w:tblGrid>` +
  `<w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${c}</w:tc>`).join('')}</w:tr>` +
  `</w:tbl>${p('After')}`
/** the text of each paragraph inside the control `id` */
const inside = (xml: string, id: number) => {
  const at = xml.indexOf(`<w:id w:val="${id}"/>`)
  expect(at, `control ${id}`).toBeGreaterThan(-1)
  let depth = 0
  const re = /<(\/?)w:sdt>/g
  re.lastIndex = xml.lastIndexOf('<w:sdt>', at)
  let end = -1
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    depth += m[1] ? -1 : 1
    if (depth === 0) {
      end = m.index
      break
    }
  }
  return [...xml.slice(at, end).matchAll(/<w:p\b[^]*?<\/w:p>/g)].map((m) =>
    [...m[0].matchAll(/<w:t[^>]*>([^<]*)</g)].map((t) => t[1]).join(''),
  )
}

describe('content controls through edits', () => {
  it('Enter in a controlled cell paragraph keeps the control, and a repeating-section item takes the new paragraph', async () => {
    const { xml } = saved(
      await editAndSave(
        table([
          control(1, p('onetwo')) + p('plain'),
          control(2, control(3, p('itemnext'), item), '<w15:repeatingSection/>'),
        ]),
        (editor) => {
          for (const at of ['one', 'item']) {
            editor.commands.setTextSelection(after(editor, at))
            editor.commands.splitBlock()
          }
        },
      ),
    )
    expect(inside(xml, 1)).toEqual(['one'])
    expect(xml).toMatch(/<\/w:sdt><w:p\b[^>]*><w:r><w:t[^>]*>two<[^]*>plain</)
    expect(inside(xml, 3)).toEqual(['item', 'next'])
    expect(inside(xml, 2)).toEqual(['item', 'next'])
  })

  it('joining or removing cell paragraphs keeps the content controls of the others', async () => {
    const { xml } = saved(
      await editAndSave(
        table([
          // a bold paragraph joined to a plain one changes the cell's formatting too
          p('one') +
            `<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>two</w:t></w:r></w:p>` +
            control(1, p('three')),
          p('lead') + control(2, p('gone')) + control(3, p('kept')),
          p('alpha') + p('beta') + control(4, p('gamma')),
        ]),
        (editor) => {
          for (const [from, to] of [
            ['one', 'two'],
            ['lead', 'gone'],
            ['alpha', 'beta'],
          ] as const) {
            editor.commands.setTextSelection({
              from: after(editor, from),
              to: after(editor, to, to === 'gone' ? 4 : 0),
            })
            editor.commands.deleteSelection()
          }
          // with a join and an Enter the cell has as many paragraphs as it had
          editor.commands.setTextSelection(after(editor, 'gam'))
          editor.commands.splitBlock()
        },
      ),
    )
    expect(xml).toMatch(/>one<[^]*<w:b\/>[^]*>two</)
    expect(inside(xml, 1)).toEqual(['three'])
    expect(inside(xml, 3)).toEqual(['kept'])
    expect(inside(xml, 4)).toEqual(['gam'])
    expect(xml).toMatch(
      />alphabeta<[^]*<w:id w:val="4"\/>[^]*<\/w:sdt><w:p\b[^>]*>(?:(?!<\/w:p>)[^])*>ma</,
    )
    expect(xml).not.toContain('<w:id w:val="2"/>')
    expect(xml).not.toMatch(/<w:sdtContent>\s*<\/w:sdtContent>/)
  })

  it('Enter at the very start of a controlled cell paragraph keeps its text in the control', async () => {
    const { xml } = saved(
      await editAndSave(
        table([
          control(1, p('start')),
          control(2, control(3, p('entry'), item), '<w15:repeatingSection/>'),
        ]),
        (editor) => {
          for (const at of ['start', 'entry']) {
            editor.commands.setTextSelection(after(editor, at, 0))
            editor.commands.splitBlock()
          }
          // typing on the new line before the control
          editor.commands.insertContentAt(after(editor, 'start', 0) - 2, 'Label')
        },
      ),
    )
    expect(inside(xml, 1)).toEqual(['start'])
    expect(xml).toMatch(
      /<\/w:tcPr><w:p\b(?:(?!<\/w:p>)[^])*>Label<\/w:t><\/w:r><\/w:p><w:sdt><w:sdtPr><w:id w:val="1"\/>/,
    )
    expect(inside(xml, 3)).toEqual(['', 'entry'])
  })

  it('a block content control in a table cell marks its paragraphs, not the ones Enter put outside it', async () => {
    const marked = (editor: Parameters<Parameters<typeof editAndSave>[1]>[0]) =>
      Array.from(editor.view.dom.querySelectorAll('td p[data-sdt]')).map((el) => el.textContent)
    const { xml } = saved(
      await editAndSave(
        table([
          control(1, p('one') + p('two'), '<w:alias w:val="Notes"/>') + p('plain'),
          control(2, p('start')),
          control(3, control(4, p('entry'), item), '<w15:repeatingSection/>'),
        ]),
        (editor) => {
          expect(marked(editor)).toEqual(['one', 'two', 'start', 'entry'])
          // with the caret in it, the control's box and name cover both its paragraphs
          // jsdom does not focus on commands.focus(); the chrome follows the focus event
          editor.view.dom.dispatchEvent(new FocusEvent('focus'))
          editor.commands.setTextSelection(after(editor, 'two', 1))
          const lit = Array.from(editor.view.dom.querySelectorAll('td .has-sdt'))
          expect(lit.map((el) => el.textContent)).toEqual(['one', 'two'])
          expect(lit[0]!.getAttribute('data-sdt-alias')).toBe('Notes')
          // Enter at the start of 'start' puts the new line before the control; in the
          // repeating-section item it stays in the item
          for (const at of ['start', 'entry']) {
            editor.commands.setTextSelection(after(editor, at, 0))
            editor.commands.splitBlock()
          }
          expect(marked(editor)).toEqual(['one', 'two', 'start', '', 'entry'])
        },
      ),
    )
    // what the editor marks is what the save writes inside the controls
    expect(inside(xml, 1)).toEqual(['one', 'two'])
    expect(inside(xml, 2)).toEqual(['start'])
    expect(inside(xml, 4)).toEqual(['', 'entry'])
  })

  it('text typed on the line Enter made before a controlled cell paragraph stays before the control', async () => {
    const { xml } = saved(
      await editAndSave(table([control(1, p('start'))]), (editor) => {
        editor.commands.setTextSelection(after(editor, 'start', 0))
        editor.commands.splitBlock()
        // the start of the control's own text
        editor.commands.insertContentAt(after(editor, 'start', 0) - 2, 'st')
      }),
    )
    expect(inside(xml, 1)).toEqual(['start'])
    expect(xml).toMatch(/>st<\/w:t><\/w:r><\/w:p><w:sdt><w:sdtPr><w:id w:val="1"\/>/)
  })

  it('Enter at the very start of a controlled list item in a cell keeps its text in the control', async () => {
    const li = (text: string) =>
      `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>${run(text)}</w:p>`
    const { xml } = saved(
      await editAndSave(
        { bodyXml: table([control(1, li('start'))]), withNumbering: true },
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'start', 0))
          ;(editor.commands as unknown as { continueDocList: () => boolean }).continueDocList()
        },
      ),
    )
    expect(inside(xml, 1)).toEqual(['start'])
    // the new empty item is before the control, in the same list
    expect(xml).toMatch(
      /<\/w:tcPr><w:p\b(?:(?!<\/w:p>)[^])*<w:numId w:val="2"\/>(?:(?!<\/w:p>)[^])*<\/w:p><w:sdt><w:sdtPr><w:id w:val="1"\/>/,
    )
  })

  it('typing in a table of contents heading keeps its bookmark', async () => {
    const { xml } = saved(
      await editAndSave(
        control(
          1,
          // Word puts the heading's bookmark start before the paragraph, in the control
          '<w:bookmarkStart w:id="5" w:name="_Toc1" w:displacedByCustomXml="prev"/>' +
            `<w:p>${run('Contents')}<w:bookmarkEnd w:id="5"/></w:p>` +
            `<w:p><w:hyperlink w:anchor="_Toc1">${run('Entry')}</w:hyperlink></w:p>`,
          '<w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj>',
        ) + p('Body'),
        (editor) => {
          editor.commands.insertContentAt(after(editor, 'Contents', 0), 'My ')
        },
      ),
    )
    expect(xml).toContain('My ')
    expect(xml).toMatch(/<w:bookmarkStart w:id="5"[^]*Contents[^]*<w:bookmarkEnd w:id="5"\/>/)
  })

  it('a nested block control and a nested inline control in a controlled cell survive a save', async () => {
    const { xml } = saved(
      await editAndSave(
        control(1, control(2, p('Block'))) +
          table([control(3, `<w:p>${control(4, control(5, run('Inline')))}${run(' tail')}</w:p>`)]),
        (editor) => {
          const all = editor.schema.marks.bold!.create()
          editor.view.dispatch(editor.state.tr.addMark(0, editor.state.doc.content.size, all))
        },
      ),
    )
    expect(xml).toContain('<w:b/>')
    expect(inside(xml, 1)).toEqual(['Block'])
    expect(inside(xml, 2)).toEqual(['Block'])
    expect(inside(xml, 3)).toEqual(['Inline tail'])
    expect(xml).toMatch(/<w:id w:val="4"\/>[^]*<w:sdt><w:sdtPr><w:id w:val="5"\/>[^]*>Inline</)
  })

  it("a host inline control joined with an altChunk's keeps both controls", async () => {
    // each control is the first inline one of its own parse
    const chunk = await buildDocx({
      bodyXml: `<w:p>${control(22, run('Chunk'))}${run(' tail')}</w:p>`,
    })
    const { xml } = saved(
      await editAndSave(
        {
          bodyXml: `<w:p>${run('Host ')}${control(11, run('Field'))}</w:p><w:altChunk r:id="rIdChunk"/>`,
          extraRels:
            '<Relationship Id="rIdChunk" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="/word/afchunk.docx"/>',
          binaryParts: [
            {
              path: 'word/afchunk.docx',
              base64: Buffer.from(chunk).toString('base64'),
              extension: 'docx',
              contentType:
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            },
          ],
        },
        (editor) => {
          editor.commands.setTextSelection({
            from: after(editor, 'Field'),
            to: after(editor, 'Chunk', 0),
          })
          editor.commands.deleteSelection()
        },
      ),
    )
    expect(xml).toMatch(/>Host <[^]*>Field<[^]*>Chunk<[^]*> tail</)
    expect(xml).not.toContain('w:altChunk')
    // one paragraph: no paragraph end between the host's text and the chunk's tail
    expect(xml).toMatch(
      /<w:p\b(?:(?!<\/w:p>)[^])*>Host <(?:(?!<\/w:p>)[^])*<w:id w:val="11"\/>(?:(?!<\/w:p>)[^])*>Field<\/w:t>(?:(?!<\/w:p>)[^])*<\/w:sdt>(?:(?!<\/w:p>)[^])*<w:id w:val="22"\/>(?:(?!<\/w:p>)[^])*>Chunk<(?:(?!<\/w:p>)[^])*> tail</,
    )
  })
})
