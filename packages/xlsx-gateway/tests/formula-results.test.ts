// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a changed save
// leaves every formula without a cached value and asks for a full calculation on open.
import { describe, expect, it } from 'vitest'
import {
  changesValues,
  FormulaResultsError,
  formulaResultsRemoved,
  formulaResultsStripper,
  SAVE_OPERATIONS,
  withoutFormulaResults,
  type SaveOperation,
} from '../src/gateway/formula-results'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const STRICT = 'http://purl.oclc.org/ooxml/spreadsheetml/main'
const sheet = (rows: string, ns = MAIN, prefix = '') =>
  `<${prefix}worksheet xmlns${prefix ? `:${prefix.slice(0, -1)}` : ''}="${ns}"><${prefix}sheetData>${rows}</${prefix}sheetData></${prefix}worksheet>`
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const FORMULA = sheet('<row r="1"><c r="A1"><f>1</f><v>1</v></c></row>')
const FORMULA_ONLY = sheet('<row r="1"><c r="A1"><f>1</f></c></row>')
/** a two-sheet workbook, the second sheet's target package-absolute */
const book = (extra: Record<string, string>) =>
  new Map([
    [
      '_rels/.rels',
      `<Relationships><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `<Relationships><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
    ],
    ['xl/workbook.xml', `<workbook xmlns="${MAIN}"><sheets/></workbook>`],
    ['xl/worksheets/sheet1.xml', FORMULA],
    ['xl/worksheets/sheet2.xml', FORMULA],
    ...Object.entries(extra),
  ])
const sourceOf = (parts: Map<string, string>) => ({
  paths: async () => [...parts.keys()],
  readText: async (path: string) => {
    const text = parts.get(path)
    if (text === undefined) throw new Error(`missing ${path}`)
    return text
  },
})

describe('withoutFormulaResults', () => {
  it("a changed save strips every formula's value and type, shared followers included", () => {
    const xml = sheet(
      `<row r="1"><c r="A1"><v>5</v></c><c r='B1' t='str' s="2"><f>IF(A1,"y","n")</f><v>y</v></c>` +
        `<c r="C1"><f t="shared" si="0" ref="C1:C2">A1*2</f><v>10</v></c></row>` +
        `<row r="2"><c r="C2"><f t="shared" si="0"/><v>0</v></c><c r="D2" t="e"><f>1/0</f><v>#DIV/0!</v></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="1"><c r="A1"><v>5</v></c><c r='B1' s="2"><f>IF(A1,"y","n")</f></c>` +
          `<c r="C1"><f t="shared" si="0" ref="C1:C2">A1*2</f></c></row>` +
          `<row r="2"><c r="C2"><f t="shared" si="0"/></c><c r="D2"><f>1/0</f></c></row>`,
      ),
    )
  })

  it('the cells of an array or data-table range lose their values too', () => {
    const xml = sheet(
      `<row r="2"><c r="M2" cm="1"><f t="arr&#97;y" ref="M2:M3">SEQUENCE(2)</f><v>1</v></c>` +
        `<c r="N2"><f t='dataTable' ref='N2:O3' dt2D="1" r1="A1" r2="B1"/><v>4</v></c><c r="O2" t="s"><v>3</v></c><c r="P2"><v>9</v></c></row>` +
        `<row r="3"><c r="M3"><v>2</v></c><c r="N3" t="inlineStr"><is><t>x</t></is></c><c r="O3"><v>6</v></c></row>` +
        `<row r="4"><c r="M4"><v>7</v></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="2"><c r="M2" cm="1"><f t="arr&#97;y" ref="M2:M3">SEQUENCE(2)</f></c>` +
          `<c r="N2"><f t='dataTable' ref='N2:O3' dt2D="1" r1="A1" r2="B1"/></c><c r="O2"></c><c r="P2"><v>9</v></c></row>` +
          `<row r="3"><c r="M3"></c><c r="N3"></c><c r="O3"></c></row>` +
          `<row r="4"><c r="M4"><v>7</v></c></row>`,
      ),
    )
  })

  it('values in comments, CDATA and other namespaces are not cells', () => {
    const xml = sheet(
      `<row r="1"><c r="A1"><f>1+1</f><!-- <v>2</v> --><v>2</v><extLst><x:c xmlns:x="urn:other"><f>1</f><v>3</v></x:c></extLst></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="1"><c r="A1"><f>1+1</f><!-- <v>2</v> --><extLst><x:c xmlns:x="urn:other"><f>1</f><v>3</v></x:c></extLst></c></row>`,
      ),
    )
  })

  it('a strict-namespace worksheet loses its formula values the same way', () => {
    const xml = sheet(
      `<x:row r="1"><x:c r="A1"><x:f>1+1</x:f><x:v>2</x:v></x:c></x:row>`,
      STRICT,
      'x:',
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(`<x:row r="1"><x:c r="A1"><x:f>1+1</x:f></x:c></x:row>`, STRICT, 'x:'),
    )
  })

  it('a cell without an r attribute is placed by its position in the row', () => {
    // B5 holds a dynamic array over B5:B6; the unnamed cells after it are C5, then B6
    const xml = sheet(
      `<row r="5"><c r="B5"><f t="array" ref="B5:B6">SEQUENCE(2)</f><v>1</v></c><c><v>8</v></c></row>` +
        `<row><c r="A6"><v>0</v></c><c><v>2</v></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="5"><c r="B5"><f t="array" ref="B5:B6">SEQUENCE(2)</f></c><c><v>8</v></c></row>` +
          `<row><c r="A6"><v>0</v></c><c></c></row>`,
      ),
    )
  })

  it('markup the reader cannot read fails the save, naming the part', async () => {
    expect(() =>
      withoutFormulaResults(
        sheet('<row r="1"><c r="A1"><f>1</f><v>1</v></row>'),
        'xl/worksheets/s.xml',
      ),
    ).toThrow(/xl\/worksheets\/s\.xml/)
    const parts = book({
      'xl/worksheets/sheet2.xml': sheet('<row r="1"><c r="A1"><f>1</f><v>1</v></row>'),
    })
    await expect(formulaResultsRemoved(sourceOf(parts))).rejects.toThrow(FormulaResultsError)
    await expect(formulaResultsRemoved(sourceOf(parts))).rejects.toThrow(/sheet2\.xml/)
  })

  it('a worksheet whose entry differs from its relationship only in case loses its values too', async () => {
    const parts = book({})
    parts.set('xl/worksheets/Sheet2.xml', parts.get('xl/worksheets/sheet2.xml')!)
    parts.delete('xl/worksheets/sheet2.xml')
    const { replaced } = await formulaResultsRemoved(sourceOf(parts))
    expect(replaced.get('xl/worksheets/Sheet2.xml')).toBe(FORMULA_ONLY)
    expect(replaced.get('xl/worksheets/sheet1.xml')).toBe(FORMULA_ONLY)
  })

  it('a target with no entry fails the save', async () => {
    const parts = book({})
    parts.delete('xl/worksheets/sheet2.xml')
    await expect(formulaResultsRemoved(sourceOf(parts))).rejects.toThrow(/sheet2\.xml is missing/)
    const twice = book({ 'xl/worksheets/SHEET2.xml': FORMULA })
    await expect(formulaResultsRemoved(sourceOf(twice))).rejects.toThrow(/stored twice/)
  })

  it('a workbook whose calcPr cannot be set fails the save', async () => {
    const parts = book({ 'xl/workbook.xml': `<workbook xmlns="${MAIN}"><sheets></workbook>` })
    await expect(formulaResultsRemoved(sourceOf(parts))).rejects.toThrow(/workbook\.xml/)
  })

  it('many single-cell arrays cost one look per cell', () => {
    const rows = (count: number) =>
      sheet(
        Array.from(
          { length: count },
          (_, index) =>
            `<row r="${index + 1}"><c r="A${index + 1}"><f t="array" ref="A${index + 1}">1</f><v>1</v></c><c r="B${index + 1}"><v>2</v></c></row>`,
        ).join(''),
      )
    const time = (xml: string) => {
      const started = performance.now()
      withoutFormulaResults(xml)
      return performance.now() - started
    }
    const small = rows(4_000)
    const large = rows(32_000)
    time(small)
    // linear: eight times the rows, well under the 64 times a quadratic pass needs
    expect(time(large)).toBeLessThan(Math.max(time(small), 5) * 24)
    expect(withoutFormulaResults(rows(2))).toBe(
      sheet(
        `<row r="1"><c r="A1"><f t="array" ref="A1">1</f></c><c r="B1"><v>2</v></c></row>` +
          `<row r="2"><c r="A2"><f t="array" ref="A2">1</f></c><c r="B2"><v>2</v></c></row>`,
      ),
    )
  })

  it('a worksheet given in bands of rows carries its array ranges across bands', () => {
    const strip = formulaResultsStripper()
    const first = strip(
      sheet(`<row r="1"><c r="A1"><f t="array" ref="A1:A3">SEQUENCE(3)</f><v>1</v></c></row>`),
    )
    const second = strip(sheet(`<row r="3"><c r="A3"><v>3</v></c><c r="B3"><v>4</v></c></row>`))
    expect(first).toBe(
      sheet(`<row r="1"><c r="A1"><f t="array" ref="A1:A3">SEQUENCE(3)</f></c></row>`),
    )
    expect(second).toBe(sheet(`<row r="3"><c r="A3"></c><c r="B3"><v>4</v></c></row>`))
  })
})

describe('SAVE_OPERATIONS', () => {
  it('every save operation kind is classified, and only formatting and metadata keep values', () => {
    const format = Object.entries(SAVE_OPERATIONS)
      .filter(([, kind]) => kind === 'format')
      .map(([name]) => name)
    expect(format.sort()).toEqual(
      [
        'cell-format',
        'set-row-size',
        'set-col-size',
        'set-rows-hidden',
        'set-cols-hidden',
        'set-rows-outline',
        'set-cols-outline',
        'set-col-style',
        'set-sheet-hidden',
        'chart',
        'visual',
        'sparkline',
        'conditional-format',
        'data-validation',
        'note',
        'page-setup',
        'sheet-protection',
        'workbook-protection',
        'protected-ranges',
        'theme',
        'document-info',
      ].sort(),
    )
    for (const operation of Object.keys(SAVE_OPERATIONS) as SaveOperation[])
      expect(changesValues([operation])).toBe(SAVE_OPERATIONS[operation] === 'value')
    expect(changesValues(['set-col-size', 'cell-format', 'set-rows-hidden', 'set-col-style'])).toBe(
      false,
    )
    expect(changesValues(['set-col-size', 'cell-value'])).toBe(true)
    expect(changesValues([])).toBe(false)
  })
})
