// SPDX-License-Identifier: Apache-2.0
// docs/format/gladsheet.md, Styles: XML the codec carries without modelling (a raw sheet, a pivot
// table) names cell formats and number formats by index; export rebuilds those tables, so the
// indexes are kept pointing at the same formats.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { dec } from '@gladoffice/gladformat'
import { checkGladsheet, gladsheetToXlsx, xlsxToGladsheet } from '../src/index'
import { xlsxOf } from './book'

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'

/** sheet 1 modelled (A1 bold, style 1); sheet 2 a macrosheet that rides verbatim */
function withMacrosheet(macroCells: string, cols = ''): Uint8Array {
  const x = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: { v: 'Head', s: 1 } } }] }))
  const edit = (p: string, f: (s: string) => string) => (x[p] = strToU8(f(strFromU8(x[p]!))))
  edit('xl/workbook.xml', (s) =>
    s.replace('</sheets>', '<sheet name="Macro1" sheetId="2" r:id="rId7"/></sheets>'),
  )
  edit('xl/_rels/workbook.xml.rels', (s) =>
    s.replace(
      '</Relationships>',
      '<Relationship Id="rId7" Type="http://schemas.microsoft.com/office/2006/relationships/xlMacrosheet" Target="macrosheets/sheet1.xml"/></Relationships>',
    ),
  )
  edit('[Content_Types].xml', (s) =>
    s.replace(
      '</Types>',
      '<Override PartName="/xl/macrosheets/sheet1.xml" ContentType="application/vnd.ms-excel.macrosheet+xml"/></Types>',
    ),
  )
  x['xl/macrosheets/sheet1.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xm:macrosheet xmlns="${MAIN_NS}" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">${cols}<sheetData><row r="1">${macroCells}</row></sheetData></xm:macrosheet>`,
  )
  return zipSync(x)
}

/** cellXfs index -> its number format code (or built-in id) in an exported styles.xml */
function formatsOf(styles: string): { xfs: string[]; codes: Map<string, string> } {
  const codes = new Map<string, string>()
  for (const m of styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g))
    codes.set(m[1]!, m[2]!)
  const cellXfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(styles)![1]!
  const xfs = [...cellXfs.matchAll(/<xf [^>]*numFmtId="(\d+)"/g)].map(
    (m) => codes.get(m[1]!) ?? m[1]!,
  )
  return { xfs, codes }
}

describe('formats named by index in carried XML', () => {
  it('a raw sheet keeps the formats its cells, rows and columns name', () => {
    // style 2 (#,##0.00) is used only by the macrosheet: the modelled sheets alone drop it
    const x = withMacrosheet(
      '<c r="A1" s="2"><v>1234.5</v></c>',
      '<cols><col min="2" max="2" width="9" style="2"/></cols>',
    )
    const files = xlsxToGladsheet(x)
    const raw = [...files].find(([k, v]) => k.startsWith('sheets/') && dec(v).includes('#raw'))!
    expect(dec(raw[1])).toMatch(/s=\\"~[0-9a-f]{6,}\\"/)
    expect(checkGladsheet(files).filter((i) => i.severity === 'error')).toEqual([])
    const back = unzipSync(gladsheetToXlsx(files))
    const { xfs } = formatsOf(strFromU8(back['xl/styles.xml']!))
    const macro = strFromU8(back['xl/macrosheets/sheet1.xml']!)
    const cell = Number(/<c r="A1" s="(\d+)"/.exec(macro)![1])
    const col = Number(/<col [^>]*style="(\d+)"/.exec(macro)![1])
    expect(xfs[cell]).toBe('#,##0.00')
    expect(xfs[col]).toBe('#,##0.00')
    // and a second round trip writes the same files
    expect(xlsxToGladsheet(gladsheetToXlsx(files))).toEqual(files)
  })

  it("a pivot table's custom number format keeps its id and its code", () => {
    const x = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: { v: 2.5, s: 2 } } }] }))
    // 165 is named only by the pivot table; 164 by the cells as well
    x['xl/styles.xml'] = strToU8(
      strFromU8(x['xl/styles.xml']!).replace(
        '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/>',
        () =>
          '<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="&quot;$&quot;#,##0"/>',
      ),
    )
    x['xl/pivotTables/pivotTable1.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><pivotTableDefinition xmlns="${MAIN_NS}" name="P" cacheId="1" dataCaption="Values"><location ref="A3:B5" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/><dataFields count="2"><dataField name="Sum" fld="1" baseField="0" baseItem="0" numFmtId="165"/><dataField name="Avg" fld="2" baseField="0" baseItem="0" numFmtId="164"/></dataFields></pivotTableDefinition>`,
    )
    const files = xlsxToGladsheet(zipSync(x))
    const back = unzipSync(gladsheetToXlsx(files))
    const { xfs, codes } = formatsOf(strFromU8(back['xl/styles.xml']!))
    expect(codes.get('165')).toBe('&quot;$&quot;#,##0')
    expect(codes.get('164')).toBe('#,##0.00')
    expect(xfs).toContain('#,##0.00')
    expect(strFromU8(back['xl/pivotTables/pivotTable1.xml']!)).toContain('numFmtId="165"')
    expect(xlsxToGladsheet(gladsheetToXlsx(files))).toEqual(files)
  })

  it('a new cell format does not take an id a pivot table holds', () => {
    const x = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: { v: 2.5, s: 2 } } }] }))
    // the pivot holds 164, which no cell uses; the cells' format (165) is numbered after it
    x['xl/styles.xml'] = strToU8(
      strFromU8(x['xl/styles.xml']!)
        .replace(
          '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/>',
          '<numFmts count="2"><numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="0.000"/>',
        )
        .replace('<xf numFmtId="164"', '<xf numFmtId="165"'),
    )
    x['xl/pivotTables/pivotTable1.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><pivotTableDefinition xmlns="${MAIN_NS}" name="P" cacheId="1" dataCaption="Values"><location ref="A3:B5" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/><dataFields count="1"><dataField name="Sum" fld="1" baseField="0" baseItem="0" numFmtId="164"/></dataFields></pivotTableDefinition>`,
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(x))))
    const { xfs, codes } = formatsOf(strFromU8(back['xl/styles.xml']!))
    expect(codes.get('164')).toBe('0.0%')
    const cell = Number(
      /<c r="A1" s="(\d+)"/.exec(strFromU8(back['xl/worksheets/sheet1.xml']!))![1],
    )
    expect(xfs[cell]).toBe('0.000')
  })
})
