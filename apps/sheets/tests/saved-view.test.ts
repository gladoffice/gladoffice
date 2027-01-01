// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Open where the file was saved
import { LifecycleService, LifecycleStages, LogLevel, Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { IRenderManagerService } from '@univerjs/engine-render'
import { SheetsSelectionsService, UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { expect, it, vi } from 'vitest'
import { restoreSavedViews } from '../src/renderer/univer-sync/saved-view'
import type { UniverRuntime } from '../src/renderer/univer-state'
import type { WorkbookFile } from '../src/shared/desktop-api'

it('every sheet opens at the cell and the place it was saved at', async () => {
  const univer = new Univer({ logLevel: LogLevel.SILENT })
  const places = vi.fn()
  const scrollToCell = vi.fn()
  const lifecycle = univer.__getInjector().get(LifecycleService)
  // the first file opens before the grid has the services that scroll
  const services = () => {
    if (lifecycle.stage < LifecycleStages.Rendered) throw new Error('not registered yet')
    return { setValidScrollState: places, scrollToCell }
  }
  univer
    .__getInjector()
    .add([
      IRenderManagerService,
      { useValue: { getRenderById: () => ({ with: services }) } } as never,
    ])
  univer.registerPlugin(UniverSheetsPlugin)
  const univerAPI = FUniver.newAPI(univer)
  const sheet = (id: string, freeze?: object) => ({
    [id]: { id, name: id, rowCount: 200, columnCount: 30, ...freeze },
  })
  const workbook = univerAPI.createWorkbook({
    id: 'book',
    sheetOrder: ['one', 'two', 'rtl', 'short'],
    sheets: {
      ...sheet('one', { freeze: { xSplit: 0, ySplit: 2, startRow: 2, startColumn: -1 } }),
      ...sheet('two'),
      ...sheet('rtl'),
      ...sheet('short'),
    },
  })
  const view = (row: number, column: number, topRow: number, topColumn: number) => ({
    savedView: { row, column, topRow, topColumn },
  })
  const file = {
    sheets: [
      { id: 'one', ...view(44, 11, 39, 9) },
      { id: 'two', ...view(5, 1, 4, 0) },
      { id: 'rtl', rightToLeft: true, ...view(7, 3, 6, 2) },
      { id: 'short', ...view(9_000, 1, 0, 0) },
    ],
  } as unknown as WorkbookFile
  const runtime = { univer, univerAPI } as unknown as UniverRuntime

  const service = univer.__getInjector().get(SheetsSelectionsService)
  const announced: unknown[] = []
  service.selectionSet$.subscribe((set) => {
    const primary = set?.at(-1)?.primary
    announced.push(primary && [primary.actualRow, primary.actualColumn])
  })

  expect(restoreSavedViews(runtime, workbook, file)).toEqual({ row: 39, column: 9 })

  const selections = service.getWorkbookSelections('book')
  const cell = (id: string) => {
    const primary = selections.getSelectionsOfWorksheet(id)?.[0]?.primary
    return primary && [primary.actualRow, primary.actualColumn]
  }
  expect([cell('one'), cell('two'), cell('rtl'), cell('short')]).toEqual([
    [44, 11],
    [5, 1],
    [7, 3],
    undefined,
  ])
  lifecycle.stage = LifecycleStages.Rendered
  await vi.waitFor(() => expect(scrollToCell.mock.calls).toEqual([[39, 9]]))
  expect(
    places.mock.calls.map(([at]) => [at.sheetId, at.sheetViewStartRow, at.sheetViewStartColumn]),
  ).toEqual([
    ['one', 37, 9],
    ['two', 4, 0],
    ['short', 0, 0],
  ])
  // the grid goes to another sheet some tasks after a command selects there
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(workbook.getActiveSheet().getSheetId()).toBe('one')
  expect(announced.at(-1)).toEqual([44, 11])
})
