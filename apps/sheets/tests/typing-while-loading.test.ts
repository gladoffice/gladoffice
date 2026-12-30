// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Typing while the file loads
import { ICommandService } from '@univerjs/core'
import { SetRangeValuesMutation } from '@univerjs/sheets'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import { afterEach, expect, it, vi } from 'vitest'
import { keepOpenEditThroughLoads } from '../src/renderer/cell-entry'
import {
  forgetShownRanges,
  isCellStillLoading,
  noteShownRange,
} from '../src/renderer/univer-sync/shown-cells'
import { formatBook } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })
afterEach(closeWorkbooks)

const LAST = 1500
const book = () =>
  formatBook(
    Object.fromEntries(Array.from({ length: LAST }, (_, at) => [`A${at + 1}`, at + 1])),
    '',
  )

it('a cell on screen can be edited before the whole workbook is loaded, one still to come cannot', async () => {
  const loading: boolean[] = []
  const b = await liveWorkbook(await book(), 'book.xlsx', async ({ univerAPI }, state) => {
    const [sheet] = state.file.sheets
    const is = (row: number, column = 0) => isCellStillLoading(state, sheet!, row, column)
    loading.push(is(0), is(LAST - 1), is(LAST), is(0, 9))
    univerAPI.getActiveWorkbook()!.getActiveSheet().insertRowsBefore(0, 1)
    loading.push(is(0), is(1), is(LAST))
  })
  expect(loading).toEqual([false, true, false, false, false, false, true])
  const state = b.state()
  expect(isCellStillLoading(state, state.file.sheets[0]!, LAST, 0)).toBe(false)
})

it('the file arriving leaves an open cell editor as it is; another write still refreshes it', async () => {
  const refreshEditCellState = vi.fn()
  const b = await liveWorkbook(await book(), 'book.xlsx', async (runtime) => {
    const injector = runtime.univer.__getInjector()
    const bridge = { refreshEditCellState, isVisible: () => ({ visible: true }) }
    injector.add([IEditorBridgeService, { useValue: bridge as never }])
    keepOpenEditThroughLoads(runtime)
    // as Univer does (EditorDataSyncController)
    injector.get(ICommandService).onCommandExecuted(({ id }) => {
      if (id === SetRangeValuesMutation.id) bridge.refreshEditCellState()
    })
  })
  expect(b.cell('Sheet1', `A${LAST}`)).toBe(LAST)
  expect(refreshEditCellState).not.toHaveBeenCalled()
  b.sheet('Sheet1').getRange('A1').setValue(5)
  expect(refreshEditCellState).toHaveBeenCalled()
})

it('a full load that starts again forgets what the one that failed had shown', async () => {
  const b = await liveWorkbook(await book())
  const state = b.state()
  const [sheet] = state.file.sheets
  state.loadedRanges.clear()
  Object.assign(state.flags, { preloadComplete: false, preloadRunning: true })
  noteShownRange(state, sheet!.id, { startRow: 0, endRow: 9, startColumn: 0, endColumn: 0 })
  expect(isCellStillLoading(state, sheet!, 0, 0)).toBe(false)
  forgetShownRanges(state)
  expect(isCellStillLoading(state, sheet!, 0, 0)).toBe(true)
})
