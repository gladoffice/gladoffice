// SPDX-License-Identifier: Apache-2.0
// Which text Word marks w:rtl (docs/spec/docs-direction-controls-ui.md, Runs by script).
import { describe, expect, it } from 'vitest'
import { runSides, withRunSides } from '../src/index'
import { buildNotesXml } from '../src/notes'

/** the text with its right-to-left characters as dots */
const ltr = (text: string, bidi = true) =>
  [...runSides(text, bidi)].map((side, i) => (side === 'l' ? text[i] : '·')).join('')

describe('runSides', () => {
  it.each([
    ['אב ABC Ltd. ג', '···ABC Ltd···'],
    ['אב ABC 15, 3 ג', '···ABC 15, 3··'],
    ['אב 1500 ABC ג', '········ABC··'],
    ['אב 5kg ג', '···5kg··'],
    ['אב (ABC) ג', '····ABC···'],
    ['אב ABC (DEF) ג', '···ABC (DEF)··'],
    ['אב ABC (DEF ג) ד', '···ABC··DEF·····'],
    ['אב (ABC) DEF', '····ABC··DEF'],
    ['אב ABC 50% ג', '···ABC 50%··'],
    ['אב ABC.\nDEF ג', '···ABC··DEF··'],
    ['ملف الـPDF هنا', '·······PDF····'],
    ['بـ ABC', '···ABC'],
    ['محـــمد', '·······'],
    ['ABC 12.', 'ABC 12.'],
    ['12.', '12.'],
  ])('in a right-to-left paragraph %j', (text, sides) => {
    expect(ltr(text)).toBe(sides)
  })

  it.each([
    ['ABC אב גד, DEF', 'ABC ·····, DEF'],
    ['ABC אב 12 DEF', 'ABC ····· DEF'],
    ['ABC (אב) DEF', 'ABC (··) DEF'],
    ['ABC שָׁלוֹם.', 'ABC ·······.'],
  ])('in a left-to-right paragraph %j', (text, sides) => {
    expect(ltr(text, false)).toBe(sides)
  })

  it('cuts runs where the side changes and keeps their format and a field whole', () => {
    const runs = [
      { text: 'אב AB', bold: true },
      { text: '1 Dec אב', instrField: 'DATE' },
    ]
    expect(withRunSides(runs, true)).toEqual([
      { text: 'אב ', bold: true, rtl: true, cs: true },
      { text: 'AB', bold: true },
      { text: '1 Dec אב', instrField: 'DATE', rtl: true, cs: true },
    ])
  })
})

it('a new note is written with its direction and its right-to-left runs', () => {
  const xml = buildNotesXml('footnote', [{ id: '1', text: 'ראו ABC.\nPlain' }], null)
  expect(xml).toContain('<w:p><w:pPr><w:bidi/></w:pPr><w:r>')
  expect(xml).toContain(
    '<w:r><w:rPr><w:rtl/></w:rPr><w:t xml:space="preserve">ראו </w:t></w:r>' +
      '<w:r><w:t xml:space="preserve">ABC</w:t></w:r>' +
      '<w:r><w:rPr><w:rtl/></w:rPr><w:t xml:space="preserve">.</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t xml:space="preserve">Plain</w:t></w:r></w:p>',
  )
})
