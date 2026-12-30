// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV and TSV Save: what Save writes for a file the engine
// opened and the app's own load (patchWorksheetRange) put in a live sheet.
import { CustomCommandExecutionError, ICommandService, type ICellData } from '@univerjs/core'
import { SetFormulaCalculationResultMutation } from '@univerjs/engine-formula'
import { FontCache } from '@univerjs/engine-render'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonSavesWhole, jsonTableCsv } from '@gladoffice/sheets-core/json-table'
import { regionFormats, useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { csvField, regionCsvDelimiter } from '@gladoffice/sheets-core/csv-field'
import { parseCsv } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { awaitsResults, setManualCalculation, START_MUTATION } from '../src/renderer/calc-options'
import { calculateNowApplied, settleEdits } from '../src/renderer/calc-settle'
import { csvFromDisplayRows } from '../src/renderer/csv-export'
import { t } from '../src/renderer/i18n/locale'
import { handlePrint, type PageLayoutContext } from '../src/renderer/page-layout-actions'
import { workbookHtmlRequest } from '../src/renderer/table-export'
import { nextTask } from '@gladoffice/platform/yield-to-main'
import { disposeGrids, openedCsv as opened } from './helpers/live-grid'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

afterEach(() => {
  disposeGrids()
  useRegionFormats(undefined)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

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
      expect(await save()).toBe(file(cases.map(([field]) => field)))
      cases.forEach(([, edit], row) => {
        if (edit === SHORT_DATE) sheet.getRange(row, 0).setNumberFormat(regionFormats().shortDate)
        else if (edit !== undefined) sheet.getRange(row, 0).setValue(edit)
      })
      expect((await save()).replace(/\u00a0/g, ' ')).toBe(
        file(cases.map(([field, , out]) => out ?? field)),
      )
    })
})

describe('a saved CSV is written as its file is', () => {
  it.each<[string, string, string?]>([
    ['semicolons, LF', 'id;name;price\n007;"Ann; B";1.50\n008;a,b;2\n'],
    ['a sep= line and pipes', 'sep=|\r\nid|name\r\n1|"a|b"\r\n2|a,b;c\r\n'],
    ['every field quoted, a short row', '"id","zip"\n"1",""\n"2"\n'],
    ['CR alone', 'a,b\r1,2\r'],
    ['no last line end', 'a,b\n1,2'],
    ['a blank line, a blank last column and last rows', 'a,b,\n\n1,2,\n,,\n,,\n'],
    ['tabs, LF', 'a\tb\n1.50\t"x"\n', '\t'],
    ['text after a quoted part', 'a,b\n"x"y,"a""b"\n'],
  ])('%s', async (_what, file, delimiter) => {
    const { save } = await opened(file, { delimiter })
    expect(await save(delimiter ? 'tsv' : 'csv')).toBe(file)
  })

  it('edited fields and new rows too', async () => {
    const all = await opened('"id";"name"\n"1";"Ann"\n"2"\n')
    all.sheet.getRange('B2').setValue('Bo;b')
    all.sheet.getRange('A4').setValue(3)
    expect(await all.save()).toBe('"id";"name"\n"1";"Bo;b"\n"2"\n"3";\n')

    const texts = await opened('"name",n\n"Ann",1\n"B, c",2\n')
    texts.sheet.getRange('A2').setValue('Bob')
    texts.sheet.getRange('B2').setValue(5)
    texts.sheet.getRange('A3').setValue('Cy')
    expect(await texts.save()).toBe('"name",n\n"Bob",5\nCy,2\n')
  })

  it('a short row stays short, and a new or a deleted column is one in every row', async () => {
    const added = await opened('a;b\n1\n')
    added.sheet.getRange('C1').setValue('c')
    expect(await added.save()).toBe('a;b;c\n1;;\n')
    const deleted = await opened('a,b,c\n1\n2,3,\n')
    deleted.sheet.deleteColumn(1)
    expect(await deleted.save()).toBe('a,c\n1\n2,\n')
    const cleared = await opened('a,b\n1,2\n')
    cleared.sheet.getRange('A2:B2').clearContent()
    expect(await cleared.save()).toBe('a,b\n,\n')
    cleared.sheet.deleteRow(1)
    expect(await cleared.save()).toBe('a,b\n')
  })

  it('another delimiter in the other format, the values as the file has them', async () => {
    const { save } = await opened('sep=;\nid;n\n"007";1.50\n')
    expect(await save('tsv')).toBe('id\tn\r\n007\t1.50\r\n')
  })

  it.each([
    ['a comma decimal in the US', undefined, ',', 'n;d\n1,50;x\n1.234,5;y\n'],
    ['a point decimal in Germany', 'DE', '.', 'n,d\n1.50,x\n"1,234.5",y\n'],
  ])(
    '%s: untouched numbers as they are, edited ones with the decimal of the file',
    async (...of) => {
      const [, region, decimal, file] = of
      useRegionFormats(region)
      const { sheet, save } = await opened(file, { decimal })
      expect(await save()).toBe(file)
      sheet.getRange('A2').setValue(2.5)
      expect(await save()).toBe(file.replace(/1.50/, `2${decimal}5`))
      sheet.getRange('A2').setNumberFormat('#,##0.00')
      expect(await save()).toBe(file.replace(/1.50/, `2${decimal}5`))
    },
  )
})

it('an amount opens as a number in its format, and is saved as the file has it', async () => {
  useRegionFormats('GB')
  const file = 'n,d\n£5.50,x\n"(1,234)",x\n"-£1,234.50",x\n$5,x\n£6.00,x\n£5 each,x\n'
  const { sheet, save } = await opened(file)
  const values = [2, 3, 4, 5, 6, 7].map((row) => sheet.getRange(`A${row}`).getRawValue())
  expect(values).toEqual([5.5, -1234, -1234.5, 5, 6, '£5 each'])
  expect(sheet.getRange('A2').getNumberFormat()).toBe('"£"#,##0.00')
  expect(await save()).toBe(file)
  sheet.getRange('A2').setValue(7)
  expect(await save()).toBe(file.replace('£5.50', '£7.00'))
  // a form no format writes: an edited cell would be `-45`
  expect(await (await opened('n,d\n(45.00),x\n')).save()).toBe('n,d\n(45.00),x\n')
  useRegionFormats('IN')
  const rupees = await opened('n,d\n"₹1,23,456",x\n"1,23,456",x\n')
  expect(rupees.sheet.getRange('A2').getRawValue()).toBe(123456)
  expect(rupees.sheet.getRange('A3').getRawValue()).toBe(123456)
  expect(await rupees.save()).toBe('n,d\n"₹1,23,456",x\n"1,23,456",x\n')
})

it('en-US opens amounts as numbers too, and an untouched field is saved as the file has it', async () => {
  const fields: [field: string, value: string | number][] = [
    ['$5.50', 5.5],
    ['"1,234"', 1234],
    ['"1,234.5678"', 1234.5678],
    ['"(1,234)"', -1234],
    ['-$5.50', -5.5],
    ['($5.50)', -5.5],
    ['12%', 0.12],
    ['"1,2345"', '1,2345'],
    ['"12,34,567"', '12,34,567'],
    ['007', '007'],
    ['3/9/2016', '3/9/2016'],
    ['(555) 123-4567', '(555) 123-4567'],
  ]
  const file = `n,d\n${fields.map(([field]) => `${field},x\n`).join('')}`
  const { sheet, save } = await opened(file)
  const cell = (index: number) => sheet.getRange(`A${index + 2}`)
  expect(fields.map((_, index) => cell(index).getRawValue())).toEqual(fields.map(([, v]) => v))
  expect(cell(1).getNumberFormat()).toBe('#,##0')
  expect(await save()).toBe(file)
  sheet.getRange('B2').setValue('y')
  expect(await save()).toBe(file.replace('$5.50,x', '$5.50,y'))
  cell(1).setValue(2345)
  expect(await save()).toContain('\n"2,345",x\n')
})

it.each<[string, string | undefined, [field: string, value: number, saved: string][]]>([
  [
    'US',
    undefined,
    [
      ['1,234', 2345.67, '2345.67'],
      ['1,234', 2345, '2,345'],
      ['1,234.50', 0.125, '0.125'],
      ['12%', 0.125, '0.125'],
      ['12%', 0.13, '13%'],
      ['12.34%', 0.1235, '12.35%'],
      ['$5', 5.25, '5.25'],
      ['$5', 6, '$6'],
      ['(1,234)', -1.5, '-1.5'],
      ['08:30', 8.5 / 24 + 15 / 86_400, '08:30:15'],
      ['08:30', 9.25 / 24, '9:15'],
      // the format shows a time of day, `2:00`
      ['8:30', 26 / 24, '26:00:00'],
      // and a blank for the bracket a positive number has not, which only money is read with
      ['(1,234)', 319, '319'],
      ['($5.50)', 0.75, '$0.75\u00a0'],
      ['($5.50)', -0.75, '($0.75)'],
    ],
  ],
  [
    'DE',
    'DE',
    [
      ['1.234', 2345.67, '2345,67'],
      ['5 €', 5.25, '5,25'],
    ],
  ],
])(
  '%s: a number over a field keeps the format of the field only where it opens again as that number',
  async (_name, region, cases) => {
    useRegionFormats(region)
    const file = (fields: string[]) => fields.map((field) => `${field}\tx\n`).join('')
    const { sheet, save } = await opened(file(cases.map(([field]) => field)), { delimiter: '\t' })
    cases.forEach(([, value], row) => sheet.getRange(row, 0).setValue(value))
    const text = await save('tsv')
    expect(text).toBe(file(cases.map(([, , saved]) => saved)))
    const reopened = await opened(text, { delimiter: '\t' })
    cases.forEach(([field, value], row) =>
      expect(reopened.sheet.getRange(row, 0).getRawValue(), field).toBeCloseTo(value, 12),
    )
  },
)

it('a date with a time over a date is saved with its time', async () => {
  useRegionFormats('GB')
  const { sheet, save } = await opened('9/3/2016\tx\n9/3/2016\tx\n', { delimiter: '\t' })
  sheet.getRange('A1').setValue(42565.75)
  sheet.getRange('A2').setValue(42565)
  expect(await save('tsv')).toBe('2016-07-14T18:00:00\tx\n14/07/2016\tx\n')
})

it('an amount moved as a value keeps every decimal', async () => {
  useRegionFormats('GB')
  const { sheet, save } = await opened('n,d\n£1.859,x\n£2.50,x\n')
  const matrix = sheet.getSheet().getCellMatrix()
  sheet
    .getRange('A2:A3')
    .setValues([2, 1].map((row) => [structuredClone(matrix.getValue(row, 0)!)]))
  expect(await save()).toBe('n,d\n£2.50,x\n£1.859,x\n')
})

it('hours open as times, and are saved as the file has them', async () => {
  useRegionFormats('GB')
  const { sheet, save } = await opened('n,d\n08:30,x\n25:30,x\n')
  expect(sheet.getRange('A2').getRawValue()).toBe(8.5 / 24)
  expect(sheet.getRange('A3').getRawValue()).toBe(1.0625)
  expect(await save()).toBe('n,d\n08:30,x\n25:30,x\n')
})

it('a file keeps its own delimiter rules: TSV, and a new row and column', async () => {
  const tsv = await opened('a\tb\r\n1.50\t"l1\nl2"\r\nx,y\t2\r\n', { delimiter: '\t' })
  tsv.sheet.getRange('C1').setValue(richText('new column'))
  tsv.sheet.getRange('A4').setValue(richText('new\nrow'))
  expect(await tsv.save('tsv')).toBe(
    'a\tb\tnew column\r\n1.50\t"l1\nl2"\t\r\nx,y\t2\t\r\n"new\nrow"\t\t\r\n',
  )
})

it('a cell that moved keeps its text, its line breaks and its whole number', async () => {
  const { sheet, save, exported } = await opened(
    'id,note\r\n1,x\r\n7028015141,"l1\nl2"\r\n1.50,"a\r\nb"\r\n',
  )
  sheet.deleteRow(1)
  expect(await save()).toBe('id,note\r\n7028015141,"l1\nl2"\r\n1.50,"a\r\nb"\r\n')
  expect(await exported()).toBe('id,note\r\n7028015141,"l1\nl2"\r\n1.5,"a\nb"\r\n')
  // edited where it moved to
  sheet.getRange('A3').setValue(2.5)
  expect(await save()).toBe('id,note\r\n7028015141,"l1\nl2"\r\n2.5,"a\r\nb"\r\n')
})

it('the app notes a deleted row, a sort and its Undo for the save', async () => {
  const f = ribbonOpsFixture()
  Object.assign(f.state.file, { textDelimiter: ',' })
  f.sheet().deleteRow(0)
  const range = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 1 }
  await f.runtime.univerAPI.executeCommand('sheet.command.reorder-range', {
    unitId: f.workbook.getId(),
    subUnitId: 'data',
    range,
    order: { 0: 1, 1: 2, 2: 0 },
  })
  await f.runtime.univerAPI.undo()
  await settle()
  expect(f.state.editJournal.cellMoves.get('data')).toMatchObject([
    { kind: 'remove-rows', index: 0, count: 1 },
    { kind: 'sort', range, from: Int32Array.of(1, 2, 0) },
    { kind: 'sort', range, from: Int32Array.of(2, 0, 1) },
  ])
  f.dispose()
})

it('any mix of inserts, deletes, moves, sorts and edits writes each cell as its own field', async () => {
  let seed = 20261223
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return (seed >>> 8) % below
  }
  // several spellings of one value, so a field taken from another cell shows
  const FIELDS = ['1.5', '1.50', '1.500', '2', '2.0', '1e5', '100000', '007', 'x', 'a\r\nb']
  // without the blank last rows and columns a sort can leave in the used range
  const filled = (rows: string[][]) =>
    rows
      .map((row) => row.join('|').replace(/\|+$/, ''))
      .join('\n')
      .trimEnd()
  for (let run = 0; run < 40; run++) {
    const columns = 2 + random(3)
    const rows = Array.from({ length: 4 + random(5) }, () =>
      Array.from({ length: columns }, () => FIELDS[random(FIELDS.length)]!),
    )
    const file = csvFromDisplayRows(rows)
    const { runtime, sheet, save } = await opened(file)
    const steps: string[] = []
    for (let step = 0; step < 6; step++) {
      const [width, height] = [rows[0]!.length, rows.length]
      const [row, column, count] = [random(height), random(width), 1 + random(2)]
      const action = random(7)
      steps.push(`${action}:${row}:${column}:${count}`)
      if (action === 0) {
        sheet.insertRowsBefore(row, count)
        rows.splice(row, 0, ...Array.from({ length: count }, () => Array(width).fill('')))
      } else if (action === 1 && height > 3) {
        sheet.deleteRow(row)
        rows.splice(row, 1)
      } else if (action === 2) {
        sheet.insertColumnBefore(column)
        for (const cells of rows) cells.splice(column, 0, '')
      } else if (action === 3 && width > 1) {
        sheet.deleteColumn(column)
        for (const cells of rows) cells.splice(column, 1)
      } else if (action === 4 && row > 0) {
        sheet.moveRows(sheet.getRange(row, 0), 0)
        rows.unshift(...rows.splice(row, 1))
      } else if (action === 5) {
        // the columns up to this one sorted, the rest left where they are
        const from = rows.map((_, at) => at)
        for (let at = height - 1; at > 0; at--) {
          const other = random(at + 1)
          ;[from[at], from[other]] = [from[other]!, from[at]!]
        }
        const range = { startRow: 0, endRow: height - 1, startColumn: 0, endColumn: column }
        const done = runtime.univerAPI.syncExecuteCommand('sheet.command.reorder-range', {
          unitId: 'book',
          subUnitId: sheet.getSheetId(),
          range,
          order: Object.fromEntries(from.entries()),
        })
        expect(done).toBe(true)
        const before = rows.map((cells) => [...cells])
        for (const [at, cells] of rows.entries())
          for (let c = 0; c <= column; c++) cells[c] = before[from[at]!]![c]!
      } else {
        const value = `edit ${step}`
        sheet.getRange(row, column).setValue(value)
        rows[row]![column] = value
      }
      expect(filled(parseCsv(await save(), ',', true)), JSON.stringify([file, steps])).toEqual(
        filled(rows),
      )
    }
    // the load itself is an undo step too
    for (const _ of steps) await runtime.univerAPI.undo()
    expect(await save(), JSON.stringify([file, steps, 'undone'])).toBe(file)
    disposeGrids()
  }
})

it('a wrapped cell with line breaks saves its text: moved, edited, or a formula result', async () => {
  const source = JSON.stringify([
    { n: 1, note: 'x' },
    { n: 2, note: 'l1\nl2' },
  ])
  const { sheet, save, exported, json } = await opened(jsonTableCsv(source)!, { delimiter: ',' })
  sheet.getRange('B1:B3').setWrap(true)
  sheet.deleteRow(1)
  const saved = async () => [await save(), await save('tsv'), await exported(), await json(source)]
  const all = (note: string) => [
    `n,note\r\n2,"${note}"\r\n`,
    `n\tnote\r\n2\t"${note}"\r\n`,
    `n,note\r\n2,"${note}"\r\n`,
    [{ n: 2, note }],
  ]
  expect(await saved()).toEqual(all('l1\nl2'))
  sheet.getRange('B2').setValue({ v: 'm1\n\nm2', t: 1 })
  expect(await saved()).toEqual(all('m1\n\nm2'))
  sheet.getRange('B2').setValue({ f: '="r1"&CHAR(10)&"r2"', v: 'r1\nr2', t: 1 })
  expect(await saved()).toEqual(all('r1\nr2'))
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
  expect(await json(source)).toEqual(records)
  sheet.getRange('B3').setValue(richText('5\napples'))
  expect((await json(source))[1]).toEqual({ ...records[1], n: '5\napples' })
  sheet.deleteRow(1)
  expect((await json(source))[0]).toEqual({ ...records[1], n: '5\napples' })
  expect((await json(source))[1]).toMatchObject({ 'a\nb': 'end\r\n', t: 'z\n' })
})

it('a long sheet is read in slices, and an edit made meanwhile is in the text whole', async () => {
  const rows = Array.from({ length: 600 }, (_, row) => [`r${row}`, `${row}.5`, 'x'])
  const source = csvFromDisplayRows([['name', 'n', 'z'], ...rows])
  const { runtime, sheet, exported, json } = await opened(source)
  const records = rows.map(([name, n, z]) => ({ name, n: Number(n), z }))
  // each clock reading ends a slice
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 100))
  for (const [read, before, after] of [
    [exported, source, source.replaceAll('x', 'y')],
    [() => json('[]'), records, records.map((record) => ({ ...record, z: 'y' }))],
  ] as const) {
    let turns = 0
    let reading = true
    const others = (async () => {
      for (; reading; turns++) await nextTask()
    })()
    expect(await read()).toEqual(before)
    expect(turns).toBeGreaterThan(20)
    // the whole last column, once the first rows are read
    const text = read()
    for (let turn = 0; turn < 10; turn++) await nextTask()
    sheet.getRange(1, 2, rows.length, 1).setValues(rows.map(() => ['y']))
    expect(await text).toEqual(after)
    reading = false
    await others
    await runtime.univerAPI.undo()
  }
})

it('a row inserted while a save reads leaves every other field as the file has it', async () => {
  const lines = Array.from({ length: 600 }, (_, row) => `${row}.50,end\r\n`)
  const { sheet, save } = await opened(lines.join(''))
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 100))
  const text = save()
  for (let turn = 0; turn < 10; turn++) await nextTask()
  sheet.insertRowBefore(2)
  expect(await text).toBe([...lines.slice(0, 2), ',\r\n', ...lines.slice(2)].join(''))
})

describe('an edit while a sheet with formulas is read', () => {
  /** 300 rows under a heading: a number, its double, and ten times the number in A3 */
  async function calculated() {
    const values: (number | null)[] = Array.from({ length: 300 }, (_, row) => row)
    const grid = await opened(`n,double,tens\r\n${values.map((n) => `${n},,\r\n`).join('')}`, {
      calculates: true,
    })
    grid.sheet
      .getRange(1, 1, values.length, 2)
      .setValues(values.map((_, row) => [{ f: `=A${row + 2}*2` }, { f: '=$A$3*10' }]))
    await calculateNowApplied(grid.runtime)
    const commands = grid.runtime.univer.__getInjector().get(ICommandService)
    // each clock reading ends a slice
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 100))
    /** what `read` gives when `edit` comes once the first rows are read */
    const during = async <T>(read: () => Promise<T>, edit: () => void) => {
      const text = read()
      for (let turn = 0; turn < 8; turn++) await nextTask()
      edit()
      return text
    }
    return { ...grid, values, commands, during }
  }
  /** the CSV of these numbers, an inserted row empty */
  const csv = (values: (number | null)[], third: number) =>
    `n,double,tens\r\n${values
      .map((n) => (n === null ? ',,\r\n' : `${n},${n * 2},${third * 10}\r\n`))
      .join('')}`

  it('a value set meanwhile is in the CSV and the JSON with the results it gives', async () => {
    const { sheet, values, exported, json, during } = await calculated()
    values[1] = 7
    expect(await during(exported, () => sheet.getRange('A3').setValue(7))).toBe(csv(values, 7))
    values[1] = 8
    expect(
      await during(
        () => json('[]'),
        () => sheet.getRange('A3').setValue(8),
      ),
    ).toEqual(values.map((n) => ({ n, double: n! * 2, tens: 80 })))
  })

  it('a row inserted meanwhile leaves no formula without its result', async () => {
    const { sheet, values, exported, during } = await calculated()
    values.splice(1, 0, null)
    expect(await during(exported, () => sheet.insertRowBefore(2))).toBe(csv(values, 1))
  })

  it('an edit while the first one calculates is waited for too', async () => {
    const { sheet, values, commands, exported, during } = await calculated()
    const second = commands.onCommandExecuted(({ id }) => {
      // the calculation has read the cells: this edit comes too late for it
      if (id !== SetFormulaCalculationResultMutation.id) return
      second.dispose()
      sheet.getRange('A3').setValue(8)
    })
    values[1] = 8
    expect(await during(exported, () => sheet.getRange('A3').setValue(7))).toBe(csv(values, 8))
  })

  it('Manual calculation writes the results the sheet shows', async () => {
    const { runtime, sheet, values, exported, during } = await calculated()
    setManualCalculation(runtime, true)
    const before = csv(values, 1)
    expect(await during(exported, () => sheet.getRange('A3').setValue(7))).toBe(
      before.replace('\r\n1,2,', '\r\n7,2,'),
    )
  })

  /** Print's context, what it says, and the pages it hands to the print dialog */
  function printing(ctx: Awaited<ReturnType<typeof calculated>>['ctx']) {
    vi.spyOn(FontCache, 'getMeasureText').mockReturnValue({ width: 7 } as never)
    const said: string[] = []
    const pages: string[] = []
    vi.stubGlobal('desktopApi', {
      printWorkbook: async ({ html }: { html: string }) => ({ ok: pages.push(html) > 0 }),
    })
    const layout = { ...ctx, setMessage: (message: string) => said.push(message) }
    return { said, pages, print: () => handlePrint(layout as unknown as PageLayoutContext) }
  }
  const neverCalculates = (commands: ICommandService) =>
    commands.beforeCommandExecuted(({ id }) => {
      if (id === START_MUTATION) throw new CustomCommandExecutionError('never calculates')
    })

  it('a value entered just before a save, an export or Print is there with its results', async () => {
    const { ctx, sheet, values, save, json } = await calculated()
    const { print, pages } = printing(ctx)
    const enter = (value: number) => sheet.getRange('A3').setValue((values[1] = value))
    enter(7)
    expect(await save()).toBe(csv(values, 7))
    enter(8)
    expect((await json('[]'))[1]).toEqual({ n: 8, double: 16, tens: 80 })
    enter(9)
    expect(await workbookHtmlRequest(ctx)).toMatchObject({
      content: expect.stringMatching(/>9<\/td><td[^>]*>18<\/td><td[^>]*>90<\/td>/),
    })
    enter(6)
    // pressed again before the results are there: one dialog
    expect(await Promise.all([print(), print()])).toEqual([true, false])
    expect(pages).toEqual([expect.stringMatching(/>6<\/td><td[^>]*>12<\/td><td[^>]*>60<\/td>/)])
  })

  it('an edit waits for its own calculation, and a full one runs only when none begins', async () => {
    const { sheet, values, commands, save } = await calculated()
    let full = 0
    let held = false
    commands.beforeCommandExecuted(({ id, params }) => {
      if (id !== START_MUTATION) return
      if ((params as { forceCalculation?: boolean }).forceCalculation) full += 1
      else if (held) throw new CustomCommandExecutionError('held')
    })
    sheet.getRange('A3').setValue((values[1] = 7))
    expect(await save()).toBe(csv(values, 7))
    expect(full).toBe(0)
    held = true
    sheet.getRange('A3').setValue((values[1] = 8))
    expect(await save()).toBe(csv(values, 8))
    expect(full).toBe(1)
  })

  it("a large workbook's edit waits for the engine that calculates it", async () => {
    const { runtime } = await calculated()
    const recalc = { timer: 1 as unknown, running: false }
    const state = { recalc, editJournal: { cells: new Map() } }
    const settled = () => settleEdits(runtime, state as never)
    // nothing edited: the file's results are right
    expect(await settled()).toBe(true)
    state.editJournal.cells.set('s', new Map())
    let done = false
    const waiting = settled().then(() => (done = true))
    await new Promise((resolve) => setTimeout(resolve, 60))
    Object.assign(recalc, { timer: null, running: true })
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(done).toBe(false)
    recalc.running = false
    expect(await waiting).toBe(true)
  })

  it('a change of format has no results to wait for', async () => {
    const { runtime, sheet } = await calculated()
    sheet.getRange('A3').setFontWeight('bold')
    expect(awaitsResults(runtime, null)).toBe(false)
    sheet.getRange('A3').setValue(7)
    expect(awaitsResults(runtime, null)).toBe(true)
    await calculateNowApplied(runtime)
    expect(awaitsResults(runtime, null)).toBe(false)
  })

  it('Print and Export HTML stop when the results do not come in 30 seconds', async () => {
    const { ctx, sheet, commands } = await calculated()
    const { print, pages, said } = printing(ctx)
    neverCalculates(commands)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    sheet.getRange('A3').setValue(7)
    const printed = print()
    const html = workbookHtmlRequest(ctx)
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await printed).toBe(false)
    expect(said).toEqual([t('appPrintPreparing'), t('appPrintFailed')])
    expect(pages).toEqual([])
    expect(await html).toBe(t('appHtmlExportFailed'))
  })

  it('results that do not come in 30 seconds refuse the file', async () => {
    const { sheet, commands, exported, during } = await calculated()
    neverCalculates(commands)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const text = during(exported, () => sheet.getRange('A3').setValue(7))
    const refused = expect(text).rejects.toThrow('Unable to export the CSV.')
    for (let turn = 0; turn < 40; turn++) await nextTask()
    await vi.advanceTimersByTimeAsync(31_000)
    await refused
  })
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
    const delimiter = pick([',', ';', '|'])
    const [end, last, quotes] = [pick(['\n', '\r\n', '\r']), random(3), random(3)]
    const columns = 1 + random(4)
    // no needless quotes, some, or all
    const written = () => csvField(field(), delimiter, quotes === 2 || (quotes === 1 && !random(3)))
    // rows of any length: a short one stays short
    const rows = Array.from({ length: 1 + random(6) }, () =>
      Array.from({ length: 1 + random(columns) }, written),
    )
    rows.push(Array.from({ length: columns }, () => 'end'))
    const whole = () => {
      const text = rows.map((row) => row.join(delimiter)).join(end)
      return `${run % 5 ? '' : `sep=${delimiter}\r\n`}${text}${last ? end : ''}`
    }
    const file = whole()
    const { sheet, save } = await opened(file, { delimiter })
    expect(await save(), JSON.stringify(file)).toBe(file)
    const row = random(rows.length - 1)
    const column = random(rows[row]!.length)
    const [edit, out] = pick(EDITS)
    sheet.getRange(row, column).setValue(edit)
    const saved = await save()
    const files = [false, true].map((always) => {
      rows[row]![column] = csvField(out(regionFormats().decimal), delimiter, always)
      return whole()
    })
    expect(files, JSON.stringify([file, row, column, edit, saved])).toContain(saved)
    disposeGrids()
  }
})
