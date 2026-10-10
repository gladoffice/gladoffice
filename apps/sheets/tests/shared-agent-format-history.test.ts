// SPDX-License-Identifier: Apache-2.0
import { ICommandService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { expect, it } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'

it.each([
  { count: 99, range: 'A1:C33', rows: 33, columns: 3 },
  { count: 100, range: 'A1:D25', rows: 25, columns: 4 },
  { count: 104, range: 'A1:D26', rows: 26, columns: 4 },
])(
  'native undo and redo of a $count-cell selective format inverse settle history and every journal style',
  async ({ range, rows, columns }) => {
    const f = workbookFixture()
    try {
      await f.begin()
      value(
        await f.execute({
          summary: 'Bold block',
          operations: [{ op: 'format_range', sheetId: 'data', range, format: { bold: true } }],
        }),
      )
      value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
      expect(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).toMatchObject({ ok: true, value: { status: 'undone' } })
      f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
      const history = f.runtime.univer.__getInjector().get(IUndoRedoService)
      const commands = f.runtime.univer.__getInjector().get(ICommandService)
      const inverseItem = history.pitchTopUndoElement()
      const check = (bold: boolean) => {
        const lost = []
        for (let row = 0; row < rows; row++)
          for (let column = 0; column < columns; column++) {
            const journal = f.state.editJournal.cells.get('data')?.get(`${row}:${column}`)
              ?.style?.bold
            const grid = f.workbook
              .getSheetBySheetId('data')!
              .getRange(row, column, 1, 1)
              .getCellStyleData()?.bl
            if ((journal === true) !== bold || (grid === 1) !== bold)
              lost.push({ row, column, journal, grid })
          }
        expect(lost).toEqual([])
      }
      check(false)
      expect(await f.runtime.univerAPI.undo()).toBe(true)
      expect(history.pitchTopUndoElement()).not.toBe(inverseItem)
      expect(history.pitchTopRedoElement()).toBe(inverseItem)
      check(true)
      expect(await commands.executeCommand('univer.command.redo')).toBe(true)
      expect(history.pitchTopUndoElement()).toBe(inverseItem)
      check(false)
      expect(await f.runtime.univerAPI.undo()).toBe(true)
      check(true)
    } finally {
      f.dispose()
    }
  },
)
