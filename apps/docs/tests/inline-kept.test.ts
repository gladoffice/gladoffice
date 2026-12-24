// SPDX-License-Identifier: Apache-2.0
// What a paragraph holds besides plain runs outlives an edit of its text
// (docs/spec/docs-source-roundtrip.md, Inline content an edit keeps).
import { insertNoteRef } from '@gladoffice/docs-core/ai/note-ops'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const p = (inner: string) => `<w:p>${inner}</w:p>`
const textOf = (xml: string) => xml.replace(/<[^>]*>/g, '')

const note = (id: number, attrs = '', mark = '') =>
  `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference${attrs} w:id="${id}"/>${mark}</w:r>`
const SYMBOL = '<w:sym w:font="Symbol" w:char="F02A"/>'

it('a custom footnote mark stays when its paragraph is edited, and takes no number', async () => {
  const custom = ' w:customMarkFollows="1"'
  const body = p(
    run('A') +
      note(2, custom, '<w:t>†</w:t>') +
      run('B') +
      note(3, custom, SYMBOL) +
      run('C') +
      note(4),
  )
  const { xml } = saved(
    await editAndSave(body, (editor) => {
      const marks = [...editor.view.dom.querySelectorAll('sup.doc-note-ref')]
      expect(marks.map((mark) => mark.textContent)).toEqual(['†', '*', '1'])
      insertNoteRef(editor, 'footnote', '9', after(editor, 'A'))
      const again = [...editor.view.dom.querySelectorAll('sup.doc-note-ref')]
      expect(again.map((mark) => mark.textContent)).toEqual(['1', '†', '*', '2'])
    }),
  )
  expect(xml).toMatch(/<w:footnoteReference w:customMarkFollows="1" w:id="2"\/><w:t[^>]*>†<\/w:t>/)
  expect(xml).toContain(`<w:footnoteReference w:customMarkFollows="1" w:id="3"/>${SYMBOL}`)
  expect(xml).toContain('<w:footnoteReference w:id="4"/>')
})

it('a custom footnote mark is deleted text inside a tracked deletion only', async () => {
  const mark = note(2, ' w:customMarkFollows="1"', '<w:t>†</w:t>')
  const deleted = `<w:del w:id="5" w:author="Bob">${mark.replace(/w:t>/g, 'w:delText>')}</w:del>`
  const rejected = saved(
    await editAndSave(p(run('A') + deleted), (editor) => rejectAllRevisions(editor)),
  )
  expect(rejected.xml).toContain('<w:t>†</w:t>')
  expect(rejected.xml).not.toContain('w:delText')
  const struck = saved(
    await editAndSave(p(run('A') + mark + run('B')), (editor) => {
      editor.storage.trackChanges.enabled = true
      editor.commands.deleteRange({ from: after(editor, 'A'), to: after(editor, 'A') + 1 })
    }),
  )
  expect(struck.xml).toMatch(/<w:delText[^>]*>†<\/w:delText>/)
  expect(struck.xml).not.toMatch(/<w:t[ >][^<]*†/)
})

it('an index entry keeps its switches when its paragraph is edited', async () => {
  const code = ' XE "tide:spring" \\b \\i \\t "see moon" '
  const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
  const body = p(
    `${run('Lead')}${char('begin')}<w:r><w:instrText xml:space="preserve">${code}</w:instrText></w:r>${char('end')}`,
  )
  const { xml } = saved(
    await editAndSave(body, (editor) => {
      editor.commands.insertContentAt(after(editor, 'Lead'), '!')
    }),
  )
  expect(xml).toContain(`>${code}</w:instrText>`)
})

const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const field = (instr: string, result = '') =>
  `${char('begin')}<w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
  `${result && char('separate') + result}${char('end')}`
const fields = (xml: string) => xml.match(/<w:instrText|fldCharType="\w+"/g)

describe("Word's own citation", () => {
  // the source name's space and the citation are two runs, as Word writes them
  const result =
    '<w:r><w:rPr><w:noProof/></w:rPr><w:t xml:space="preserve"> </w:t></w:r>' +
    '<w:r w:rsidRPr="00B12345"><w:rPr><w:noProof/></w:rPr><w:t>(Lee, 2024)</w:t></w:r>'
  const body = p(run('Tides rise') + field('CITATION Lee24 \\l 1033', result) + run(' each day'))

  it('its paragraph is written as it was when nothing in it changed', async () => {
    expect(saved(await editAndSave(body, () => {})).xml).toContain(body)
  })

  it('stays one field when its paragraph is edited', async () => {
    const { xml } = saved(
      await editAndSave(body, (editor) => {
        editor.commands.insertContentAt(after(editor, 'Tides'), '!')
      }),
    )
    expect(fields(xml)).toEqual(fields(body))
    expect(textOf(xml)).toBe('Tides! rise CITATION Lee24 \\l 1033  (Lee, 2024) each day')
  })
})

it('two mail-merge rules side by side stay two when their paragraph is edited', async () => {
  const body = p(run('Lead') + field('NEXT') + field('NEXT') + run(' end'))
  const { xml } = saved(
    await editAndSave(body, (editor) => {
      editor.commands.insertContentAt(after(editor, 'Lead'), '!')
    }),
  )
  expect(fields(xml)).toEqual(fields(body))
})

describe('a field without a result', () => {
  const simple = (instr: string) => `<w:fldSimple w:instr=" ${instr} "/>`
  it.each([
    ['a MERGEFIELD', field('MERGEFIELD Name')],
    ['a MERGEFIELD with a separate', field('MERGEFIELD "First Name"', '<w:r/>')],
    ['a simple MERGEFIELD', simple('MERGEFIELD Name')],
    ['a REF', field('REF Target \\h')],
    ['a simple REF', simple('REF Target')],
    ['a DATE', field('DATE')],
    ['a simple PAGE', simple('PAGE')],
    ['a CITATION', field('CITATION Lee24 \\l 1033')],
  ])('%s gets none when its paragraph is edited', async (_name, inner) => {
    const { xml } = saved(
      await editAndSave(p(run('Lead') + inner + run('end')), (editor) => {
        editor.commands.insertContentAt(after(editor, 'Lead'), '!')
      }),
    )
    expect([...xml.matchAll(/<w:t[ >][^<]*</g)].map((m) => m[0].replace(/<[^>]*>|</g, ''))).toEqual(
      ['Lead!', 'end'],
    )
    expect(xml).toContain(/MERGEFIELD|REF|DATE|PAGE|CITATION/.exec(inner)![0])
  })

  it('text typed at its placeholder is all that is written', async () => {
    const { xml } = saved(
      await editAndSave(p(field('MERGEFIELD Name') + run('end')), (editor) => {
        const at = after(editor, '«Name»')
        editor.view.dispatch(editor.state.tr.insertText('Ann', at))
      }),
    )
    expect(xml).toContain('Ann')
    expect(xml).not.toContain('«')
  })
})

it('a font for the high ANSI range alone stays when its paragraph is edited', async () => {
  const fonts = '<w:rFonts w:hAnsi="Georgia"/>'
  const body = p(`<w:r><w:rPr>${fonts}</w:rPr><w:t>Lead</w:t></w:r>`)
  const { xml } = saved(
    await editAndSave(body, (editor) => {
      editor.commands.insertContentAt(after(editor, 'Lead'), '!')
    }),
  )
  expect(xml).toContain(fonts)
})

describe('a content control inserted with Track Changes', () => {
  const by = 'w:author="Ann" w:date="2026-01-01T00:00:00Z"'
  const range = (type: string, id: number) => `<w:customXmlInsRange${type} w:id="${id}" ${by}/>`
  const line = (id: number, text: string) =>
    `<w:p><w:pPr><w:rPr><w:ins w:id="${id}" ${by}/></w:rPr></w:pPr>` +
    `<w:ins w:id="${id + 1}" ${by}>${run(text)}</w:ins></w:p>`
  const body =
    `${range('Start', 30)}<w:sdt><w:sdtPr><w:id w:val="123"/></w:sdtPr><w:sdtContent>` +
    `${range('End', 30)}${line(11, 'first')}${line(21, 'second')}${range('Start', 31)}` +
    `</w:sdtContent></w:sdt>${range('End', 31)}${p(run('end'))}`
  // the runs aside: text typed without tracking stands outside Ann's insertion
  const tags = (xml: string) =>
    [...xml.matchAll(/<(\/?[\w:]+)[^>]*?(\/?)>/g)]
      .map((m) => m[1]! + m[2]!)
      .filter((tag) => !/^\/?w:(?:r|t|ins)$/.test(tag))

  it.each(['first', 'second'])('keeps its markup when its %s paragraph is edited', async (text) => {
    const { xml } = saved(
      await editAndSave(body, (editor) => {
        editor.commands.insertContentAt(after(editor, text), '!')
      }),
    )
    expect(textOf(xml)).toBe('firstsecondend'.replace(text, `${text}!`))
    expect(tags(xml.replace('<w:body>', ''))).toEqual(tags(body))
  })
})

describe('inline custom XML', () => {
  const wrapped =
    '<w:customXml w:uri="urn:x" w:element="city"><w:customXmlPr><w:attr w:name="n" w:val="v"/></w:customXmlPr>' +
    `${run('Paris')}<w:customXml w:element="in">${run(' now')}</w:customXml></w:customXml>`

  it('its text reaches the editor and survives an edit of the paragraph', async () => {
    const { xml } = saved(
      await editAndSave(p(run('Lead ') + wrapped + run(' end')), (editor) => {
        expect(editor.state.doc.textContent).toBe('Lead Paris now end')
        editor.commands.insertContentAt(after(editor, 'Lead'), '!')
      }),
    )
    expect(textOf(xml)).toBe('Lead! Paris now end')
  })

  it('its text in a table cell survives an edit of the cell', async () => {
    const table =
      '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>' +
      `<w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(run('Lead ') + wrapped)}</w:tc></w:tr></w:tbl>`
    const { xml } = saved(
      await editAndSave(table + p(run('x')), (editor) => {
        editor.commands.insertContentAt(after(editor, 'Lead'), '!')
      }),
    )
    expect(textOf(xml)).toBe('Lead! Paris nowx')
  })
})
