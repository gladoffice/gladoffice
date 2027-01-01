// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Open where the file was saved: the formula bar shows the cell
// of the selection announced last.
import { LogLevel, Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { SheetsSelectionsService, UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { expect, it } from 'vitest'
import { keepActiveSheet } from '../src/renderer/sheet-focus'

it('merging cells of a sheet in the background leaves the selected cell of the one in view', async () => {
  const univer = new Univer({ logLevel: LogLevel.SILENT })
  univer.registerPlugin(UniverSheetsPlugin)
  const workbook = FUniver.newAPI(univer).createWorkbook({
    id: 'book',
    sheetOrder: ['shown', 'behind'],
    sheets: {
      shown: { id: 'shown', name: 'shown', rowCount: 20, columnCount: 9 },
      behind: { id: 'behind', name: 'behind', rowCount: 20, columnCount: 9, hidden: 1 },
    },
  })
  workbook.getSheetBySheetId('shown')!.getRange('C4').activate()
  let announced: unknown
  univer
    .__getInjector()
    .get(SheetsSelectionsService)
    .selectionSet$.subscribe((selections) => {
      const primary = selections?.at(-1)?.primary
      announced = primary && [primary.actualRow, primary.actualColumn]
    })

  const behind = workbook.getSheetBySheetId('behind')!
  keepActiveSheet(behind, () => behind.getRange('A1:B1').merge())
  await new Promise((resolve) => setTimeout(resolve, 100))

  expect(workbook.getActiveSheet().getSheetId()).toBe('shown')
  expect(announced).toEqual([3, 2])
})
