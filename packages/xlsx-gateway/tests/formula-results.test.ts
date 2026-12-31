// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a changed save
// leaves every formula without a cached value and asks for a full calculation on open.
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseRange } from '../src/domain/cell-address'
import { dynamicArrayMetadata } from '../src/glad/dynamic-array-metadata'
import { NonCanonicalPart } from '../src/glad/canonical-xml'
import {
  arrayRanges,
  changesValues,
  formulaResultsRemoved,
  FormulaResultsError,
  formulaResultsStripper,
  SAVE_OPERATIONS,
  sheetParts,
  sheetStripOptions,
  shiftedRanges,
  withoutFormulaResults,
  type Area,
  type BatchCells,
  type SaveOperation,
} from '../src/glad/formula-results'
import {
  createBufferEntrySource,
  planCellEditsToXlsx,
  type CellEdit,
} from '../src/gateway/xlsx-gateway'
import type { StructuralOp } from '../src/gateway/xlsx-structure'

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
        `<row r="1"><c r="A1"><v>5</v></c><c r="B1" s="2"><f>IF(A1,"y","n")</f></c>` +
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
        // no cell metadata marks cm="1" dynamic here: the extent stays (Codex review 13)
        `<row r="2"><c r="M2" cm="1"><f t="array" ref="M2:M3">SEQUENCE(2)</f></c>` +
          `<c r="N2"><f t="dataTable" ref="N2:O3" dt2D="1" r1="A1" r2="B1"/></c><c r="O2"></c><c r="P2"><v>9</v></c></row>` +
          `<row r="3"><c r="M3"></c><c r="N3"></c><c r="O3"></c></row>` +
          `<row r="4"><c r="M4"><v>7</v></c></row>`,
      ),
    )
  })

  it('values in CDATA and other namespaces are not cells; a comment refuses the save', () => {
    const xml = sheet(
      `<row r="1"><c r="A1"><f>1+1</f><v>2</v><extLst><x:c xmlns:x="urn:other"><f>1</f><v>3</v></x:c></extLst></c><c r="B1" t="inlineStr"><is><t><![CDATA[<v>4</v>]]></t></is></c></row>`,
    )
    expect(withoutFormulaResults(xml)).toBe(
      sheet(
        `<row r="1"><c r="A1"><f>1+1</f><extLst><x:c xmlns:x="urn:other"><f>1</f><v>3</v></x:c></extLst></c><c r="B1" t="inlineStr"><is><t>&lt;v&gt;4&lt;/v&gt;</t></is></c></row>`,
      ),
    )
    expect(() =>
      withoutFormulaResults(sheet(`<row r="1"><c r="A1"><f>1</f><!-- <v>2</v> --></c></row>`)),
    ).toThrow(NonCanonicalPart)
  })

  it('a strict-namespace worksheet loses its formula values the same way', () => {
    const xml = sheet(`<row r="1"><c r="A1"><f>1+1</f><v>2</v></c></row>`, STRICT)
    expect(withoutFormulaResults(xml)).toBe(
      sheet(`<row r="1"><c r="A1"><f>1+1</f></c></row>`, STRICT),
    )
  })

  it('a worksheet written with a SpreadsheetML prefix refuses the save', () => {
    const xml = sheet(
      `<x:row r="1"><x:c r="A1"><x:f>1</x:f><x:v>1</x:v></x:c></x:row>`,
      STRICT,
      'x:',
    )
    expect(() => withoutFormulaResults(xml, 'xl/worksheets/sheet1.xml')).toThrow(
      '(a prefixed element <x:worksheet> in xl/worksheets/sheet1.xml)',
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
    await expect(formulaResultsRemoved(sourceOf(parts))).rejects.toThrow(NonCanonicalPart)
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

  // Codex review 12: a normal save gives the original's ranges too; each is looked at a
  // bounded number of times, not once per row before it
  it('many former single-cell ranges cost a bounded number of looks each', () => {
    const count = 1_000
    let looks = 0
    const former = Array.from({ length: count }, (_, index) => {
      const area = { top: index + 1, left: 1, bottom: index + 1, right: 1 }
      return new Proxy(area, {
        get: (target, key) => {
          looks += 1
          return target[key as keyof Area]
        },
      })
    })
    const xml = sheet(
      Array.from(
        { length: count },
        (_, index) => `<row r="${index + 1}"><c r="A${index + 1}"><v>1</v></c></row>`,
      ).join(''),
    )
    withoutFormulaResults(xml, 'p', { former })
    expect(looks).toBeLessThan(count * 20)
  })

  // Codex review 13: only an anchor the cell metadata marks dynamic (fDynamic="1") shrinks
  it('shrinks a dynamic array anchor and keeps a fixed array whole', () => {
    const metadata =
      '<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray">' +
      '<metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000"/></metadataTypes>' +
      '<futureMetadata name="XLDAPR" count="2"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk>' +
      '<bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="0" fCollapsed="0"/></ext></extLst></bk></futureMetadata>' +
      '<cellMetadata count="2"><bk><rc t="1" v="0"/></bk><bk><rc t="1" v="1"/></bk></cellMetadata></metadata>'
    const { dynamic } = dynamicArrayMetadata(metadata, 'xl/metadata.xml')
    expect([...dynamic]).toEqual([1])
    const xml = sheet(
      '<row r="1"><c r="A1" cm="1"><f t="array" ref="A1:A2">SEQUENCE(2)</f><v>1</v></c><c r="B1" cm="2"><f t="array" ref="B1:B2">ROW(A1:A2)</f><v>1</v></c></row>' +
        '<row r="2"><c r="A2"><v>2</v></c><c r="B2"><v>2</v></c></row>',
    )
    const out = withoutFormulaResults(xml, 'p', { dynamic })
    expect(out).toContain('<f t="array" ref="A1">SEQUENCE(2)</f>')
    expect(out).toContain('<f t="array" ref="B1:B2">ROW(A1:A2)</f>')
    // with all its other results written as values, Excel has only the first left to write
    expect(withoutFormulaResults(xml, 'p', { dynamic, written: new Set(['2|2']) })).toContain(
      '<f t="array" ref="B1">ROW(A1:A2)</f>',
    )
    // Codex review 14, P1-3: cm="01" names record 1
    expect(withoutFormulaResults(xml.replace('cm="1"', 'cm="01"'), 'p', { dynamic })).toContain(
      '<f t="array" ref="A1">SEQUENCE(2)</f>',
    )
    expect(() => withoutFormulaResults(xml.replace('cm="1"', 'cm="x"'), 'p', { dynamic })).toThrow(
      FormulaResultsError,
    )
  })

  it('leaves a held formula its value, and a held array its results and extent', () => {
    const rows = (b1: string, c1: string, c2: string) =>
      sheet(
        `<row r="1"><c r="A1"><f>1</f>${b1}</c><c r="B1" t="str"><f>2</f><v>b</v></c><c r="C1" cm="1"><f t="array" ref="${c1}</c></row>` +
          `<row r="2"><c r="C2">${c2}</c></row>`,
      )
    const xml = rows('<v>1</v>', 'C1:C3">X()</f><v>3</v>', '<v>4</v>')
    const held = [{ top: 1, left: 2, bottom: 2, right: 3 }]
    const options = {
      dynamic: new Set([1]),
      former: [{ top: 1, left: 3, bottom: 3, right: 3 }],
      held,
    }
    expect(withoutFormulaResults(xml, 'p', options)).toBe(
      rows('', 'C1:C3">X()</f><v>3</v>', '<v>4</v>'),
    )
    // a value written among the results stands in their way
    const blocked = rows('', 'C1">X()</f>', '')
    const way = { ...options, written: new Set(['3|3']) }
    expect(withoutFormulaResults(xml, 'p', way)).toBe(blocked)
    const filled = [{ top: 3, left: 1, bottom: 3, right: 9 }]
    expect(withoutFormulaResults(xml, 'p', { ...options, filled })).toBe(blocked)
    // a fixed array would be written over them: its extent ends, its results stay
    expect(withoutFormulaResults(xml, 'p', { ...way, dynamic: new Set() })).toBe(
      rows('', 'C1">X()</f><v>3</v>', '<v>4</v>'),
    )
  })

  it('keeps the results of a held array without its first cell', () => {
    const rows = (b2: string) =>
      sheet(`<row r="1"><c r="B1"><v>5</v></c></row><row r="2"><c r="B2">${b2}</c></row>`)
    const former = [{ top: 1, left: 2, bottom: 2, right: 2 }]
    const held = [{ top: 1, left: 2, bottom: 1, right: 2 }]
    expect(withoutFormulaResults(rows('<v>6</v>'), 'p', { former, held })).toBe(rows(''))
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

describe('ranges of the original file (Codex review 11)', () => {
  it('arrayRanges reads array and data-table ranges from a whole part or a band', () => {
    expect(
      arrayRanges(
        sheet(
          '<row r="2"><c r="M2"><f t="array" ref="M2:M6">X</f></c><c r="N2"><f t="shared" ref="N2:N3" si="0">1</f></c></row>',
        ),
      ),
    ).toEqual([{ top: 2, left: 13, bottom: 6, right: 13 }])
  })

  it('shiftedRanges takes an array along with the block that holds it, and not with a part', () => {
    const range = { top: 2, left: 13, bottom: 6, right: 13 }
    const block = (startRow: number, endRow: number): StructuralOp => {
      const from = { startRow, endRow, startColumn: 12, endColumn: 12 }
      return { kind: 'move-range', from, to: { ...from, startColumn: 2, endColumn: 2 } }
    }
    expect(shiftedRanges([range], [block(0, 6)])).toEqual([{ ...range, left: 3, right: 3 }])
    expect(shiftedRanges([range], [block(2, 6)])).toEqual([range])
  })

  it('shiftedRanges moves, grows and shrinks ranges with the row and column operations', () => {
    const range = { top: 2, left: 13, bottom: 3, right: 13 }
    const ops = (op: StructuralOp) => shiftedRanges([range], [op])
    expect(ops({ kind: 'insert-rows', index: 0, count: 2 })).toEqual([
      { ...range, top: 4, bottom: 5 },
    ])
    // the anchor row removed: the surviving cell still counts
    expect(ops({ kind: 'remove-rows', index: 1, count: 1 })).toEqual([
      { ...range, top: 2, bottom: 2 },
    ])
    expect(ops({ kind: 'remove-rows', index: 1, count: 2 })).toEqual([])
    expect(ops({ kind: 'remove-cols', index: 0, count: 1 })).toEqual([
      { ...range, left: 12, right: 12 },
    ])
    expect(ops({ kind: 'set-row-size', start: 0, end: 3, size: 20 })).toEqual([range])
  })

  it('the stripper keeps the cells this save wrote and clears the rest of a former range', () => {
    const xml = sheet(
      '<row r="2"><c r="M2"><f>1</f><v>1</v></c></row><row r="3"><c r="M3"><v>2</v></c></row><row r="4"><c r="M4" t="s"><v>3</v></c></row>',
    )
    const former = [{ top: 2, left: 13, bottom: 4, right: 13 }]
    expect(withoutFormulaResults(xml, 'p', { former, written: new Set(['4|13']) })).toBe(
      sheet(
        '<row r="2"><c r="M2"><f>1</f></c></row><row r="3"><c r="M3"></c></row><row r="4"><c r="M4" t="s"><v>3</v></c></row>',
      ),
    )
  })

  const FIXTURE = path.join(__dirname, '../../../fixtures/sheets/12-dynamic-arrays-errors.xlsx')
  const edit = (row: number, column: number, cell: CellEdit['cell']): CellEdit => ({
    sheetName: 'Dynamic arrays',
    row,
    column,
    writeValue: true,
    cell,
  })
  /** The saved package (original entries with the plan over them) and the original. */
  /** the whole file the last save() wrote, for a save after reopening it */
  let lastSaved: Buffer | undefined
  async function save(
    bytes: Buffer,
    edits: readonly CellEdit[],
    ops: readonly StructuralOp[] = [],
    filled?: { written: readonly CellEdit[]; areas: readonly Area[] },
  ) {
    const zip = await JSZip.loadAsync(bytes)
    const parts = new Map<string, string>()
    for (const name of Object.keys(zip.files))
      if (!zip.files[name]!.dir && /\.(xml|rels)$/.test(name))
        parts.set(name, await zip.file(name)!.async('string'))
    const original = new Map(parts)
    const plan = await planCellEditsToXlsx(
      await createBufferEntrySource(bytes),
      edits,
      ops.length ? [{ sheetName: 'Dynamic arrays', ops }] : [],
    )
    for (const [name, text] of [...plan.replaced, ...plan.added]) parts.set(name, text)
    for (const name of plan.removedEntries) parts.delete(name)
    const written = filled?.written ?? edits
    const batch: BatchCells = {
      written: new Map([['Dynamic arrays', written.map(({ row, column }) => ({ row, column }))]]),
      filled: new Map([['Dynamic arrays', filled?.areas ?? []]]),
      structural: new Map([['Dynamic arrays', ops]]),
      renames: new Map(),
    }
    const sheetPart = (await sheetParts(sourceOf(parts))).get('Dynamic arrays')!
    const { replaced } = await formulaResultsRemoved(sourceOf(parts), sourceOf(original), batch)
    const result = replaced.get(sheetPart) ?? parts.get(sheetPart)!
    // the streaming path's plan, the original's ranges given by the caller, agrees
    const strip = await sheetStripOptions(
      sourceOf(parts),
      sourceOf(original),
      batch,
      async (part) => arrayRanges(original.get(part)!),
    )
    expect(withoutFormulaResults(parts.get(sheetPart)!, sheetPart, strip.get(sheetPart))).toBe(
      result,
    )
    for (const [name, text] of replaced) parts.set(name, text)
    for (const name of plan.removedEntries) zip.remove(name)
    for (const [name, text] of parts) zip.file(name, text)
    lastSaved = await zip.generateAsync({ type: 'nodebuffer' })
    return result
  }
  const cellOf = (xml: string, address: string) =>
    new RegExp(`<c r="${address}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0]

  it('cutting a number onto an array formula keeps the number after saving', async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(FIXTURE))
    zip.file(
      'xl/worksheets/sheet1.xml',
      sheet(
        '<row r="1"><c r="A1"><v>42</v></c><c r="B1"><f t="array" ref="B1">SUM(C1:C3*D1:D3)</f><v>7</v></c></row>',
      ),
    )
    const xml = await save(
      await zip.generateAsync({ type: 'nodebuffer' }),
      [],
      [{ kind: 'move-range', from: parseRange('A1'), to: parseRange('B1') }],
    )
    expect(cellOf(xml, 'A1')).toBeUndefined()
    expect(cellOf(xml, 'B1')).toBe('<c r="B1"><v>42</v></c>')
  })

  // Codex review 12, P1-3: a duplicate starts with its source's ranges and keeps its writes
  it('a duplicated sheet keeps a value the batch wrote inside its copied spill', async () => {
    const bytes = fs.readFileSync(FIXTURE)
    const zip = await JSZip.loadAsync(bytes)
    const parts = new Map<string, string>()
    for (const name of Object.keys(zip.files))
      if (!zip.files[name]!.dir && /\.(xml|rels)$/.test(name))
        parts.set(name, await zip.file(name)!.async('string'))
    const original = new Map(parts)
    const plan = await planCellEditsToXlsx(
      await createBufferEntrySource(bytes),
      [{ sheetName: 'Copy', row: 5, column: 12, writeValue: true, cell: { value: 99 } }],
      [],
      [],
      {
        renames: [],
        additions: [{ name: 'Copy', sourceSheetName: 'Dynamic arrays' }],
        removals: [],
        order: ['Dynamic arrays', 'Errors', 'Copy'],
      },
    )
    for (const [name, text] of [...plan.replaced, ...plan.added]) parts.set(name, text)
    const batch: BatchCells = {
      written: new Map(),
      structural: new Map(),
      renames: new Map(),
      added: new Map([
        ['Copy', { source: 'Dynamic arrays', written: [{ row: 5, column: 12 }], structural: [] }],
      ]),
    }
    const copyPart = (await sheetParts(sourceOf(parts))).get('Copy')!
    const { replaced } = await formulaResultsRemoved(sourceOf(parts), sourceOf(original), batch)
    const xml = replaced.get(copyPart) ?? parts.get(copyPart)!
    expect(cellOf(xml, 'M6')).toContain('<v>99</v>')
    expect(cellOf(xml, 'M3') ?? '').not.toContain('<v>')
  })

  it('cutting a number into a spill keeps the number and clears the other results', async () => {
    const xml = await save(
      fs.readFileSync(FIXTURE),
      [],
      [{ kind: 'move-range', from: parseRange('C2'), to: parseRange('M3') }],
    )
    expect(cellOf(xml, 'C2')).toBeUndefined()
    expect(cellOf(xml, 'M3')).toContain('<v>88</v>')
    expect(cellOf(xml, 'M2')).toContain('ref="M2"')
    expect(cellOf(xml, 'M4') ?? '').not.toContain('<v>')
    const again = await save(lastSaved!, [edit(0, 0, { value: 5 })])
    expect(cellOf(again, 'M3')).toContain('<v>88</v>')
  })

  it('a cell inside a range the batch filled whole counts as written', async () => {
    const edits = [
      edit(1, 12, { value: null, formula: '=SEQUENCE(2)' }),
      edit(4, 12, { value: 7 }),
      edit(5, 12, { value: 7 }),
    ]
    const xml = await save(fs.readFileSync(FIXTURE), edits, [], {
      written: edits.slice(0, 1),
      areas: [{ top: 4, left: 12, bottom: 5, right: 12 }],
    })
    expect(cellOf(xml, 'M5')).toContain('<v>7</v>')
    expect(cellOf(xml, 'M6')).toContain('<v>7</v>')
    expect(cellOf(xml, 'M4') ?? '').not.toContain('<v>')
  })

  it('sheetStripOptions plans every worksheet, unnamed ones with empty options', async () => {
    const parts = book({})
    const plan = await sheetStripOptions(sourceOf(parts))
    expect([...plan.keys()].sort()).toEqual([
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ])
    for (const options of plan.values()) expect(options).toEqual({ dynamic: new Set() })
  })

  // P1-2: the new anchor's ref is still M2:M6 in the plan; M6 written by the batch stays
  it('a smaller array over a spill keeps a value the batch wrote inside the old range', async () => {
    const xml = await save(fs.readFileSync(FIXTURE), [
      edit(1, 12, { value: null, formula: '=SEQUENCE(2)' }),
      edit(5, 12, { value: 99 }),
    ])
    expect(cellOf(xml, 'M6')).toContain('<v>99</v>')
    expect(cellOf(xml, 'M2')).not.toContain('<v>')
    // the anchor keeps only itself as its extent: M6 is outside every range afterwards
    expect(cellOf(xml, 'M2')).toContain('ref="M2"')
    for (const address of ['M3', 'M4', 'M5'])
      expect(cellOf(xml, address) ?? '').not.toContain('<v>')
    // Codex review 12, P1-1: reopened, an unrelated edit saved again keeps the 99
    const again = await save(lastSaved!, [edit(0, 0, { value: 5 })])
    expect(cellOf(again, 'M6')).toContain('<v>99</v>')
  })

  // P1-3: the anchor row removed, the spilled value moved up must not stay as a literal
  it('removing the anchor row clears the surviving spill cells', async () => {
    const zip = new JSZip()
    for (const [name, text] of [
      [
        '[Content_Types].xml',
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`,
      ],
      [
        '_rels/.rels',
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ],
      [
        'xl/workbook.xml',
        `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Dynamic arrays" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ],
      [
        'xl/_rels/workbook.xml.rels',
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ],
      [
        'xl/worksheets/sheet1.xml',
        sheet(
          '<row r="1"><c r="A1"><v>0</v></c></row><row r="2"><c r="M2" cm="1"><f t="array" ref="M2:M3">SEQUENCE(2)</f><v>1</v></c></row>' +
            '<row r="3"><c r="M3"><v>2</v></c></row>',
        ),
      ],
    ] as const)
      zip.file(name, text)
    const bytes = await zip.generateAsync({ type: 'nodebuffer' })
    const xml = await save(bytes, [], [{ kind: 'remove-rows', index: 1, count: 1 }])
    expect(cellOf(xml, 'M2') ?? '').not.toContain('<v>2</v>')
  })
})

describe('SAVE_OPERATIONS', () => {
  it('every save operation kind is classified, and only formatting and metadata keep values', () => {
    const format = Object.entries(SAVE_OPERATIONS)
      .filter(([, kind]) => kind === 'format')
      .map(([name]) => name)
    expect(format.sort()).toEqual(
      [
        'copy-rules',
        'cell-format',
        'set-row-size',
        'set-col-size',
        'set-col-style',
        'set-outline-pr',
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
    expect(changesValues(['set-col-size', 'cell-format', 'set-row-size', 'set-col-style'])).toBe(
      false,
    )
    // SUBTOTAL and AGGREGATE read row and column visibility (Codex review 11)
    for (const operation of [
      'set-rows-hidden',
      'set-cols-hidden',
      'set-rows-outline',
      'set-cols-outline',
      'filter',
    ] as const)
      expect(changesValues([operation])).toBe(true)
    expect(changesValues(['set-col-size', 'cell-value'])).toBe(true)
    expect(changesValues([])).toBe(false)
  })
})

// docs/spec/editors/spreadsheet.md, Formula results in the saved file (Codex review 14): one
// reader of xl/metadata.xml, namespaces resolved, read as it is, ambiguity refused
describe('dynamicArrayMetadata', () => {
  const NS =
    'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray" xmlns:v="urn:vendor"'
  const block = (flag: string, extra = '') =>
    `<bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="${flag}" fCollapsed="0"/>${extra}</ext></extLst></bk>`
  const part = (types: string[], futures: string[], records: string[], head = '') =>
    `<metadata ${NS}>${head}<metadataTypes>${types.map((n) => `<metadataType name="${n}"/>`).join('')}</metadataTypes>` +
    `<futureMetadata name="XLDAPR">${futures.join('')}</futureMetadata>` +
    `<cellMetadata>${records.map((r) => `<bk>${r}</bk>`).join('')}</cellMetadata></metadata>`
  const read = (xml: string) => dynamicArrayMetadata(xml, 'xl/metadata.xml')

  it('takes the first record marked dynamic, never a fixed one before it', () => {
    const xml = part(
      ['XLDAPR'],
      [block('0'), block('1')],
      ['<rc t="1" v="0"/>', '<rc t="1" v="1"/>'],
    )
    expect(read(xml)).toEqual({ dynamic: new Set([2]), first: 2 })
    const typed = part(
      ['XLRICHVALUE', 'XLDAPR'],
      [block('1')],
      ['<rc t="1" v="0"/>', '<rc t="2" v="0"/>'],
    )
    expect(read(typed)).toEqual({ dynamic: new Set([2]), first: 2 })
    expect(read(part(['XLRICHVALUE'], [], ['<rc t="1" v="0"/>'])).first).toBeNull()
  })

  it('ignores a vendor flag and reads past a comment', () => {
    const vendor = part(
      ['XLDAPR'],
      [block('1', '<v:dynamicArrayProperties fDynamic="0"/>')],
      ['<rc t="1" v="0"/>'],
    )
    expect(read(vendor).first).toBe(1)
    const commented = part(['XLDAPR'], [block('1')], ['<rc t="1" v="0"/>'], '<!-- note -->')
    expect(read(commented).first).toBe(1)
  })

  // Codex review 15: numbers and flags as XML Schema spells them, and a large part
  it('reads XML Schema spellings and many records', () => {
    expect(read(part(['XLDAPR'], [block(' true ')], ['<rc t=" 1" v="+0"/>'])).first).toBe(1)
    // Codex review 16: many types too, the XLDAPR one found once per read
    const many = Array.from({ length: 150_000 }, () => '<rc t="20000" v="0"/>')
    const types = [...Array.from({ length: 19_999 }, (_, i) => `T${i}`), 'XLDAPR']
    const started = performance.now()
    const large = read(part(types, [block('1')], many))
    expect(performance.now() - started).toBeLessThan(5000)
    expect(large.first).toBe(1)
    expect(large.dynamic.size).toBe(150_000)
  })

  it.each([
    [
      'two dynamic array flags in one block',
      part(
        ['XLDAPR'],
        [block('1', '<xda:dynamicArrayProperties fDynamic="0"/>')],
        ['<rc t="1" v="0"/>'],
      ),
    ],
    ['two XLDAPR metadata types', part(['XLDAPR', 'XLDAPR'], [block('1')], ['<rc t="1" v="0"/>'])],
    [
      'two XLDAPR records in one block',
      part(['XLDAPR'], [block('1')], ['<rc t="1" v="0"/><rc t="1" v="0"/>']),
    ],
    ['which is missing', part(['XLDAPR'], [block('1')], ['<rc t="1" v="3"/>'])],
    ['no number', part(['XLDAPR'], [block('1')], ['<rc t="1" v="x"/>'])],
    // Codex review 15, P1-2: a fixed block wrapped in AlternateContent before a dynamic one
    [
      'mc:AlternateContent',
      part(['XLDAPR'], [block('1')], ['<rc t="1" v="0"/>']).replace(
        '<futureMetadata name="XLDAPR">',
        '<futureMetadata name="XLDAPR"><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="xda">' +
          block('0') +
          '</mc:Choice><mc:Fallback>' +
          block('0') +
          '</mc:Fallback></mc:AlternateContent>',
      ),
    ],
    ['a <bk> in cell metadata', part(['XLDAPR'], [block('1')], ['<bk/>'])],
    // Codex review 16: markup-compatibility attributes, and records in a vendor wrapper
    [
      'a markup-compatibility attribute xmlns:mc',
      part(['XLDAPR'], [block('1')], ['<rc t="1" v="0"/>']).replace(
        '<metadata ',
        '<metadata xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="v" ',
      ),
    ],
    [
      'a markup-compatibility attribute mc:MustUnderstand',
      part(['XLDAPR'], [block('1')], ['<rc t="1" v="0" mc:MustUnderstand="v"/>']),
    ],
    [
      'a <cellMetadata> inside another vocabulary',
      part(['XLDAPR'], [block('1')], ['<rc t="1" v="0"/>'])
        .replace('<cellMetadata>', '<v:wrap><cellMetadata>')
        .replace('</cellMetadata>', '</cellMetadata></v:wrap>'),
    ],
    ['fDynamic="yes"', part(['XLDAPR'], [block('yes')], ['<rc t="1" v="0"/>'])],
  ])('refuses %s', (reason, xml) => {
    expect(() => read(xml)).toThrow(FormulaResultsError)
    expect(() => read(xml)).toThrow(reason)
  })
})
