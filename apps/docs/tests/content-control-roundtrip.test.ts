// SPDX-License-Identifier: Apache-2.0
// Content controls survive edits in their paragraph or table cell (docs/spec/docs-source-roundtrip.md,
// inline content control).
import { describe, expect, it } from 'vitest'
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
          p('one') + p('two') + control(1, p('three')),
          p('lead') + control(2, p('gone')) + control(3, p('kept')),
        ]),
        (editor) => {
          editor.commands.setTextSelection({
            from: after(editor, 'one'),
            to: after(editor, 'two', 0),
          })
          editor.commands.deleteSelection()
          editor.commands.setTextSelection({
            from: after(editor, 'lead'),
            to: after(editor, 'gone'),
          })
          editor.commands.deleteSelection()
        },
      ),
    )
    expect(xml).toMatch(/>onetwo</)
    expect(inside(xml, 1)).toEqual(['three'])
    expect(inside(xml, 3)).toEqual(['kept'])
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
        },
      ),
    )
    expect(inside(xml, 1)).toEqual(['start'])
    expect(xml).toMatch(
      /<\/w:tcPr><w:p\b(?:(?!<w:t\b|<\/w:p>)[^])*<\/w:p><w:sdt><w:sdtPr><w:id w:val="1"\/>/,
    )
    expect(inside(xml, 3)).toEqual(['', 'entry'])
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
})
