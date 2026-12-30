// SPDX-License-Identifier: Apache-2.0
// Content controls survive edits in their paragraph or table cell (docs/spec/docs-source-roundtrip.md,
// inline content control).
import { describe, expect, it, vi } from 'vitest'
import { loadDocsStrings, setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { DecorationSet } from '@tiptap/pm/view'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const control = (id: number, content: string, pr = '') =>
  `<w:sdt><w:sdtPr><w:id w:val="${id}"/>${pr}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const item = '<w15:repeatingSectionItem/>'
const p = (text: string) => `<w:p>${run(text)}</w:p>`
const grid = (cells: string[]) =>
  `<w:tbl><w:tblPr/><w:tblGrid>${cells.map(() => '<w:gridCol w:w="3000"/>').join('')}</w:tblGrid>` +
  `<w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>${c}</w:tc>`).join('')}</w:tr>` +
  `</w:tbl>`
const table = (cells: string[]) => grid(cells) + p('After')
type TestEditor = Parameters<Parameters<typeof editAndSave>[1]>[0]
const marked = (editor: TestEditor) =>
  Array.from(editor.view.dom.querySelectorAll('td p[data-sdt]')).map((el) => el.textContent)
/** the controls lit with the caret just after `at`: their paragraphs' text and the name shown */
function litAt(editor: TestEditor, at: string) {
  // jsdom does not focus on commands.focus(); the chrome follows the focus event
  editor.view.dom.dispatchEvent(new FocusEvent('focus'))
  editor.commands.setTextSelection(after(editor, at))
  const lit = Array.from(editor.view.dom.querySelectorAll('.has-sdt'))
  return {
    texts: lit.map((el) => el.textContent),
    name: lit[0]?.getAttribute('data-sdt-alias'),
  }
}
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
    expect(inside(xml, 1)).toEqual(['one', 'two'])
    expect(inside(xml, 3)).toEqual(['item', 'next'])
    expect(inside(xml, 2)).toEqual(['item', 'next'])
  })

  const plainText = '<w:text/>'
  it.each([
    ['a cell', 'text', '', (c: string) => table([c]), ['one', 'two']],
    ['a cell', 'plain text', plainText, (c: string) => table([c]), ['one']],
    ['the body', 'text', '', (c: string) => p('Before') + c + p('After'), ['one', 'two']],
  ])(
    'Enter in a control of %s over one paragraph of %s keeps what it can hold, and Reject All after a reopen the control',
    async (_place, _kind, pr, around, halves) => {
      const enter = (track: boolean, docx: string, at = 3) =>
        editAndSave(docx, (editor) => {
          editor.storage.trackChanges.enabled = track
          editor.commands.setTextSelection(after(editor, 'onetwo', at))
          editor.commands.splitBlock()
        })
      const body = around(control(1, p('onetwo'), pr))
      const plain = saved(await enter(false, body)).xml
      expect(inside(plain, 1)).toEqual(halves)
      expect(plain.match(/<w:sdt>/g)).toHaveLength(1)
      // of an Enter at the end the new line
      if (!pr) expect(inside(saved(await enter(false, body, 6)).xml, 1)).toEqual(['onetwo', ''])

      const tracked = saved(await enter(true, body))
      expect(inside(tracked.xml, 1)).toEqual(halves)
      if (pr) return
      const rejected = saved(await editAndSave(tracked.bytes, rejectAllRevisions)).xml
      expect(inside(rejected, 1)).toEqual(['onetwo'])
      expect(rejected).not.toContain('<w:ins ')
    },
  )

  it('Enter in a plain text control inside another of a cell leaves only the inner one', async () => {
    const { xml } = saved(
      await editAndSave(table([control(1, control(2, p('onetwo'), plainText))]), (editor) => {
        editor.commands.setTextSelection(after(editor, 'one'))
        editor.commands.splitBlock()
      }),
    )
    expect([inside(xml, 1), inside(xml, 2)]).toEqual([['one', 'two'], ['one']])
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
    expect(inside(xml, 4)).toEqual(['gam', 'ma'])
    expect(xml).toMatch(/>alpha<(?:(?!<\/w:p>)[^])*>beta<[^]*<w:id w:val="4"\/>/)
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

  it.each([
    ['two paragraphs', control(1, p('one') + p('two')), ['one', 'two'], ''],
    [
      'a control and a paragraph',
      control(1, control(2, p('one')) + p('two')),
      ['one', 'two'],
      'one',
    ],
    [
      'a paragraph and a control',
      control(1, p('one') + control(2, p('two'))),
      ['one', 'two'],
      'two',
    ],
  ])('Enter anywhere in a body control over %s stays in it', async (_, body, paras, inner) => {
    for (const track of [false, true])
      for (const [n, text] of paras.entries())
        for (const at of [0, 1, 3]) {
          const { xml } = saved(
            await editAndSave(p('Before') + body + p('After'), (editor) => {
              editor.storage.trackChanges.enabled = track
              editor.commands.setTextSelection(after(editor, text, at))
              editor.commands.splitBlock()
            }),
          )
          const split = paras.flatMap((each, i) =>
            i === n ? [text.slice(0, at), text.slice(at)] : each,
          )
          expect(inside(xml, 1), `${text} at ${at}`).toEqual(split)
          expect(xml.match(/<w:sdt>/g)).toHaveLength(body.match(/<w:sdt>/g)!.length)
          if (inner) expect(inside(xml, 2)).toHaveLength(text === inner ? 2 : 1)
        }
  })

  it('a block content control in a table cell marks its paragraphs, not the ones Enter put outside it', async () => {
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

  // HC008-Test-03: the three-paragraph Notes control
  it('a paragraph split inside a cell control, not at its end or start, stays in the control and keeps its mark', async () => {
    const { xml } = saved(
      await editAndSave(
        table([control(1, p('one') + p('two') + p('three'), '<w:alias w:val="Notes"/>')]),
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'one', 2))
          editor.commands.splitBlock()
          // Enter again, at the start of the part split off
          editor.commands.splitBlock()
          editor.commands.setTextSelection(after(editor, 'two', 0))
          editor.commands.splitBlock()
          const all = ['on', '', 'e', '', 'two', 'three']
          expect(marked(editor)).toEqual(all)
          expect(litAt(editor, 'thr').texts).toEqual(all)
        },
      ),
    )
    expect(inside(xml, 1)).toEqual(['on', '', 'e', '', 'two', 'three'])
  })

  it('Enter at the start of a control indented in the file puts the new line outside it', async () => {
    const { xml } = saved(
      await editAndSave(table([control(1, `\n  ${p('start')}\n`)]), (editor) => {
        editor.commands.setTextSelection(after(editor, 'start', 0))
        editor.commands.splitBlock()
        expect(marked(editor)).toEqual(['start'])
      }),
    )
    expect(inside(xml, 1)).toEqual(['start'])
  })

  it('the name of an unnamed control follows the UI language', async () => {
    await loadDocsStrings('ja')
    await editAndSave(table([control(1, p('nameless'))]), (editor) => {
      try {
        setModuleLang('en')
        expect(litAt(editor, 'name').name).toBe('Content control')
        setModuleLang('ja')
        expect(litAt(editor, 'nameless').name).toBe(translate('ja', 'editorContentControl'))
      } finally {
        setModuleLang('en')
      }
    })
  })

  // fdo78333-1-minimized: the cover page control around the title table
  it('the caret in a cell control inside a body control lights up the cell control', async () => {
    await editAndSave(
      control(
        9,
        p('cover') + grid([control(1, p('inner'), '<w:alias w:val="R&amp;D"/>') + p('plain')]),
        '<w:alias w:val="Cover"/>',
      ) + p('After'),
      (editor) => {
        expect(litAt(editor, 'inn')).toEqual({ texts: ['inner'], name: 'R&D' })
        expect(litAt(editor, 'cov').name).toBe('Cover')
      },
    )
  })

  // tdf158349_SDTstreamStateStack: a block control in an editable nested cell
  it('a control in a nested table cell marks its paragraph', async () => {
    await editAndSave(table([grid([control(1, p('deep')) + p('free')]) + p('outer')]), (editor) => {
      const nested = editor.view.dom.querySelectorAll('.doc-nested-table [data-sdt]')
      expect(Array.from(nested).map((el) => el.textContent)).toEqual(['deep'])
    })
  })

  it('typing outside the tables does not work out the cell control marks again', async () => {
    await editAndSave(
      table(Array.from({ length: 3 }, (_, i) => control(i + 1, p(`cell${i}`)))),
      (editor) => {
        const parse = vi.spyOn(JSON, 'parse')
        try {
          editor.commands.insertContentAt(after(editor, 'After'), 'wards')
          expect(parse.mock.calls.filter(([raw]) => String(raw).includes('"group"'))).toEqual([])
        } finally {
          parse.mockRestore()
        }
        expect(marked(editor)).toEqual(['cell0', 'cell1', 'cell2'])
      },
    )
  })

  it('typing in a cell and moving the caret in a control keep the marks they had', async () => {
    await editAndSave(table([control(1, p('first') + p('second') + p('third'))]), (editor) => {
      const remove = vi.spyOn(DecorationSet.prototype, 'remove')
      try {
        editor.commands.insertContentAt(after(editor, 'second'), 'ly')
        // other plugins keep their own sets
        const cellMarks = remove.mock.calls.filter(([decos]) =>
          decos.some((d) => d && 'member' in (d.spec as object)),
        )
        expect(cellMarks).toEqual([])
      } finally {
        remove.mockRestore()
      }
      expect(marked(editor)).toEqual(['first', 'secondly', 'third'])
      const sdt = editor.state.plugins.find(
        (p) => (p as unknown as { key: string }).key === 'sdt$',
      )!
      const shown = () => sdt.props.decorations!.call(sdt, editor.state)
      litAt(editor, 'fir')
      const first = shown()
      litAt(editor, 'thi')
      expect(shown()).toBe(first)
    })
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

  it('Enter before the first numbered item keeps both items in one body control', async () => {
    const item = (text: string) =>
      `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>${run(text)}</w:p>`
    const { xml } = saved(
      await editAndSave(
        { bodyXml: control(1, item('one') + item('two')), withNumbering: true },
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'one', 0))
          ;(editor.commands as unknown as { continueDocList: () => boolean }).continueDocList()
        },
      ),
    )
    expect(xml.match(/<w:sdt>/g)).toHaveLength(1)
    expect(inside(xml, 1)).toEqual(['', 'one', 'two'])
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
