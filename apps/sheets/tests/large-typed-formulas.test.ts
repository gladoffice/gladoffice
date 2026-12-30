// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, An edit's results: a formula typed into a workbook of which
// the grid has only the rows near the screen.
import JSZip from 'jszip'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { settleEdits } from '../src/renderer/calc-settle'
import { t } from '../src/renderer/i18n/locale'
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

/** The same cells; `more` ends the first row. */
async function xlsx(more = ''): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await blankXlsxBuffer('Sheet1'))
  const part = 'xl/worksheets/sheet1.xml'
  const rows = numbers.map((n) => {
    const ones = ['B', 'C', 'D', 'E'].map((column) => `<c r="${column}${n + 1}"><v>1</v></c>`)
    return `<row r="${n + 1}"><c r="A${n + 1}"><v>${n}</v></c>${ones.join('')}</row>`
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
  const tab = book.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().getSheetName()
  expect(book.state().formulaMode).toBe(false)
  expect(book.state().loadedRanges.get(book.at(tab).subUnitId)!.endRow).toBeLessThan(2000)
  const enter = (a1: string, value: string | number) => book.sheet(tab).getRange(a1).setValue(value)
  const value = (a1: string) => book.sheet(tab).getRange(a1).getRawValue()
  /** once the results of the edits are there, as a save waits for them */
  const settled = () =>
    vi.waitFor(async () => expect(await settleEdits(book.runtime, book.state())).toBe(true), 90_000)
  return { ...book, tab, enter, value, settled }
}

describe('a formula typed into a workbook over 50,000 cells', () => {
  it.each([
    ['a CSV', 'rows.csv', async () => csv()],
    ['a workbook without formulas', 'rows.xlsx', () => xlsx()],
    [
      'a workbook with few formulas',
      'few.xlsx',
      () => xlsx('<c r="C1"><f>SUM(A2:A3)</f><v>3</v></c>'),
    ],
    [
      'a workbook the grid does not calculate',
      'name.xlsx',
      () => xlsx('<c r="C1"><f>SUM(A2:A12001)+N(nowhere)</f><v>3</v></c>'),
    ],
  ])(
    'has the sum of every row in %s',
    async (_, name, bytes) => {
      const { enter, value, settled, messages } = await open(await bytes(), name)
      enter('G1', `=SUM(A2:A${ROWS + 1})`)
      enter('G2', '=COUNT(A:A)')
      enter('G3', '=G1*2')
      enter('G4', '=A3+A4')
      await settled()
      const count = name === 'rows.csv' ? ROWS : ROWS + 1
      expect(['G1', 'G2', 'G3', 'G4'].map(value)).toEqual([SUM, count, SUM * 2, 5])
      expect(messages).not.toContain(t('appFormulaRecordedPartial'))

      // a loaded row, then one the grid does not have
      enter('A2', 101)
      await settled()
      expect(['G1', 'G3'].map(value)).toEqual([SUM + 100, SUM * 2 + 200])
      // it held 11,000
      enter('A11001', 11_500)
      await settled()
      expect(['G1', 'G2', 'G3'].map(value)).toEqual([SUM + 600, count, SUM * 2 + 1200])
    },
    300_000,
  )

  it('never shows the sum of the loaded rows: a wait, and #N/A with the message where the engine cannot calculate', async () => {
    const { enter, value, settled, messages, runtime, sheet, tab } = await open(csv(), 'rows.csv')
    const seen = new Set<unknown>()
    runtime.univerAPI.addEvent(runtime.univerAPI.Event.CommandExecuted, () => {
      seen.add(value('G1'))
    })
    enter('G1', `=SUM(A2:A${ROWS + 1})`)
    await settled()
    expect(value('G1')).toBe(SUM)
    expect([...seen].filter((one) => typeof one === 'number')).toEqual([SUM])
    expect(seen).toContain('#GETTING_DATA')

    // the engine reads the file, whose rows are elsewhere now
    sheet(tab).insertRowBefore(2)
    await vi.waitFor(() => expect(value('G1')).toBe('#N/A'), 10_000)
    expect(messages).toContain(t('appFormulaRecordedPartial'))
    enter('G5', '=A4+A5')
    await vi.waitFor(() => expect(value('G5')).toBe(5), 10_000)
  }, 300_000)
})
