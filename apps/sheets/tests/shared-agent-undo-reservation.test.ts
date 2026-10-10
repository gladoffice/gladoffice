// SPDX-License-Identifier: Apache-2.0
import { ICommandService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { expect, it } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'

it('whole-run cell undo never accepts then overwrites a manual edit to a later inverse target', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Two cells',
        operations: [
          { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
          { op: 'set_cell', sheetId: 'data', address: 'B1', value: 8 },
        ],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    let fired = false
    let manualAccepted = false
    const listener = f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted((event) => {
        if (fired || event.id !== 'sheet.mutation.set-range-values') return
        fired = true
        f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('Manual during undo')
        manualAccepted =
          f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue() === 'Manual during undo'
      })
    const outcome = await f.surface.undo({
      ...f.request(),
      expected: f.host.current()!,
      target: { runId: 'run' },
    })
    listener.dispose()
    if (manualAccepted) {
      expect({
        outcome,
        value: f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue(),
      }).toMatchObject({
        outcome: { ok: false, code: 'indeterminate' },
        value: 'Manual during undo',
      })
      expect(f.state.editJournal.cells.get('data')?.get('0:1')?.value).toBe('Manual during undo')
    } else expect(outcome).toMatchObject({ ok: true, value: { status: 'undone' } })
  } finally {
    f.dispose()
  }
})

it('format undo rejects a reentrant manual style before grid or journal mutation', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Format',
        operations: [
          { op: 'format_range', sheetId: 'data', range: 'A1', format: { fontColor: '#ff0000' } },
        ],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    let fired = false
    const listener = f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted((event) => {
        if (fired || event.id !== 'sheet.mutation.set-range-values') return
        fired = true
        f.workbook
          .getSheetBySheetId('data')!
          .getRange('A1')
          .setValues([[{ s: { cl: { rgb: '#00ff00' } } }]])
      })
    const outcome = await f.surface.undo({
      ...f.request(),
      expected: f.host.current()!,
      target: { runId: 'run' },
    })
    listener.dispose()
    expect(fired).toBe(true)
    expect(outcome).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(
      f.workbook.getSheetBySheetId('data')!.getRange('A1').getCellStyleData()?.cl?.rgb,
    ).toBeUndefined()
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.fontColor).toBeUndefined()
  } finally {
    f.dispose()
  }
})

it('holds one exact authority across every cell inverse and excludes reentrant manual history', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Two cells',
        operations: [
          { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
          { op: 'set_cell', sheetId: 'data', address: 'B1', value: 8 },
        ],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('C1').setValue('Manual before')
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    const history = f.runtime.univer.__getInjector().get(IUndoRedoService) as unknown as {
      _undoStacks: Map<string, unknown[]>
    }
    const before = history._undoStacks.get('wb')!.length
    const accepted: boolean[] = []
    const listener = commands.onCommandExecuted((event) => {
      if (event.id !== 'sheet.mutation.set-range-values') return
      if (
        (event.params as { cellValue?: Record<string, Record<string, { v?: unknown }>> })
          .cellValue?.['0']?.['3']?.v === 'Reentrant'
      )
        return
      accepted.push(
        commands.syncExecuteCommand('sheet.command.set-range-values', {
          unitId: 'wb',
          subUnitId: 'data',
          range: { startRow: 0, endRow: 0, startColumn: 3, endColumn: 3 },
          value: [[{ v: 'Reentrant' }]],
        }),
      )
    })
    const outcome = await f.surface.undo({
      ...f.request(),
      expected: f.host.current()!,
      target: { runId: 'run' },
    })
    listener.dispose()
    expect(accepted).toEqual([false, false])
    expect(outcome).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(sheet.getRange('D1').getValue()).toBeNull()
    expect(sheet.getRange('C1').getValue()).toBe('Manual before')
    expect(history._undoStacks.get('wb')!).toHaveLength(before + 1)
    f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(sheet.getRange('A1').getValue()).toBe(7)
    expect(sheet.getRange('B1').getValue()).toBe(8)
    expect(sheet.getRange('C1').getValue()).toBe('Manual before')
    sheet.getRange('D1').setValue('Manual after')
    expect(sheet.getRange('D1').getValue()).toBe('Manual after')
  } finally {
    f.dispose()
  }
})

it('reserves mixed content and basic formats in one native undo item and rejects journal reentry', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Cells and formats',
        operations: [
          { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
          { op: 'format_range', sheetId: 'data', range: 'A1', format: { bold: true } },
        ],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const { recordSheetProtection } = await import('../src/renderer/edit-journal')
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    let rejected = 0
    const listener = commands.onCommandExecuted((event) => {
      if (event.id !== 'sheet.mutation.set-range-values') return
      try {
        recordSheetProtection(f.state.editJournal, 'data', true, false)
      } catch {
        rejected++
      }
    })
    expect(
      await f.surface.undo({
        ...f.request(),
        expected: f.host.current()!,
        target: { runId: 'run' },
      }),
    ).toMatchObject({ ok: true, value: { status: 'undone' } })
    listener.dispose()
    expect(rejected).toBe(2)
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
    f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getCellStyleData()?.bl).toBe(1)
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.bold).toBe(true)
    expect(await commands.executeCommand('univer.command.redo')).toBe(true)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getCellStyleData()?.bl).not.toBe(1)
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.bold).toBeUndefined()
  } finally {
    f.dispose()
  }
})

it('refuses cell inverse adoption while an existing source activity owns save or loading work', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Cell',
        operations: [{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const { beginSheetsSourceActivity } =
      await import('../src/renderer/ai/shared-agent-source-activity')
    const release = beginSheetsSourceActivity(f.state.editJournal)!
    const blocked = await f.surface.undo({
      ...f.request(),
      expected: f.host.current()!,
      target: { runId: 'run' },
    })
    expect(blocked).toMatchObject({ ok: true, value: { status: 'conflict' } })
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
    release()
    expect(
      await f.surface.undo({
        ...f.request(),
        expected: f.host.current()!,
        target: { runId: 'run' },
      }),
    ).toMatchObject({ ok: true, value: { status: 'undone' } })
  } finally {
    f.dispose()
  }
})

it.each(['throw-before-journal', 'source-replace', 'read-only'] as const)(
  'retains indeterminate cell inverse after %s and restores ordinary native commands',
  async (mode) => {
    let armed = false
    const f: ReturnType<typeof workbookFixture> = workbookFixture(true, false, (commands) => {
      commands.onCommandExecuted((event) => {
        if (!armed || event.id !== 'sheet.mutation.set-range-values') return
        armed = false
        if (mode === 'throw-before-journal') throw new Error('Observer failed before journal')
        if (mode === 'source-replace') f.refs.lazyWorkbookRef.current = { ...f.state }
        if (mode === 'read-only') f.setEditable(false)
      })
    })
    try {
      await f.begin()
      value(
        await f.execute({
          summary: 'Two cells',
          operations: [
            { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
            { op: 'set_cell', sheetId: 'data', address: 'B1', value: 8 },
          ],
        }),
      )
      value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
      armed = true
      expect(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).toMatchObject({ ok: false, code: 'indeterminate' })
      expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
      expect(f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBe(8)
      f.refs.lazyWorkbookRef.current = f.state
      f.setEditable(true)
      expect(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).toMatchObject({ ok: false, code: 'indeterminate' })
      f.workbook.getSheetBySheetId('data')!.getRange('C1').setValue('Manual after failure')
      expect(f.workbook.getSheetBySheetId('data')!.getRange('C1').getValue()).toBe(
        'Manual after failure',
      )
    } finally {
      f.dispose()
    }
  },
)

it('uses actual post-value interceptor and auto-height mutations under the held source authority', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Cell',
        operations: [{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const {
      SheetInterceptorService,
      SetRangeValuesCommand,
      SetRangeValuesMutation,
      SetWorksheetRowAutoHeightMutation,
    } = await import('@univerjs/sheets')
    const { beginSheetsSourceActivity } =
      await import('../src/renderer/ai/shared-agent-source-activity')
    const service = f.runtime.univer.__getInjector().get(SheetInterceptorService)
    let observed: unknown
    let sourceBusy = false
    const derived = service.interceptCommand({
      getMutations(command) {
        if (command.id !== SetRangeValuesCommand.id) return { redos: [], undos: [] }
        observed = f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()
        sourceBusy = beginSheetsSourceActivity(f.state.editJournal) === null
        return {
          redos: [
            {
              id: SetRangeValuesMutation.id,
              params: { unitId: 'wb', subUnitId: 'data', cellValue: { 0: { 4: { v: 42 } } } },
            },
          ],
          undos: [
            {
              id: SetRangeValuesMutation.id,
              params: { unitId: 'wb', subUnitId: 'data', cellValue: { 0: { 4: { v: null } } } },
            },
          ],
        }
      },
    })
    const heights = service.interceptAutoHeight({
      getMutations() {
        return {
          redos: [
            {
              id: SetWorksheetRowAutoHeightMutation.id,
              params: {
                unitId: 'wb',
                subUnitId: 'data',
                rowsAutoHeightInfo: [{ row: 0, autoHeight: 77 }],
              },
            },
          ],
          undos: [],
        }
      },
    })
    expect(
      await f.surface.undo({
        ...f.request(),
        expected: f.host.current()!,
        target: { runId: 'run' },
      }),
    ).toMatchObject({ ok: true, value: { status: 'undone' } })
    derived.dispose()
    heights.dispose()
    expect(observed).toBe(2)
    expect(sourceBusy).toBe(true)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('E1').getValue()).toBe(42)
    expect(f.state.editJournal.cells.get('data')?.get('0:4')?.value).toBe(42)
    expect(f.workbook.getSheetBySheetId('data')!.getSheet().getRowManager().getRow(0)?.ah).toBe(77)
    f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('E1').getValue()).toBeNull()
  } finally {
    f.dispose()
  }
})

it('retains uncertainty for unsupported derived mutation families after primary cell adoption', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Cell',
        operations: [{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const { SheetInterceptorService, SetWorksheetNameMutation } = await import('@univerjs/sheets')
    const listener = f.runtime.univer
      .__getInjector()
      .get(SheetInterceptorService)
      .interceptCommand({
        getMutations() {
          return {
            redos: [
              {
                id: SetWorksheetNameMutation.id,
                params: { unitId: 'wb', subUnitId: 'data', name: 'Unexpected' },
              },
            ],
            undos: [],
          }
        },
      })
    const outcome = await f.surface.undo({
      ...f.request(),
      expected: f.host.current()!,
      target: { runId: 'run' },
    })
    listener.dispose()
    expect(outcome).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
    expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Data')
  } finally {
    f.dispose()
  }
})

it.each(['sheet-name', 'sheet-protection'] as const)(
  'holds the authority through a %s and following cell inverse',
  async (property) => {
    const f = workbookFixture()
    try {
      await f.begin()
      value(
        await f.execute({
          summary: 'Cell',
          operations: [{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }],
        }),
      )
      value(
        await f.execute({
          summary: 'Property',
          operations: [
            property === 'sheet-name'
              ? { op: 'rename_sheet', sheetId: 'data', name: 'Input' }
              : { op: 'protect_sheet', sheetId: 'data', protected: true },
          ],
        }),
      )
      value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
      const sheet = f.workbook.getSheetBySheetId('data')!
      sheet.getRange('C1').setValue('Manual before')
      const commands = f.runtime.univer.__getInjector().get(ICommandService)
      let accepted: boolean | undefined
      const listener = commands.onCommandExecuted((event) => {
        const params = event.params as {
          subUnitId?: string
          cellValue?: Record<number, Record<number, { v?: unknown }>>
        }
        if (
          event.id !== 'sheet.mutation.set-range-values' ||
          params.subUnitId !== 'data' ||
          params.cellValue?.[0]?.[0]?.v !== 2
        )
          return
        accepted = commands.syncExecuteCommand('sheet.command.set-range-values', {
          unitId: 'wb',
          subUnitId: 'data',
          range: { startRow: 0, endRow: 0, startColumn: 3, endColumn: 3 },
          value: [[{ v: 'Reentrant' }]],
        })
      })
      const result = await f.surface.undo({
        ...f.request(),
        expected: f.host.current()!,
        target: { runId: 'run' },
      })
      listener.dispose()
      expect(accepted).toBe(false)
      expect(result).toMatchObject({ ok: true, value: { status: 'undone' } })
      expect(sheet.getRange('D1').getValue()).toBeNull()
      expect(sheet.getRange('C1').getValue()).toBe('Manual before')
      f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
      expect(await f.runtime.univerAPI.undo()).toBe(true)
      expect(sheet.getRange('A1').getValue()).toBe(7)
      expect(sheet.getRange('C1').getValue()).toBe('Manual before')
      if (property === 'sheet-name') expect(sheet.getSheetName()).toBe('Input')
      else expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
    } finally {
      f.dispose()
    }
  },
)

it('holds the rename capture barrier before actual interceptor callbacks can mutate source', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Rename',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const { SheetInterceptorService, SetWorksheetNameCommand } = await import('@univerjs/sheets')
    const { recordSheetProtection } = await import('../src/renderer/edit-journal')
    const { beginSheetsSourceActivity } =
      await import('../src/renderer/ai/shared-agent-source-activity')
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    let accepted: boolean | undefined
    let journalRejected = false
    let sourceBusy = false
    const intercept = f.runtime.univer
      .__getInjector()
      .get(SheetInterceptorService)
      .interceptCommand({
        getMutations(command) {
          if (command.id === SetWorksheetNameCommand.id) {
            accepted = commands.syncExecuteCommand('sheet.command.set-range-values', {
              unitId: 'wb',
              subUnitId: 'total',
              range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
              value: [[{ f: '=Input!A1+99' }]],
            })
            try {
              recordSheetProtection(f.state.editJournal, 'data', true, false)
            } catch {
              journalRejected = true
            }
            sourceBusy = beginSheetsSourceActivity(f.state.editJournal) === null
          }
          return { redos: [], undos: [] }
        },
      })
    const result = await f.surface.undo({
      ...f.request(),
      expected: f.host.current()!,
      target: { runId: 'run' },
    })
    intercept.dispose()
    expect({ accepted, journalRejected, sourceBusy }).toEqual({
      accepted: false,
      journalRejected: true,
      sourceBusy: true,
    })
    expect(result).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(f.workbook.getSheetBySheetId('total')!.getRange('A1').getFormula()).toBe('=Data!A1*2')
    expect(f.state.editJournal.cells.get('total')?.get('0:0')?.formula).toBe('=Data!A1*2')
  } finally {
    f.dispose()
  }
})

it('native undo and redo preserve a mixed formula format rename and protection inverse as one item', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Formula and style',
        operations: [
          { op: 'set_formula', sheetId: 'total', address: 'B1', formula: '=Data!A1+3' },
          { op: 'format_range', sheetId: 'total', range: 'B1', format: { bold: true } },
        ],
      }),
    )
    value(
      await f.execute({
        summary: 'Rename',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
      }),
    )
    value(
      await f.execute({
        summary: 'Protect',
        operations: [{ op: 'protect_sheet', sheetId: 'data', protected: true }],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const data = f.workbook.getSheetBySheetId('data')!
    const formula = f.workbook.getSheetBySheetId('total')!.getRange('B1')
    data.getRange('C1').setValue('Manual before')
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
    const checkOriginal = () => {
      expect(data.getSheetName()).toBe('Data')
      expect(formula.getFormula()).toBeFalsy()
      expect(formula.getCellStyleData()?.bl).not.toBe(1)
      expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
      expect(data.getRange('C1').getValue()).toBe('Manual before')
    }
    checkOriginal()
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(history.pitchTopUndoElement()).not.toBe(inverseItem)
    expect(data.getSheetName()).toBe('Input')
    expect(formula.getFormula()).toBe('=Input!A1+3')
    expect(formula.getCellStyleData()?.bl).toBe(1)
    expect(f.state.editJournal.cells.get('total')?.get('0:1')?.style?.bold).toBe(true)
    expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
    expect(data.getRange('C1').getValue()).toBe('Manual before')
    expect(await commands.executeCommand('univer.command.redo')).toBe(true)
    expect(history.pitchTopUndoElement()).toBe(inverseItem)
    checkOriginal()
  } finally {
    f.dispose()
  }
})

it('records a protection-only inverse as one reversible journal history step', async () => {
  const f = workbookFixture()
  try {
    await f.begin()
    value(
      await f.execute({
        summary: 'Protect',
        operations: [{ op: 'protect_sheet', sheetId: 'data', protected: true }],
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
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
    expect(
      await f.runtime.univer
        .__getInjector()
        .get(ICommandService)
        .executeCommand('univer.command.redo'),
    ).toBe(true)
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
  } finally {
    f.dispose()
  }
})
