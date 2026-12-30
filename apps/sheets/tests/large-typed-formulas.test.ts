// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, A formula entered in a large workbook: one the grid has only
// the rows near the screen of.
import { LifecycleService, LifecycleStages } from '@univerjs/core'
import JSZip from 'jszip'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { calculateNow, setManualCalculation } from '../src/renderer/calc-options'
import { settleEdits } from '../src/renderer/calc-settle'
import { t } from '../src/renderer/i18n/locale'
import { isCellStillLoading } from '../src/renderer/univer-sync/shown-cells'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(async () => {
  await closeWorkbooks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const ROWS = 12_000
const numbers = Array.from({ length: ROWS }, (_, at) => at + 1)
const SUM = (ROWS * (ROWS + 1)) / 2
const csv = () =>
  new TextEncoder().encode(['n,a,b,c,d', ...numbers.map((n) => `${n},1,1,1,1`)].join('\n'))

/** The same cells; `more` ends the first row, A11001 is empty with `gap`. */
async function xlsx(more = '', gap = false): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await blankXlsxBuffer('Sheet1'))
  const part = 'xl/worksheets/sheet1.xml'
  const rows = numbers.map((n) => {
    const ones = ['B', 'C', 'D', 'E'].map((column) => `<c r="${column}${n + 1}"><v>1</v></c>`)
    const first = gap && n === 11_000 ? '' : `<c r="A${n + 1}"><v>${n}</v></c>`
    return `<row r="${n + 1}">${first}${ones.join('')}</row>`
  })
  const data = `<sheetData><row r="1"><c r="A1"><v>0</v></c>${more}</row>${rows.join('')}</sheetData>`
  const xml = await zip.file(part)!.async('string')
  zip.file(
    part,
    xml
      .replace(/<dimension[^>]*>/, `<dimension ref="A1:E${ROWS + 1}"/>`)
      .replace(/<sheetData\s*\/>|<sheetData>.*<\/sheetData>/s, data),
  )
  return zip.generateAsync({ type: 'uint8array' })
}

async function open(bytes: Uint8Array, name: string) {
  const book = await liveWorkbook(bytes, name)
  // the grid is drawn, as when the App loads a workbook in full
  book.runtime.univer.__getInjector().get(LifecycleService).stage = LifecycleStages.Steady
  const sheet = book.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  expect(book.state().formulaMode).toBe(false)
  expect(book.state().loadedRanges.get(sheet.getSheetId())!.endRow).toBeLessThan(2000)
  const enter = (a1: string, value: string | number) => sheet.getRange(a1).setValue(value)
  const value = (a1: string) => sheet.getRange(a1).getRawValue()
  const values = (...cells: string[]) => cells.map(value)
  /** once the results of the edits are there, as an export waits for them */
  const settled = () =>
    vi.waitFor(async () => expect(await settleEdits(book.runtime, book.state())).toBe(true), 90_000)
  /** every value G1 had */
  const seen = new Set<unknown>()
  book.runtime.univerAPI.addEvent(book.runtime.univerAPI.Event.CommandExecuted, () => {
    seen.add(value('G1'))
  })
  return { ...book, active: sheet, enter, value, values, settled, seen }
}
const numbersOf = (seen: Set<unknown>) => [...seen].filter((one) => typeof one === 'number')

describe('a formula entered in a workbook over 50,000 cells', () => {
  it.each([
    ['a CSV', 'rows.csv', async () => csv()],
    ['a workbook without formulas', 'rows.xlsx', () => xlsx()],
    [
      'a workbook the grid does not calculate',
      'name.xlsx',
      () => xlsx('<c r="C1"><f>SUM(A2:A12001)+N(nowhere)</f><v>3</v></c>'),
    ],
  ])(
    'has the sum of every row in %s, and no other number before',
    async (_, name, bytes) => {
      const { enter, values, settled, seen, state } = await open(await bytes(), name)
      enter('G4', '=A3+A4')
      await settled()
      expect(values('G4')).toEqual([5])
      expect(state().flags.preloadRunning || state().flags.preloadComplete).toBe(false)
      enter('G1', `=SUM(A2:A${ROWS + 1})`)
      enter('G2', '=COUNT(A:A)')
      enter('G3', '=G1*2')
      await settled()
      const count = name === 'rows.csv' ? ROWS : ROWS + 1
      expect(values('G1', 'G2', 'G3')).toEqual([SUM, count, SUM * 2])
      expect(numbersOf(seen)).toEqual([SUM])
      expect(seen).toContain('#GETTING_DATA')
      // a row near the screen, then one that was in the file alone and held 11,000
      enter('A2', 101)
      await settled()
      expect(values('G1', 'G3')).toEqual([SUM + 100, SUM * 2 + 200])
      enter('A11001', 11_500)
      await settled()
      expect(values('G1', 'G2', 'G3')).toEqual([SUM + 600, count, SUM * 2 + 1200])
    },
    300_000,
  )

  it('gives every kind of result, also over a formula of the file and after a sheet is renamed', async () => {
    const { enter, values, settled, active } = await open(
      await xlsx('<c r="C1"><f>SUM(A11000:A11002)</f><v>22000</v></c>', true),
      'few.xlsx',
    )
    enter('G1', '=sum(a2:a12001)')
    enter('G2', '=IFERROR(Sheet1!A12001,99)')
    enter('G3', '=A12001>1')
    enter('G4', '=ISLOGICAL(G3)')
    enter('G5', '=TYPE(G3)')
    enter('G6', '=C1*2')
    enter('G7', '=COUNTIF(A2:A12001,">10")')
    enter('G8', '=LET(num,2,num+1)')
    await settled()
    const cells = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8']
    const results = [SUM - 11_000, 12_000, 1, 1, 4, 44_000, 11_989, 3]
    expect(values(...cells).map(Number)).toEqual(results)
    active.setName('Data')
    await settled()
    expect(values(...cells).map(Number)).toEqual(results)
  }, 300_000)

  it('is calculated in Manual calculation after one Calculate Now', async () => {
    const { enter, value, runtime } = await open(csv(), 'rows.csv')
    setManualCalculation(runtime, true)
    enter('G1', '=SUM(B2:B12001)')
    calculateNow(runtime)
    await vi.waitFor(() => expect(value('G1')).toBe(ROWS), 90_000)
  }, 300_000)

  it('is undone while the workbook loads, and saved while it loads', async () => {
    const { enter, value, runtime, save, settled, state, seen } = await open(await xlsx(), 'a.xlsx')
    enter('H1', '=SUM(A2:A12001)')
    enter('G1', '=SUM(A2:A12001)')
    await vi.waitFor(() => expect(state().flags.preloadRunning).toBe(true), 10_000)
    // the rows near the screen still take typing, those to come do not
    const [sheet] = state().file.sheets
    expect(isCellStillLoading(state(), sheet!, 1, 0)).toBe(false)
    expect(isCellStillLoading(state(), sheet!, 11_000, 0)).toBe(true)
    const saving = save()
    await runtime.univerAPI.undo()
    const zip = await JSZip.loadAsync(await saving)
    const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(xml).toMatch(/<c r="H1"[^>]*><f>SUM\(A2:A12001\)<\/f>/)
    expect(xml).not.toContain('GETTING_DATA')
    await settled()
    expect([value('G1') ?? null, value('H1')]).toEqual([null, SUM])
    expect(numbersOf(seen)).toEqual([])
  }, 300_000)

  it('is #N/A with the message where the workbook is too large to load', async () => {
    const { enter, value, settled, messages, state } = await open(csv(), 'rows.csv')
    const { sheets } = state().file
    ;(sheets as unknown[]).push({ ...sheets[0], id: 'far', name: 'Far', rowCount: 300_000 })
    enter('G1', '=SUM(A2:A12001)')
    enter('G2', '=A3+A4')
    await settled()
    expect([value('G1'), value('G2')]).toEqual(['#N/A', 5])
    expect(messages).toContain(t('appFormulaRecordedPartial'))
    expect(state().flags.preloadRunning).toBe(false)
  }, 300_000)
})
