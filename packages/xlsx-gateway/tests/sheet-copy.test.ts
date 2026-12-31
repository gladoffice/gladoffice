// SPDX-License-Identifier: Apache-2.0
// A copied sheet reads its own cells, finds its parts in any letter case, and one that cannot
// be copied says so before the copy (docs/spec/editors/spreadsheet.md, duplicated sheets).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseRange } from '../src/domain/cell-address'
import { applyCellEditsToXlsx } from '../src/gateway/xlsx-gateway'
import { sheetCopyProblems } from '../src/glad/sheet-copy'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'
const XM = 'http://schemas.microsoft.com/office/excel/2006/main'

const rels = (...targets: (readonly [kind: string, target: string])[]) =>
  `<Relationships xmlns="${PACKAGE}/relationships">` +
  targets
    .map(
      ([kind, to], n) => `<Relationship Id="rId${n + 1}" Type="${OFFICE}/${kind}" Target="${to}"/>`,
    )
    .join('') +
  '</Relationships>'

const CHART =
  '<c:chartSpace xmlns:c="urn:c" xmlns:c15="urn:c15"><c:f>Data!$A$1:$A$2</c:f>' +
  '<c15:fullRef><c15:sqref>Data!$A$1:$A$4</c15:sqref></c15:fullRef></c:chartSpace>'
const DRAWING =
  `<xdr:wsDr xmlns:xdr="urn:xdr" xmlns:c="urn:c" xmlns:r="${OFFICE}">` +
  '<xdr:sp textlink="Data!$A$1"/><xdr:sp textlink="Other!$A$1"/><xdr:sp textlink="$A$2"/>' +
  '<c:chart r:id="rId1"/></xdr:wsDr>'
const SPARKLINES =
  `<extLst><ext xmlns:x14="${X14}" uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}">` +
  `<x14:sparklineGroups xmlns:xm="${XM}"><x14:sparklineGroup markers="1" xmlns:xr2="http://schemas.microsoft.com/office/spreadsheetml/2015/revision2" xr2:uid="{00000000-0003-0000-0000-000001000000}"><x14:colorSeries rgb="FF112233"/><x14:sparklines><x14:sparkline>` +
  '<xm:f>Data!A1:A2</xm:f><xm:sqref>C1</xm:sqref></x14:sparkline></x14:sparklines>' +
  '</x14:sparklineGroup></x14:sparklineGroups></ext></extLst>'

async function workbook(parts: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip()
  const all: Record<string, string> = {
    '[Content_Types].xml':
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="xml" ContentType="application/xml"/>` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>',
    '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml':
      `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/>` +
      '<sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rels(
      ['worksheet', 'worksheets/Sheet1.xml'],
      ['worksheet', 'worksheets/Sheet2.xml'],
    ),
    'xl/worksheets/Sheet1.xml':
      `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData><row r="1"><c r="A1"><v>1</v></c>` +
      `<c r="B1"><f>Data!A1</f><v>1</v></c></row></sheetData><drawing r:id="rId1"/>${SPARKLINES}</worksheet>`,
    'xl/worksheets/Sheet2.xml': `<worksheet xmlns="${MAIN}"><sheetData/></worksheet>`,
    'xl/drawings/drawing1.xml': DRAWING,
    'xl/drawings/_rels/drawing1.xml.rels': rels(['chart', '../charts/chart1.xml']),
    'xl/charts/chart1.xml': CHART,
    ...parts,
  }
  for (const [path, xml] of Object.entries(all)) zip.file(path, xml)
  return zip.generateAsync({ type: 'nodebuffer' })
}

const copyData = (file: Buffer) =>
  applyCellEditsToXlsx(file, [], [], [], {
    renames: [],
    additions: [{ name: 'Copy', sourceSheetName: 'Data' }],
    removals: [],
    order: ['Data', 'Other', 'Copy'],
  })

const DRAWING_RELS = {
  'xl/worksheets/_rels/Sheet1.xml.rels': rels(['drawing', '../drawings/drawing1.xml']),
}

describe('a copied sheet', () => {
  it('copying a table leaves a longer accented name alone, and the print area names the copy', async () => {
    const file = await workbook({
      'xl/workbook.xml':
        `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/>` +
        '<sheet name="Other" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Prix[#All]</definedName><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">SUM(Prix:Other!$A$1)</definedName><definedName name="PrixÉté">2</definedName></definedNames></workbook>',
      'xl/worksheets/Sheet1.xml':
        `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Cost</t></is></c>` +
        '<c r="B1"><f>SUM(Prix[Cost])*PrixÉté</f></c></row><row r="2"><c r="A2"><v>5</v></c></row></sheetData>' +
        '<tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>',
      'xl/worksheets/_rels/Sheet1.xml.rels': rels(['table', '../tables/table1.xml']),
      'xl/tables/table1.xml': `<table xmlns="${MAIN}" id="1" name="Prix" displayName="Prix" ref="A1:A2"><tableColumns count="1"><tableColumn id="1" name="Cost"/></tableColumns></table>`,
    })
    const saved = await copyData(file)
    const zip = await JSZip.loadAsync(saved.buffer)
    const copy = saved.addedEntries.find((path) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(path))!
    expect(await zip.file(copy)!.async('text')).toContain('<f>SUM(Prix_2[Cost])*PrixÉté</f>')
    const names = await zip.file('xl/workbook.xml')!.async('text')
    expect(names).toContain('localSheetId="0">Prix[#All]<')
    expect(names).toContain('localSheetId="2">Prix_2[#All]<')
    // the first sheet of a range of sheets is no table
    expect(names).not.toContain('Prix_2:')
  })

  it("the save moves a copied sheet's sparkline and preserves group settings", async () => {
    const saved = await copyData(await workbook(DRAWING_RELS))
    const op = {
      kind: 'move-range',
      from: parseRange('C1'),
      to: parseRange('B2'),
      toSheet: 'Other',
    } as const
    const result = await applyCellEditsToXlsx(saved.buffer, [], [{ sheetName: 'Copy', ops: [op] }])
    const zip = await JSZip.loadAsync(result.buffer)
    const source = saved.addedEntries.find((path) => path.startsWith('xl/worksheets/'))!
    expect(await zip.file(source)!.async('text')).not.toContain('<x14:sparklineGroup')
    const other = await zip.file('xl/worksheets/Sheet2.xml')!.async('text')
    expect(other).toContain('<extLst><ext ')
    expect(other).toMatch(/<x14:sparklineGroup markers="1"[^>]*><x14:colorSeries rgb="FF112233"\/>/)
    expect(other).not.toContain('xr2:uid')
    expect(other).toContain('<xm:f>Copy!A1:A2</xm:f><xm:sqref>B2</xm:sqref>')
  })

  it('draws its sparklines, linked text boxes and filtered charts from its own cells', async () => {
    const saved = await copyData(await workbook(DRAWING_RELS))
    const zip = await JSZip.loadAsync(saved.buffer)
    const added = async (kind: string) => {
      const path = saved.addedEntries.find((entry) => entry.startsWith(`xl/${kind}/`))
      return zip.file(path!.replace('_rels/', '').replace('.rels', ''))!.async('text')
    }
    const sheet = await added('worksheets')
    expect(sheet).toContain('<xm:f>Copy!A1:A2</xm:f>')
    // a formula that names its own sheet keeps the name it was written with
    expect(sheet).toContain('<f>Data!A1</f>')
    expect(await added('drawings')).toContain(
      '<xdr:sp textlink="Copy!$A$1"/><xdr:sp textlink="Other!$A$1"/><xdr:sp textlink="$A$2"/>',
    )
    expect(await added('charts')).toContain('<c15:sqref>Copy!$A$1:$A$4</c15:sqref>')
  })

  it('finds its relationships part in any letter case', async () => {
    const saved = await copyData(
      await workbook({
        'xl/worksheets/_rels/sheet1.xml.rels': rels(['drawing', '../drawings/Drawing1.xml']),
      }),
    )
    expect(saved.addedEntries.some((path) => path.startsWith('xl/charts/'))).toBe(true)
    expect(saved.addedEntries.some((path) => path.startsWith('xl/worksheets/_rels/'))).toBe(true)
  })

  it('is refused when its relationships part is missing', async () => {
    await expect(copyData(await workbook({}))).rejects.toThrow('relationships part is missing')
  })
})

describe('sheetCopyProblems', () => {
  const problems = async (file: Buffer) => {
    const zip = await JSZip.loadAsync(file)
    return sheetCopyProblems({
      paths: async () => Object.keys(zip.files),
      readText: async (path) => zip.file(path)!.async('text'),
    })
  }

  it('gives, before the copy, the reason the save refuses it with', async () => {
    const query = {
      'xl/tables/_rels/table1.xml.rels': rels(['queryTable', '../queryTables/queryTable1.xml']),
    }
    for (const [kind, target, parts] of [
      ['slicer', '../slicers/slicer1.xml', {}],
      ['ctrlProp', '../ctrlProps/ctrlProp1.xml', {}],
      ['table', '../tables/table1.xml', query],
    ] as const) {
      const file = await workbook({
        'xl/worksheets/_rels/Sheet1.xml.rels': rels([kind, target]),
        'xl/tables/table1.xml': `<table xmlns="${MAIN}" id="1" name="T" displayName="T" ref="A1:A2"/>`,
        ...parts,
      })
      const found = await problems(file)
      expect([...found.keys()]).toEqual(['Data'])
      await expect(copyData(file)).rejects.toThrow(found.get('Data'))
    }
    expect(await problems(await workbook(DRAWING_RELS))).toEqual(new Map())
  })
})
