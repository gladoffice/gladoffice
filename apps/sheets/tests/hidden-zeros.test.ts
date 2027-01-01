// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Zeros a sheet hides (docs/spec/editors/spreadsheet.md)
import { afterEach, expect, it } from 'vitest'
import { recordSheetDuplicate } from '../src/renderer/edit-journal'
import { computedValue, hidesZeros, installHiddenZeros } from '../src/renderer/hidden-zeros'
import { buildSheetPrintPayload, type PrintWorksheet } from '../src/renderer/print-html'
import { resolveEffectivePageSetup } from '../src/renderer/print-settings'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import { parityWorkbook } from './parity-workbook'

const undo: { dispose(): void }[] = []
afterEach(() => {
  for (const one of undo.splice(0)) one.dispose()
})

function boot(showZeros?: boolean) {
  const cells = { 0: { 0: { v: 0 }, 1: { v: 5 }, 2: { v: 0, t: 3 }, 3: { v: '0', t: 1 } } }
  const book = parityWorkbook(cells, false, { numberFormats: true })
  const sheets = [{ id: 'sheet-1', showZeros }] as LazyWorkbookState['file']['sheets']
  const state = { file: { ...book.state.file, sheets }, editJournal: book.state.editJournal }
  undo.push(installHiddenZeros(book.runtime, { current: state }), book)
  return { ...book, hiding: state }
}
const shown = ({ sheet }: ReturnType<typeof boot>) =>
  sheet.getRange('A1:D1').getDisplayValues()[0]!.map(String)

it('a sheet that hides zeros shows their cells blank in the grid and in print', () => {
  const book = boot(false)
  // C1 is FALSE, kept as 0, and D1 the text "0"
  expect(shown(book)).toEqual(['', '5', '0', '0'])
  book.sheet.getRange('A1').setNumberFormat('0.00')
  expect(shown(book)[0]).toBe('')
  // the cell keeps its zero
  expect(computedValue(book.sheet.getRange('A1'))).toBe(0)
  const { html } = buildSheetPrintPayload(
    book.sheet as unknown as PrintWorksheet,
    resolveEffectivePageSetup({}, null, null),
    'book',
    'Data',
  )
  expect(html).toContain('>5</td>')
  expect(html).not.toContain('>0.00</td>')
})

it('other sheets show their zeros', () => {
  expect(shown(boot())[0]).toBe('0')
})

it('a copy of a sheet that hides zeros hides them too', () => {
  const { hiding } = boot(false)
  recordSheetDuplicate(hiding.editJournal, 'copy', 'Copy', 'sheet-1')
  expect(hidesZeros(hiding, 'copy')).toBe(true)
  expect(hidesZeros(hiding, 'other')).toBe(false)
})
