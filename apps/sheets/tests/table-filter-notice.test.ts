// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet-screen.md, The filter of a file's table.
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { afterEach, expect, it } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const ends: (() => void)[] = [() => setToastEmitter(null)]
afterEach(() => ends.splice(0).forEach((end) => end()))

it("a filter of a file's table that cannot be changed says so where it is seen", async () => {
  const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsFilterPlugin))
  ends.push(() => f.dispose())
  f.sheet()
    .getRange('A1:A4')
    .setValues([['x'], ['a'], ['b'], ['a']])
  const range = f.sheet().getRange('A1:A4')
  const filter = range.createFilter()!
  const toasts: ToastData[] = []
  setToastEmitter((toast) => toasts.push(toast))
  f.state.filterOrigins.set('data', { origin: 'table', range: range.getRange() })
  filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['a'] } })
  await settle()
  expect(f.sheet().getSheet().getRowVisible(2)).toBe(true)
  expect(toasts.map(({ text }) => text)).toEqual([t('appTableFilterNoEdit')])
})
