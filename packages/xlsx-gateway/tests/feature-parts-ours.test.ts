// SPDX-License-Identifier: Apache-2.0
// Each place of the feature writers in src/gateway (page setup, filter, formats, validation, notes,
// drawings, pivots, spilled formulas) where ours runs instead of upstream's (UPSTREAM.md): an update
// that loses one fails here.
import { describe, expect, it } from 'vitest'

import { spillsDynamicArray } from '../src/gateway/future-functions'
import { applyCfRules } from '../src/gateway/xlsx-cf'
import {
  appendRelationship,
  buildChartXml,
  ensureSheetDrawing,
  registerContentTypeDefault,
  registerContentTypeOverride,
} from '../src/gateway/xlsx-drawing-add'
import { applyDvRules } from '../src/gateway/xlsx-dv'
import { applyFilterState } from '../src/gateway/xlsx-filter'
import { applySheetNotes, COMMENTS_REL_TYPE, relTarget } from '../src/gateway/xlsx-notes'
import { applyPageSetupState, applyPrintAreas } from '../src/gateway/xlsx-page-setup'
import { addWorkbookPivotCache, applyPivotAdditions } from '../src/gateway/xlsx-pivot-add'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types'

/** a format whose rule holds an extLst, which upstream's anchors take for the sheet's own */
const FORMAT =
  '<conditionalFormatting sqref="B1:B3"><cfRule type="dataBar" priority="1"><dataBar/>' +
  '<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"/></extLst></cfRule></conditionalFormatting>'
const sheet = (inner = `<sheetData/>${FORMAT}`) =>
  `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}">${inner}</worksheet>`
const area = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 0 }
const WORKBOOK =
  `<x:workbook xmlns:x="${MAIN}" xmlns:r="${OFFICE}"><x:sheets>` +
  `<x:sheet name='Data' sheetId='1' r:id='rId1'/></x:sheets><x:definedNames>` +
  `<x:definedName name='_xlnm.Print_Titles' localSheetId='0'>Data!$A:$B</x:definedName>` +
  `</x:definedNames><x:pivotCaches><x:pivotCache cacheId='6' r:id='rId5'/></x:pivotCaches></x:workbook>`

function pack(entries: Record<string, string>) {
  const files = new Map(Object.entries(entries))
  return {
    files,
    paths: async () => [...files.keys()],
    has: async (path: string) => files.has(path),
    readText: async (path: string) => {
      const text = files.get(path)
      if (text === undefined) throw new Error(`missing part: ${path}`)
      return text
    },
    write: (path: string, text: string) => void files.set(path, text),
    add: (path: string, text: string) => void files.set(path, text),
    addBinary: (path: string) => void files.set(path, ''),
    remove: (path: string) => void files.delete(path),
  }
}
const types = (inner = '') => `<t:Types xmlns:t="${TYPES}">${inner}</t:Types>`
const rels = (inner = '') => `<p:Relationships xmlns:p="${RELS}">${inner}</p:Relationships>`

describe('the sheet', () => {
  it('a page setting goes after the formats', () => {
    const xml = applyPageSetupState(sheet(), { sheetName: 'Data', orientation: 'landscape' })
    expect(xml).toContain('</conditionalFormatting><pageSetup ')
  })

  it('print names are read and written with any prefix and quote', () => {
    const xml = applyPrintAreas(WORKBOOK, [{ sheetName: 'Data', printTitles: '1:1' }])
    expect(xml.match(/Print_Titles/g)).toHaveLength(1)
    expect(xml).toMatch(/<x:definedName [^>]*>'Data'!\$A:\$B,'Data'!\$1:\$1</)
  })

  it('a filter goes after sheetCalcPr and hides rows that carry no number', () => {
    const xml = applyFilterState(sheet('<sheetData><row/><row/><row/></sheetData><sheetCalcPr/>'), {
      sheetName: 'Data',
      filter: { range: area, columns: [] },
      hiddenRows: [1],
      visibilityRange: area,
    })
    expect(xml).toContain('<sheetCalcPr/><autoFilter ')
    expect(xml).toContain('<row/><row hidden="1"/><row/>')
  })

  it('new formats stand beside the ones of the file, their line breaks as references', () => {
    const value = { type: 'formula', value: '=A1&"\t"' }
    const xml = applyCfRules(
      sheet(`<sheetData/>${FORMAT.replace(/<extLst>.*<\/extLst>/, '')}`),
      [
        { type: 'highlightCell', subType: 'formula', value: '=A1="\r"', style: {} },
        {
          type: 'colorScale',
          config: [
            { index: 0, color: '#ffffff', value },
            { index: 1, color: '#ff0000', value: { type: 'max' } },
          ],
        },
      ].map((rule) => ({ ranges: [area], stopIfTrue: false, rule })),
      { internDxf: () => 0 },
    )
    expect(xml).toContain('sqref="B1:B3"')
    expect(xml).toContain('<formula>A1="&#13;"</formula>')
    expect(xml).toContain('&#9;')
  })

  it('a validation goes after the formats, its line breaks as references', () => {
    const rule = { type: 'custom', formula1: '=A1="\r"', prompt: 'a\rb', showInputMessage: true }
    const xml = applyDvRules(sheet(), [{ ranges: [area], rule }])
    expect(xml).toContain('</conditionalFormatting><dataValidations ')
    expect(xml).toContain('<formula1>A1="&#13;"</formula1>')
    expect(xml).toContain('prompt="a&#13;b"')
  })
})

describe('notes', () => {
  const note = { row: 0, column: 0, author: 'Ada', text: 'x' }

  it('are added to a sheet at the root of a package with prefixes', async () => {
    const pkg = pack({
      'sheet1.xml': sheet(),
      '_rels/sheet1.xml.rels': rels(),
      '[Content_Types].xml': types(`<t:Default Extension='vml' ContentType='v'/>`),
    })
    await applySheetNotes(pkg, 'sheet1.xml', [note], new Set())
    expect(pkg.files.get('sheet1.xml')).toContain('</conditionalFormatting><legacyDrawing ')
    expect(pkg.files.get('_rels/sheet1.xml.rels')).toMatch(/<p:Relationship [^>]*comments1\.xml/)
    const written = pkg.files.get('[Content_Types].xml')!
    expect(written).toMatch(/<t:Override [^>]*comments1\.xml/)
    expect(written.match(/<\w+:Default /g)).toHaveLength(1)
  })

  it('the type of their drawings is found in either quote', async () => {
    const pkg = pack({
      'xl/worksheets/sheet1.xml': sheet(),
      '[Content_Types].xml': `<Types xmlns="${TYPES}"><Default Extension='vml' ContentType='v'/></Types>`,
    })
    await applySheetNotes(pkg, 'xl/worksheets/sheet1.xml', [note], new Set())
    expect(pkg.files.get('[Content_Types].xml')!.match(/<Default /g)).toHaveLength(1)
  })

  it('are found and removed in a strict package', async () => {
    const type = 'http://purl.oclc.org/ooxml/officeDocument/relationships/comments'
    const own = rels(`<p:Relationship Id='rId1' Type='${type}' Target='../comments1.xml'/>`)
    expect(relTarget(own, COMMENTS_REL_TYPE)).toBe('../comments1.xml')
    const pkg = pack({
      'xl/worksheets/sheet1.xml': sheet(),
      'xl/worksheets/_rels/sheet1.xml.rels': own,
      'xl/comments1.xml': `<comments xmlns="${MAIN}"><authors/><commentList/></comments>`,
      '[Content_Types].xml': types(`<t:Override PartName='/xl/comments1.xml' ContentType='c'/>`),
    })
    await applySheetNotes(pkg, 'xl/worksheets/sheet1.xml', [], new Set())
    expect(pkg.files.get('xl/worksheets/_rels/sheet1.xml.rels')).not.toContain('comments')
    expect(pkg.files.get('[Content_Types].xml')).not.toContain('comments')
  })
})

describe('drawings and pivots', () => {
  it('a drawing goes after the formats, its parts named with the prefixes of the file', async () => {
    const pkg = pack({
      'xl/worksheets/sheet1.xml': sheet(),
      'xl/worksheets/_rels/sheet1.xml.rels': rels(),
      '[Content_Types].xml': types(`<t:Default Extension='png' ContentType='image/png'/>`),
    })
    const { path } = await ensureSheetDrawing(pkg, 'xl/worksheets/sheet1.xml', new Set())
    expect(pkg.files.get('xl/worksheets/sheet1.xml')).toContain('</conditionalFormatting><drawing ')
    expect(await ensureSheetDrawing(pkg, 'xl/worksheets/sheet1.xml', new Set())).toEqual({ path })
    await registerContentTypeDefault(pkg, 'png', 'image/png', new Set())
    await registerContentTypeOverride(pkg, 'xl/a.xml', 'a', new Set())
    await appendRelationship(pkg, 'xl/worksheets/_rels/sheet1.xml.rels', 'a', 'a.xml')
    const written = pkg.files.get('[Content_Types].xml')!
    expect(written.match(/<\w*:?Default /g)).toHaveLength(1)
    expect(written).toMatch(/<t:Override [^>]*a\.xml/)
    expect(pkg.files.get('xl/worksheets/_rels/sheet1.xml.rels')).toMatch(
      /<p:Relationship [^>]*Target="a\.xml"/,
    )
  })

  it('a drawing named by a prefixed relationship is found', async () => {
    const own = `<p:Relationship Id='rId1' Type='${OFFICE}/drawing' Target='../drawings/own.xml'/>`
    const pkg = pack({
      'xl/worksheets/sheet1.xml': sheet(),
      'xl/worksheets/_rels/sheet1.xml.rels': rels(own),
    })
    const { path } = await ensureSheetDrawing(pkg, 'xl/worksheets/sheet1.xml', new Set())
    expect(path).toBe('xl/drawings/own.xml')
  })

  it('a blank cell of a chart has no point', () => {
    const series = { name: 'S', categories: ['a', 'b'], values: [1, 0], blanks: [1] }
    const chart = { chartType: 'column', title: 'T', series: [series] } as unknown
    expect(buildChartXml(chart as Parameters<typeof buildChartXml>[0])).not.toMatch(
      /<c:val>.*idx="1".*<\/c:val>/,
    )
  })

  it('a pivot finds its source by any path and takes the next number', async () => {
    const cell = (ref: string, text: string) =>
      `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`
    const pkg = pack({
      '[Content_Types].xml': types(),
      'xl/workbook.xml': WORKBOOK,
      'xl/_rels/workbook.xml.rels': rels(
        `<p:Relationship Id='rId1' Type='${OFFICE}/worksheet' Target='../sheets/data.xml'/>`,
      ),
      'sheets/data.xml': sheet(
        `<sheetData><row r="1">${cell('A1', 'Region')}</row><row r="2">${cell('A2', 'East')}</row></sheetData>`,
      ),
    })
    const pivot = {
      worksheetPath: 'sheets/data.xml',
      sourceSheetName: 'Data',
      sourceArea: { ...area, endRow: 1 },
      location: { startRow: 0, startColumn: 4, endRow: 2, endColumn: 5 },
      name: 'Pivot1',
      fieldNames: ['Region'],
      rowFieldIndices: [0],
      rowItems: ['East'],
      values: [{ fieldIndex: 0, agg: 'count' as const }],
    }
    const workbook = await applyPivotAdditions(pkg, [pivot], WORKBOOK, new Set())
    expect(workbook).toMatch(/<x:pivotCache cacheId="7"/)
    expect(pkg.files.get('xl/pivotCache/pivotCacheRecords1.xml')).toContain('count="1"')
    expect(addWorkbookPivotCache(WORKBOOK, 8, 'rId9')).toContain('<x:pivotCache cacheId="8"')
  })

  it('a reference to a spilled range may spill', () => {
    expect(spillsDynamicArray('A1#')).toBe(true)
  })
})
