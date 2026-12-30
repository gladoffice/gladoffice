// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV and TSV Save: a file of which the grid has only the rows
// near the screen.
import { afterEach, expect, it, vi } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import { preloadEntireWorkbook } from '../src/renderer/univer-sync'
import { textRequest } from '../src/web/text-save'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(async () => {
  await closeWorkbooks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const setMessage = () => {}

it('an edited file over 50,000 cells is saved with every row', async () => {
  const lines = Array.from({ length: 12_000 }, (_, at) => `${at + 1},1.50,x,,y`)
  const text = lines.join('\n')
  const { runtime, state } = await liveWorkbook(new TextEncoder().encode(text), 'rows.csv')
  expect(state().flags.preloadComplete).toBe(false)
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
  sheet.getRange('B2').setValue(7)
  sheet.getRange('C11001').setValue('far')
  lines[1] = '2,7,x,,y'
  lines[11_000] = '11001,1.50,far,,y'
  const lazyWorkbookRef = { current: state() }
  const saved = await textRequest(
    { univerRef: { current: runtime }, lazyWorkbookRef, setMessage },
    'csv',
    text,
    () => preloadEntireWorkbook(runtime, lazyWorkbookRef, setMessage),
  )
  expect(saved).toMatchObject({ content: lines.join('\n') })
}, 120_000)

it('a file too large to load in full says so, and loads nothing', async () => {
  const file = { sheets: [{ rowCount: 60_000, columnCount: 5 }] }
  const current = { file, flags: {} } as unknown as LazyWorkbookState
  const context = { univerRef: { current: null }, lazyWorkbookRef: { current }, setMessage }
  const fullLoad = vi.fn()
  expect(await textRequest(context, 'csv', undefined, fullLoad)).toBe(t('appCsvExportTooLarge'))
  expect(fullLoad).not.toHaveBeenCalled()
})
