// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet-screen.md, The filter of a file's table.
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { ICommandService } from '@univerjs/core'
import { SmartToggleSheetsFilterCommand, UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { afterEach, expect, it } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const ends: (() => void)[] = [() => setToastEmitter(null)]
afterEach(() => ends.splice(0).forEach((end) => end()))

it("the filter of a file's table is not turned off, which is said where it is seen", async () => {
  const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsFilterPlugin))
  ends.push(() => f.dispose())
  f.sheet()
    .getRange('A1:A4')
    .setValues([['x'], ['a'], ['b'], ['a']])
  const range = f.sheet().getRange('A1:A4')
  range.createFilter()
  const toasts: ToastData[] = []
  setToastEmitter((toast) => toasts.push(toast))
  f.state.filterOrigins.set('data', { origin: 'table', range: range.getRange() })
  // what the ribbon's Filter and Ctrl+Shift+L run; the grid's interface registers it
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  commands.registerCommand(SmartToggleSheetsFilterCommand)
  await f.runtime.univerAPI.executeCommand('sheet.command.smart-toggle-filter')
  await settle()
  expect(f.sheet().getFilter()).not.toBeNull()
  expect(toasts.map(({ text }) => text)).toEqual([t('appTableFilterNoEdit')])
})
