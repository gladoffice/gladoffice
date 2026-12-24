// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV delimiter: an ambiguous open's notice
import { afterEach, expect, it, vi } from 'vitest'
import type { ToastData } from '@gladoffice/ui/toast-bus'

const toasts = vi.hoisted(() => [] as ToastData[])
vi.mock('@gladoffice/ui/toast-bus', () => ({
  showToast: (text: string, kind: ToastData['kind'], _error: unknown, more = {}) =>
    toasts.push({ text, kind, ...more }),
}))
const { inspectWorkbook } = await import('../src/renderer/app/inspect-workbook')

afterEach(() => {
  toasts.length = 0
  delete (window as { desktopApi?: unknown }).desktopApi
})

function opener(opened: Record<string, unknown>, reopened: Record<string, unknown>) {
  const reopenText = vi.fn(async () => reopened)
  ;(window as { desktopApi?: unknown }).desktopApi = {
    selectWorkbook: async () => opened,
    reopenText,
  }
  let loaded = (): void => {}
  const openLazyWorkbook = vi.fn(
    async (_file: unknown, opts?: { onInitialRangeLoaded?: () => void }) => {
      // the first range arrives after the open returns, as on a slow load
      loaded = () => opts?.onInitialRangeLoaded?.()
      return true
    },
  )
  const { handleInspectWorkbook } = inspectWorkbook({
    univerRef: { current: null },
    workbookOpeningRef: { current: false },
    setOpeningWorkbook: vi.fn(),
    setMessage: vi.fn(),
    openLazyWorkbook,
    setNeedsSave: vi.fn(),
  })
  return {
    handleInspectWorkbook: async () => {
      await handleInspectWorkbook()
      // no notice before the grid shows the file: its button could not reopen yet
      expect(toasts).toEqual([])
      loaded()
    },
    reopenText,
    openLazyWorkbook,
  }
}

it('an ambiguous CSV opens with a notice that reopens it the other way', async () => {
  const opened = { name: 'Prices.csv', textDelimiter: ';', delimiterAlternative: ',' }
  const reopened = { name: 'Prices.csv', textDelimiter: ',' }
  const { handleInspectWorkbook, reopenText, openLazyWorkbook } = opener(opened, reopened)
  await handleInspectWorkbook()
  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toMatchObject({
    text: 'Opened with commas as decimal marks.',
    kind: 'info',
    action: { label: 'Open with commas as separators' },
  })
  toasts[0]!.action!.onClick()
  await vi.waitFor(() =>
    expect(openLazyWorkbook).toHaveBeenLastCalledWith(reopened, expect.anything()),
  )
  expect(reopenText).toHaveBeenCalledWith({ delimiter: ',' })
  // the file opened the other way is no longer ambiguous: no second notice
  expect(toasts).toHaveLength(1)

  // a file also cut at a sheet's edge says both in the one toast that shows
  toasts.length = 0
  const cut = { ...opened, truncatedRows: 1 }
  await opener(cut, reopened).handleInspectWorkbook()
  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toMatchObject({
    text: expect.stringMatching(/^Only part of this file was opened.* decimal marks\.$/),
    kind: 'error',
    action: { label: 'Open with commas as separators' },
  })
  // and so does one with bytes that are no text
  toasts.length = 0
  await opener({ ...cut, invalidBytes: 'Big5' }, reopened).handleInspectWorkbook()
  expect(toasts).toMatchObject([
    { text: expect.stringMatching(/^Only part.* Some bytes are not Big5 text.* decimal marks\.$/) },
  ])
  // a plain CSV opens without one
  toasts.length = 0
  await opener({ name: 'Plain.csv', textDelimiter: ',' }, {}).handleInspectWorkbook()
  expect(toasts).toEqual([])
})

it('a semicolon CSV with comma decimals offers to reopen with comma decimals', async () => {
  const opened = { name: 'Prices.csv', textDelimiter: ';', commaDecimals: true }
  const { handleInspectWorkbook, reopenText } = opener(opened, { name: 'Prices.csv' })
  await handleInspectWorkbook()
  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toMatchObject({
    text: 'The numbers in this file look like they use commas as decimal marks.',
    kind: 'info',
    action: { label: 'Reopen with comma decimals' },
  })
  toasts[0]!.action!.onClick()
  await vi.waitFor(() => expect(reopenText).toHaveBeenCalledWith({ delimiter: ';', decimal: ',' }))
})
