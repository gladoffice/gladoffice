// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV and TSV Save: what Save writes for a file the engine
// opened and the app's own load (patchWorksheetRange) put in a live sheet.
import { LocaleType, Univer, type ICellData } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { FontCache, UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { jsonSavesWhole, jsonTableCsv } from '@gladoffice/sheets-core/json-table'
import {
  regionCsvMarks,
  regionFormats,
  useRegionFormats,
} from '@gladoffice/sheets-core/region-formats'
import { regionCsvDelimiter } from '@gladoffice/sheets-core/csv-field'
import type { WorkbookCellStyle, WorkbookRangeResult } from '../src/shared/desktop-api'
import {
  activeSheetCsvRequest,
  csvFromDisplayRows,
  type DelimitedFormat,
} from '../src/renderer/csv-export'
import { csvSourceField } from '../src/renderer/csv-source'
import { installNumberFormatFix } from '../src/renderer/numfmt-fix'
import { activeSheetJsonRequest } from '../src/renderer/table-export'
import { characterWidthToPixels, paddedBaseColumnWidth } from '../src/renderer/univer-sync/load'
import { patchWorksheetRange } from '../src/renderer/univer-sync/worksheet-patch'
import type { UniverRuntime } from '../src/renderer/univer-state'
import { loadXlsxEngine } from './xlsx-wasm-engine'

const univers: Univer[] = []
afterEach(() => {
  univers.splice(0).forEach((univer) => univer.dispose())
  useRegionFormats(undefined)
  vi.restoreAllMocks()
})

interface EngineCsv {
  delimiter: string
  metadata: {
    sessionId: string
    styles: WorkbookCellStyle[]
    sheets: { id: string; rowCount: number; columnCount: number }[]
  }
}

/** `text` opened by the engine and loaded, at `width` characters a column (else the default). */
async function opened(
  text: string,
  { delimiter, width }: { delimiter?: string; width?: number | undefined } = {},
) {
  const marks = regionCsvMarks()
  const engine = await loadXlsxEngine()
  const { metadata, ...file } = engine.open_csv(
    new TextEncoder().encode(text),
    new Uint8Array(await blankXlsxBuffer('Sheet1', marks !== undefined)),
    'a.csv',
    'en',
    delimiter,
    regionFormats().shortDate,
    marks,
  ) as EngineCsv
  const [{ id, rowCount, columnCount }] = metadata.sheets as [EngineCsv['metadata']['sheets'][0]]
  const range = { startRow: 0, endRow: rowCount - 1, startColumn: 0, endColumn: columnCount - 1 }
  const { cells } = engine.read_range(metadata.sessionId, id, range) as WorkbookRangeResult
  engine.close(metadata.sessionId)

  const univer = new Univer({ locale: LocaleType.EN_US, locales: { [LocaleType.EN_US]: {} } })
  univers.push(univer)
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsNumfmtPlugin)
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  const univerAPI = FUniver.newAPI(univer)
  const defaultColumnWidth = characterWidthToPixels(width ?? paddedBaseColumnWidth(undefined))
  univerAPI.createWorkbook({
    id: 'book',
    sheetOrder: ['s1'],
    sheets: {
      s1: {
        id: 's1',
        name: 'Sheet1',
        rowCount: rowCount + 50,
        columnCount: 20,
        defaultColumnWidth,
      },
    },
  })
  const runtime = { univer, univerAPI } as unknown as UniverRuntime
  installNumberFormatFix(runtime)
  const sheet = univerAPI.getActiveWorkbook()!.getActiveSheet()!
  patchWorksheetRange(sheet, undefined, range, cells, metadata.styles, [], [], [], null)

  const ctx = { univerRef: { current: runtime }, lazyWorkbookRef: { current: null } }
  const content = (request: unknown) => (request as { content: string }).content
  return {
    sheet,
    save: (format: DelimitedFormat = 'csv') =>
      content(activeSheetCsvRequest(ctx, format, csvSourceField(text, file.delimiter))),
    /** the sheet's own text without the file's: Export, or another file's Save As */
    exported: () => content(activeSheetCsvRequest(ctx)),
    json: (source: string) => JSON.parse(content(activeSheetJsonRequest(ctx, source))),
  }
}

/** Text as the cell editor stores it once it holds a line break or partly formatted text. */
const richText = (text: string): ICellData => {
  const dataStream = `${text.replace(/\n/g, '\r')}\r\n`
  const paragraphs = [...dataStream.matchAll(/\r/g)].map(({ index }) => ({ startIndex: index }))
  return { p: { id: 'd', documentStyle: {}, body: { dataStream, paragraphs } }, v: null }
}

const SHORT_DATE = { s: { n: { pattern: 'short date' } } }
const GENERAL = { s: { n: { pattern: 'General' } } }

/** [the file's field, what is set on its cell, what Save writes; the field when nobody did] */
const CASES: Record<string, [string, (ICellData | string | number | boolean)?, string?][]> = {
  US: [
    ...['1.50', '1.0', '1e5', '-0', '0.123456789012', '7028015141', '1234567890123456'].map(
      (field): [string] => [field],
    ),
    ...['007', '+86 1', '12345678901234567890', '5%', '$5', '1 234', '2024-01-05', '#####'].map(
      (field): [string] => [field],
    ),
    ...['TRUE', 'true', 'True', 'Yes', '1', '0', '#DIV/0!'].map((field): [string] => [field]),
    ...['  sp  ', ' ', "'quoted", '=1+1', '"=A1,x"', '"a,""q"""', '"a;b"'].map(
      (field): [string] => [field],
    ),
    ...['"l1\nl2"', '"l1\r\nl2"', '"\nl2"', '"l1\n"', '"l1\r\n"', '"l1\n\n1"'].map(
      (field): [string] => [field],
    ),
    // a cell that lost its value never gets the text of the file back
    ['1.0', { v: null, f: '=missing' }, ''],
    ['2.0', { v: null, t: 3 }, ''],
    ['x', { v: null, custom: { note: 1 } }, ''],
    // a ticked box
    ['1', { v: 1, t: 3 }, 'TRUE'],
    ['true', { v: 1, t: 3 }, 'TRUE'],
    ['0', { v: 0, t: 3 }, 'FALSE'],
    ['1', true, 'TRUE'],
    // a result is not the field, though equal
    ['7.0', { v: 7, f: '=3+4' }, '7'],
    ['', { v: '#DIV/0!', t: 1 }, '#DIV/0!'],
    // rich text wherever it was typed
    ['', richText('line1\nline2'), '"line1\nline2"'],
    ['old', richText('partly bold'), 'partly bold'],
    ['5', richText('5\napples'), '"5\napples"'],
    ['"l1\nl2"', richText('l1\nl2 more'), '"l1\nl2 more"'],
    ['"l1\nl2"', 'one', 'one'],
    // in full, whatever the column's width
    ['1.50', 7028015141, '7028015141'],
    ['x', 0.123456789012, '0.123456789012'],
    // a format is an edit too
    ['45296', SHORT_DATE, '1/5/2024'],
    ['5', { s: { n: { pattern: '0.00' } } }, '5.00'],
    ['1.0', GENERAL, '1.0'],
    ['5', { s: { n: { pattern: '_("$"* #,##0.00_)' } } }, ' $5.00 '],
    ['1234567.891', { s: { n: { pattern: '#,##0.00' } } }, '"1,234,567.89"'],
  ],
  DE: [
    ...['1,50', '1.234,50', '7028015141,25', '2024-01-05', '05.01.2024', '1.5.1', '"a, b"'].map(
      (field): [string] => [field],
    ),
    ['"l1\nl2"'],
    ['45296', SHORT_DATE, '5.1.2024'],
    ['2024-01-05', GENERAL, '45296'],
    ['2', 2.5, '2,5'],
  ],
}

describe('every cell of a file, untouched or edited', () => {
  for (const [region, cases] of Object.entries(CASES))
    it.each([undefined, 3, 40])(`${region}, column width %s`, async (width) => {
      // jsdom measures no text
      vi.spyOn(FontCache, 'getMeasureText').mockImplementation(
        (text) => ({ width: text.length * 7 }) as ReturnType<typeof FontCache.getMeasureText>,
      )
      useRegionFormats(region === 'US' ? undefined : region)
      const delimiter = regionCsvDelimiter()
      // a last column nobody edits, so an emptied cell stays in the sheet's used range
      const file = (fields: string[]) =>
        fields.map((field) => `${field}${delimiter}end\r\n`).join('')
      const { sheet, save } = await opened(file(cases.map(([field]) => field)), {
        delimiter,
        width,
      })
      expect(save()).toBe(file(cases.map(([field]) => field)))
      cases.forEach(([, edit], row) => {
        if (edit === SHORT_DATE) sheet.getRange(row, 0).setNumberFormat(regionFormats().shortDate)
        else if (edit !== undefined) sheet.getRange(row, 0).setValue(edit)
      })
      expect(save().replace(/\u00a0/g, ' ')).toBe(file(cases.map(([field, , out]) => out ?? field)))
    })
})

it('a file keeps its own delimiter rules: TSV, and a new row and column', async () => {
  const tsv = await opened('a\tb\r\n1.50\t"l1\nl2"\r\nx,y\t2\r\n', { delimiter: '\t' })
  tsv.sheet.getRange('C1').setValue(richText('new column'))
  tsv.sheet.getRange('A4').setValue(richText('new\nrow'))
  expect(tsv.save('tsv')).toBe(
    'a\tb\tnew column\r\n1.50\t"l1\nl2"\t\r\nx,y\t2\t\r\n"new\nrow"\t\t\r\n',
  )
})

it('a cell that moved keeps its text, its line breaks and its whole number', async () => {
  const { sheet, save, exported } = await opened(
    'id,note\r\n1,x\r\n7028015141,"l1\nl2"\r\n1.50,"a\r\nb"\r\n',
  )
  sheet.deleteRow(1)
  expect(save()).toBe('id,note\r\n7028015141,"l1\nl2"\r\n1.5,"a\nb"\r\n')
  expect(exported()).toBe(save())
})

it('a JSON list saves back whole, line breaks included, wherever its rows go', async () => {
  const records = [
    { 'a\nb': 'l1\nl2', n: 1.5, s: '1', t: 'true', e: '' },
    { 'a\nb': 'c\r\nd', n: 2, s: '02', t: 'x', e: 'y' },
    { 'a\nb': 'end\r\n', n: null, s: 'z', t: 'z\n', e: 'l1l2' },
  ]
  const source = JSON.stringify(records)
  expect(jsonSavesWhole(source)).toBe(true)
  const { sheet, json } = await opened(jsonTableCsv(source)!, { delimiter: ',' })
  expect(json(source)).toEqual(records)
  sheet.getRange('B3').setValue(richText('5\napples'))
  expect(json(source)[1]).toEqual({ ...records[1], n: '5\napples' })
  sheet.deleteRow(1)
  expect(json(source)[0]).toEqual({ ...records[1], n: '5\napples' })
  expect(json(source)[1]).toMatchObject({ 'a\nb': 'end\r\n', t: 'z\n' })
})

it('random files come back byte for byte, and one edit changes one field', async () => {
  let seed = 20261222
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return (seed >>> 8) % below
  }
  const pick = <T>(list: readonly T[]) => list[random(list.length)]!
  const samples = Object.values(CASES)
    .flat()
    .map(([field]) => field.replace(/^"|"$/g, '').replace(/""/g, '"'))
  const field = () =>
    random(3)
      ? pick(samples)
      : Array.from({ length: random(7) }, () => pick([...'01579..,,;\t\n\r"\'=-+eE/%# abé'])).join(
          '',
        )
  const EDITS: [ICellData | string, (decimal: string) => string][] = [
    ['edited', () => 'edited'],
    // without the format a date had
    [{ v: 42.25, s: null }, (decimal) => `42${decimal}25`],
    [richText('new\ntext'), () => 'new\ntext'],
    ['', () => ''],
  ]
  for (let run = 0; run < 60; run++) {
    useRegionFormats(run % 2 ? 'DE' : undefined)
    const delimiter = regionCsvDelimiter()
    const columns = 1 + random(4)
    const rows = Array.from({ length: 1 + random(6) }, () => Array.from({ length: columns }, field))
    // the sheet's used range ends at the last filled row and column
    rows.push(Array.from({ length: columns }, () => 'end'))
    const text = csvFromDisplayRows(rows, delimiter)
    // a field quoted without need loses only the quotes
    const file = text.replace(/end/g, () => pick(['end', '"end"']))
    const { sheet, save } = await opened(file, { delimiter })
    expect(save(), JSON.stringify(file)).toBe(text)
    const [row, column] = [random(rows.length - 1), random(columns)]
    const [edit, out] = pick(EDITS)
    sheet.getRange(row, column).setValue(edit)
    rows[row]![column] = out(regionFormats().decimal)
    expect(save(), JSON.stringify([file, row, column, edit])).toBe(
      csvFromDisplayRows(rows, delimiter),
    )
    univers.pop()!.dispose()
  }
})
