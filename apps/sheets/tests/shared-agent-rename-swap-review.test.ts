// SPDX-License-Identifier: Apache-2.0
// Independent real-engine regression: temporary name collisions lose formula identity.
import { ICommandService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { afterEach, expect, it } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (full = true) => {
  const f = workbookFixture(full)
  fixtures.push(f)
  return f
}
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
const finish = (f: ReturnType<typeof fixture>) =>
  f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }).then(value)
const undo = (f: ReturnType<typeof fixture>) =>
  f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } })
const focus = (f: ReturnType<typeof fixture>) =>
  f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')

it('restores a valid sheet-name swap without rebinding unrelated formulas to the wrong sheet', async () => {
  const f = fixture()
  await f.begin()
  for (const [sheetId, name] of [
    ['data', 'Staging'],
    ['total', 'Data'],
    ['data', 'Total'],
  ]) {
    value(
      await f.execute({
        summary: 'Swap sheet names',
        operations: [{ op: 'rename_sheet', sheetId, name }],
      }),
    )
  }
  await finish(f)
  const data = f.workbook.getSheetBySheetId('data')!
  const total = f.workbook.getSheetBySheetId('total')!
  expect(total.getRange('A1').getFormula()).toBe('=Total!A1*2')
  total.getRange('B1').setFormula('=Total!A1+Data!A1')
  data.getRange('C1').setValue('Unrelated manual work')

  expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(data.getSheetName()).toBe('Data')
  expect(total.getSheetName()).toBe('Total')
  expect({
    imported: total.getRange('A1').getFormula(),
    manual: total.getRange('B1').getFormula(),
    manualJournal: f.state.editJournal.cells.get('total')?.get('0:1')?.formula,
  }).toEqual({
    imported: '=Data!A1*2',
    manual: '=Data!A1+Total!A1',
    manualJournal: '=Data!A1+Total!A1',
  })
  expect(data.getRange('C1').getValue()).toBe('Unrelated manual work')
  focus(f)
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(data.getSheetName()).toBe('Total')
  expect(total.getSheetName()).toBe('Data')
  expect(total.getRange('A1').getFormula()).toBe('=Total!A1*2')
  expect(total.getRange('B1').getFormula()).toBe('=Total!A1+Data!A1')
})

const addSheet = (f: ReturnType<typeof fixture>, id: string, name: string) => {
  const sheet = f.workbook.insertSheet(name, { sheet: { id, rowCount: 40, columnCount: 10 } })
  f.state.file.sheets.push({ ...f.state.file.sheets[0]!, id, name })
  f.state.loadedRanges.set(id, { startRow: 0, endRow: 39, startColumn: 0, endColumn: 9 })
  f.state.sheetProtections.set(id, { protected: false, hasPassword: false })
  return sheet
}
const rename = async (f: ReturnType<typeof fixture>, sheetId: string, name: string) =>
  value(
    await f.execute({
      summary: 'Rename by stable identity',
      operations: [{ op: 'rename_sheet', sheetId, name }],
    }),
  )

it.each([true, false])(
  'keeps every name unique through held swap and native undo redo with full loading %s',
  async (full) => {
    const f = fixture(full)
    const unrelated = addSheet(f, 'unrelated', '_GLADOFFICE_UNDO_1')
    await f.begin()
    await rename(f, 'data', 'Staging')
    await rename(f, 'total', 'Data')
    await rename(f, 'data', 'Total')
    const contentResult = value(
      await f.execute({
        summary: 'Content after swapped names',
        operations: [
          full
            ? { op: 'set_formula', sheetId: 'total', address: 'D1', formula: '=Total!A1+Data!A1' }
            : { op: 'set_cell', sheetId: 'total', address: 'D1', value: 17 },
        ],
      }),
    )
    expect(contentResult.execution.isError).not.toBe(true)
    await finish(f)
    const data = f.workbook.getSheetBySheetId('data')!
    const total = f.workbook.getSheetBySheetId('total')!
    if (full) expect(total.getRange('D1').getFormula()).toBe('=Total!A1+Data!A1')
    else expect(total.getRange('D1').getValue()).toBe(17)
    total.getRange('B1').setFormula('=Total!A1+Data!A1')
    data.getRange('C1').setValue('Manual before')
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    const history = f.runtime.univer.__getInjector().get(IUndoRedoService) as unknown as {
      _undoStacks: Map<string, unknown[]>
    }
    const beforeHistory = [...history._undoStacks.get('wb')!]
    const duplicateNames: string[][] = []
    const nativeNames: string[] = []
    const listener = commands.onCommandExecuted((event) => {
      if (event.id !== 'sheet.mutation.set-worksheet-name') return
      const names = f.workbook.getSheets().map((sheet) => sheet.getSheetName().toLowerCase())
      if (new Set(names).size !== names.length) duplicateNames.push(names)
      nativeNames.push((event.params as { name: string }).name)
    })
    const accepted: boolean[] = []
    const reentry = commands.onCommandExecuted((event) => {
      if (event.id !== 'sheet.mutation.set-worksheet-name') return
      accepted.push(
        commands.syncExecuteCommand('sheet.command.set-range-values', {
          unitId: 'wb',
          subUnitId: 'data',
          range: { startRow: 1, endRow: 1, startColumn: 2, endColumn: 2 },
          value: [[{ v: 'Reentrant' }]],
        }),
      )
    })
    expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
    reentry.dispose()
    expect(accepted).toEqual([false, false, false])
    expect(nativeNames).toContain('_gladoffice_undo_2')
    expect(nativeNames).not.toContain('_gladoffice_undo_1')
    expect(data.getRange('C2').getValue()).toBeNull()
    expect(unrelated.getSheetName()).toBe('_GLADOFFICE_UNDO_1')
    const expectOriginal = () => {
      expect([data.getSheetName(), total.getSheetName()]).toEqual(['Data', 'Total'])
      expect(total.getRange('A1').getFormula()).toBe('=Data!A1*2')
      expect(total.getRange('B1').getFormula()).toBe('=Data!A1+Total!A1')
      expect(f.state.editJournal.cells.get('total')?.get('0:1')?.formula).toBe('=Data!A1+Total!A1')
      expect(total.getRange('D1').getValue()).toBeNull()
      expect(data.getRange('C1').getValue()).toBe('Manual before')
      expect(f.state.editJournal.sheets.renamed.size).toBe(0)
    }
    expectOriginal()
    const afterHistory = history._undoStacks.get('wb')!
    expect(afterHistory).toHaveLength(beforeHistory.length + 1)
    beforeHistory.forEach((item, index) => expect(afterHistory[index]).toBe(item))
    focus(f)
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect([data.getSheetName(), total.getSheetName()]).toEqual(['Total', 'Data'])
    expect(total.getRange('A1').getFormula()).toBe('=Total!A1*2')
    expect(total.getRange('B1').getFormula()).toBe('=Total!A1+Data!A1')
    if (full) expect(total.getRange('D1').getFormula()).toBe('=Total!A1+Data!A1')
    else expect(total.getRange('D1').getValue()).toBe(17)
    expect(f.state.editJournal.cells.get('total')?.get('0:1')?.formula).toBe('=Total!A1+Data!A1')
    expect(history._undoStacks.get('wb')).toHaveLength(beforeHistory.length)
    expect(await commands.executeCommand('univer.command.redo')).toBe(true)
    expectOriginal()
    expect(duplicateNames).toEqual([])
    listener.dispose()
    data.getRange('E1').setValue('Manual after')
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(data.getRange('E1').getValue()).toBeNull()
    expectOriginal()
  },
)

it('restores three-sheet name cycles and their imported and later manual formulas', async () => {
  const f = fixture()
  const third = addSheet(f, 'third', 'Third')
  third.getRange('A1').setFormula('=Data!A1+Total!A1')
  await f.begin()
  await rename(f, 'data', 'Staging')
  await rename(f, 'total', 'Data')
  await rename(f, 'third', 'Total')
  await rename(f, 'data', 'Third')
  await finish(f)
  third.getRange('B1').setFormula('=Third!A1+Data!A1+Total!A1')
  expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(f.workbook.getSheets().map((sheet) => sheet.getSheetName())).toEqual([
    'Data',
    'Total',
    'Third',
  ])
  expect(third.getRange('A1').getFormula()).toBe('=Data!A1+Total!A1')
  expect(third.getRange('B1').getFormula()).toBe('=Data!A1+Total!A1+Third!A1')
  expect(f.state.editJournal.cells.get('third')?.get('0:1')?.formula).toBe(
    '=Data!A1+Total!A1+Third!A1',
  )
  focus(f)
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(third.getRange('B1').getFormula()).toBe('=Third!A1+Data!A1+Total!A1')
  expect(
    await f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .executeCommand('univer.command.redo'),
  ).toBe(true)
  expect(third.getRange('B1').getFormula()).toBe('=Data!A1+Total!A1+Third!A1')
})

it('rejects a case-insensitive unrelated final-name collision before any inverse write', async () => {
  const f = fixture()
  const unrelated = addSheet(f, 'unrelated', 'Other')
  await f.begin()
  await rename(f, 'data', 'Input')
  value(
    await f.execute({
      summary: 'Cell',
      operations: [{ op: 'set_cell', sheetId: 'data', address: 'B1', value: 9 }],
    }),
  )
  await finish(f)
  unrelated.setName('DATA')
  let mutations = 0
  const listener = f.runtime.univer
    .__getInjector()
    .get(ICommandService)
    .onCommandExecuted((event) => {
      if (event.id.startsWith('sheet.mutation.')) mutations++
    })
  expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'conflict' } })
  listener.dispose()
  expect(mutations).toBe(0)
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Input')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBe(9)
  expect(unrelated.getSheetName()).toBe('DATA')
})
