// SPDX-License-Identifier: Apache-2.0
// A tracked format change (w:pPrChange, w:rPrChange, w:tblPrChange, w:trPrChange,
// w:sectPrChange) holds an older copy of its own parent element: a writer must neither stop
// at that copy's closing tag nor write into it.
import { XMLValidator } from 'fast-xml-parser'
import { describe, expect, it } from 'vitest'
import { patchImageParagraphXml, patchTextboxParas } from '../src/generate'
import { generateTableModelXml, parseDocx } from '../src/index'
import { applyPageNumType, applySectionSettings, applyTitlePg } from '../src/section'
import type { SectionSettings } from '../src/types'
import { buildDocx } from './helpers/build-docx'

const change = (tag: string, old: string) =>
  `<w:${tag}Change w:id="6" w:author="B"><w:${tag}>${old}</w:${tag}></w:${tag}Change>`
const valid = (xml: string) => expect(XMLValidator.validate(`<z>${xml}</z>`), xml).toBe(true)

describe('properties with a tracked format change', () => {
  it('a text box paragraph keeps its tracked format change when its text is edited', () => {
    const tracked = change('pPr', '<w:jc w:val="left"/>')
    const box = `<w:p><w:r><w:pict><v:textbox><w:txbxContent><w:p><w:pPr><w:jc w:val="center"/>${tracked}</w:pPr><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></v:textbox></w:pict></w:r></w:p>`
    const text = patchTextboxParas(box, { byIndex: [[{ runs: [{ text: 'Boxes' }] }]] })
    valid(text)
    expect(text).toContain(`<w:pPr><w:jc w:val="center"/>${tracked}</w:pPr>`)
    expect(text).toContain('Boxes')
    const right = patchTextboxParas(box, {
      byIndex: [[{ runs: [{ text: 'Box' }], align: 'right' }]],
    })
    valid(right)
    expect(right).toContain(`<w:pPr><w:jc w:val="right"/>${tracked}</w:pPr>`)
  })

  it('a picture paragraph takes a new alignment beside its tracked one', () => {
    const tracked = change('pPr', '<w:jc w:val="center"/>')
    const picture = '<w:r><w:drawing><wp:inline/></w:drawing></w:r>'
    const xml = (jc: string) => `<w:p><w:pPr>${jc}${tracked}</w:pPr>${picture}</w:p>`
    expect(patchImageParagraphXml(xml(''), { align: 'right' })).toBe(xml('<w:jc w:val="right"/>'))
    expect(patchImageParagraphXml(xml('<w:jc w:val="right"/>'), { align: 'left' })).toBe(
      xml('<w:jc w:val="left"/>'),
    )
  })

  it('a table written again keeps its tracked table and row changes', async () => {
    const tblChange = change('tblPr', '<w:tblW w:w="0" w:type="auto"/>')
    const trChange = change('trPr', '<w:trHeight w:val="300"/>')
    const xml =
      `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${tblChange}</w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>` +
      `<w:tr><w:trPr>${trChange}</w:trPr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`
    const { table } = (await parseDocx(await buildDocx({ bodyXml: xml }))).blocks[0]!
    const out = generateTableModelXml(
      { ...table!, repeatHeaderRows: [true], rowHeightsTwips: [500] },
      xml,
    )
    valid(out)
    expect(out).toContain(`${tblChange}</w:tblPr>`)
    expect(out).toMatch(/<w:trPr><w:tblHeader\/><w:trHeight w:val="500"[^>]*\/><w:trPrChange/)
    expect(out).toContain(`${trChange}</w:trPr>`)
  })

  it('page setup is written into the section, not into its tracked older copy', () => {
    const tracked = change(
      'sectPr',
      '<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1" w:right="1" w:bottom="1" w:left="1"/><w:pgNumType w:start="4"/><w:titlePg/>',
    )
    const sect = `<w:sectPr>${tracked}</w:sectPr>`
    const settings = {
      pageWidth: 11906,
      pageHeight: 16838,
      orientation: 'portrait',
      marginTop: 2000,
      marginRight: 1440,
      marginBottom: 1440,
      marginLeft: 1440,
      columns: 2,
      bidi: true,
    } as SectionSettings
    for (const out of [
      applySectionSettings(sect, settings),
      applyTitlePg(sect, true),
      applyTitlePg(sect, false),
      applyPageNumType(sect, 'lowerRoman', 2),
    ]) {
      valid(out)
      expect(out.endsWith(`${tracked}</w:sectPr>`), out).toBe(true)
    }
    const empty = '<w:sectPrChange w:id="9" w:author="B"/>'
    expect(applyTitlePg(`<w:sectPr>${empty}</w:sectPr>`, true)).toBe(
      `<w:sectPr><w:titlePg/>${empty}</w:sectPr>`,
    )
    const live = applySectionSettings(sect, settings).split(tracked)[0]!
    expect(live).toMatch(/<w:pgSz w:w="11906".*<w:pgMar w:top="2000".*<w:cols.*<w:bidi\/>$/)
  })

  it('a field whose result has a tracked format change is read whole', async () => {
    const rPr = `<w:rPr><w:b/>${change('rPr', '<w:i/>')}</w:rPr>`
    const run = (inner: string) => `<w:r>${rPr}${inner}</w:r>`
    const field = (instr: string) =>
      run('<w:fldChar w:fldCharType="begin"/>') +
      run(`<w:instrText>${instr}</w:instrText>`) +
      run('<w:fldChar w:fldCharType="end"/>')
    const doc = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${field(' SYMBOL 65 \\f Arial ')}<w:r><w:t xml:space="preserve"> then</w:t></w:r></w:p>`,
      }),
    )
    const { runs, left } = doc.blocks[0]!.fieldDisplay!
    expect(left).toBe('A then')
    expect(runs?.map((r) => [r.text, !!r.bold])).toEqual([
      ['A', true],
      [' then', false],
    ])
  })
})
