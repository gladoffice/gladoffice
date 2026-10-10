// SPDX-License-Identifier: Apache-2.0
// Independent acceptance of number-format ownership against the installed native engine.
import { ICommandService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { INumfmtService, SetNumfmtMutation } from '@univerjs/sheets'
import { SetNumfmtCommand, UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import type { ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { afterEach, expect, it } from 'vitest'
import { recordNeutralStyleEdit } from '../src/renderer/edit-journal'
import { selectiveFormatTargets } from '../src/renderer/ai/shared-agent-formats'
import { sheetsSourceReserved } from '../src/renderer/ai/shared-agent-source-activity'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (full = true, beforeJournal?: (commands: ICommandService) => void) => {
  const f = workbookFixture(full, false, beforeJournal, (univer) => {
    univer.registerPlugin(UniverSheetsNumfmtPlugin)
  })
  fixtures.push(f)
  f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
  return f
}
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
type Fixture = ReturnType<typeof fixture>
const commands = (f: Fixture) => f.runtime.univer.__getInjector().get(ICommandService)
const service = (f: Fixture) => f.runtime.univer.__getInjector().get(INumfmtService)
const pattern = (f: Fixture, sheet = 'data', row = 0, column = 0) =>
  service(f).getValue('wb', sheet, row, column)?.pattern ?? null
const history = (f: Fixture) =>
  f.runtime.univer.__getInjector().get(IUndoRedoService) as IUndoRedoService & {
    _undoStacks: Map<string, object[]>
    _redoStacks: Map<string, object[]>
  }
const undoStack = (f: Fixture) => [...(history(f)._undoStacks.get('wb') ?? [])]
const commandStack = (f: Fixture) => [
  ...(commands(f) as unknown as { _commandExecutionStack: unknown[] })._commandExecutionStack,
]
const finish = (f: Fixture) =>
  f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }).then(value)
const undo = (f: Fixture) =>
  f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } })
const format = (sheetId = 'data', range = 'A1', numberFormat: string | null = '0.00') => ({
  op: 'format_range',
  sheetId,
  range,
  format: { numberFormat },
})
const seed = (f: Fixture, sheet: string, row: number, column: number, original: string) => {
  // Seed imported state through the real service, with no pretend file/journal edit.
  service(f).setValues('wb', sheet, [
    {
      pattern: original,
      ranges: [{ startRow: row, endRow: row, startColumn: column, endColumn: column }],
    },
  ])
}
const expand = (f: Fixture, count: number) => {
  f.workbook.getWorkbook().getSheetBySheetId('data')!.setRowCount(count)
  f.state.file.sheets.find((sheet) => sheet.id === 'data')!.rowCount = count
  f.state.loadedRanges.set('data', {
    startRow: 0,
    endRow: count - 1,
    startColumn: 0,
    endColumn: 9,
  })
}

it.each([
  { full: true, original: null },
  { full: false, original: 'General' },
  { full: true, original: '#,##0.000;[Red](#,##0.000)' },
])(
  'restores imported $original in full=$full without adopting render caches or changing unselected cells',
  async ({ full, original }) => {
    const f = fixture(full)
    if (original !== null) seed(f, 'total', 1, 1, original)
    seed(f, 'total', 1, 2, 'yyyy-mm-dd')
    seed(f, 'data', 0, 0, '0%')
    const target = f.workbook.getSheetBySheetId('total')!.getRange('B2')
    const other = f.workbook.getSheetBySheetId('total')!.getRange('C2')
    expect(f.state.editJournal.cells.size).toBe(0)
    await f.begin()
    const applied = value(
      await f.execute({
        summary: 'Unselected sheet format',
        operations: [format('total', 'B2', '0.00%')],
      }),
    )
    expect(applied.execution.isError).not.toBe(true)
    expect(applied.receipts).toHaveLength(1)
    expect(applied.receipts[0]?.undo).toBe('selective')
    await finish(f)
    const live = service(f).getValue('wb', 'total', 1, 1)!
    live._cache = { result: { v: 'render-only cache' }, parameters: 91 }
    target.setValue(0.25)
    target.setFontStyle('italic')
    other.setValue('Later unrelated content')
    const journalBeforeUndo = structuredClone(f.state.editJournal)
    const manualTop = history(f).pitchTopUndoElement()
    const assertUnrelated = () => {
      expect(target.getCellDatas()[0]?.[0]?.v).toBe(0.25)
      expect(target.getCellStyleData()?.it).toBe(1)
      expect(other.getValue()).toBe('Later unrelated content')
      expect(pattern(f, 'total', 1, 2)).toBe('yyyy-mm-dd')
      expect(pattern(f)).toBe('0%')
      expect(f.state.editJournal.cells.get('total')?.get('1:2')).toEqual(
        journalBeforeUndo.cells.get('total')?.get('1:2'),
      )
    }
    expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(pattern(f, 'total', 1, 1)).toBe(original)
    expect(f.state.editJournal.cells.get('total')?.get('1:1')).toEqual({
      row: 1,
      column: 1,
      hasValue: true,
      value: 0.25,
      style: { italic: true },
    })
    assertUnrelated()
    const inverseTop = history(f).pitchTopUndoElement()
    expect(inverseTop).not.toBe(manualTop)
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(history(f).pitchTopUndoElement()).toBe(manualTop)
    expect(pattern(f, 'total', 1, 1)).toBe('0.00%')
    expect(f.state.editJournal).toEqual(journalBeforeUndo)
    assertUnrelated()
    expect(await commands(f).executeCommand('univer.command.redo')).toBe(true)
    expect(history(f).pitchTopUndoElement()).toBe(inverseTop)
    expect(pattern(f, 'total', 1, 1)).toBe(original)
    assertUnrelated()
    expect(sheetsSourceReserved(f.state.editJournal)).toBe(false)
  },
)

it.each(['native', 'journal'] as const)(
  'rejects overlapping later %s number format before undoing any receipt',
  async (kind) => {
    const f = fixture()
    await f.begin()
    value(await f.execute({ summary: 'Two owned formats', operations: [format('data', 'A1:B1')] }))
    await finish(f)
    if (kind === 'native')
      f.workbook.getSheetBySheetId('data')!.getRange('B1').setNumberFormat('0%')
    else recordNeutralStyleEdit(f.state.editJournal, 'data', 0, 1, { numberFormat: '0%' })
    const before = structuredClone(f.workbook.getSnapshot())
    const journal = structuredClone(f.state.editJournal)
    const stack = undoStack(f)
    expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'conflict' } })
    expect(f.workbook.getSnapshot()).toEqual(before)
    expect(f.state.editJournal).toEqual(journal)
    expect(undoStack(f)).toEqual(stack)
    expect(pattern(f)).toBe('0.00')
  },
)

it('leaves exact model journal and history unchanged when a pre-mutation observer throws', async () => {
  const f = fixture()
  await f.begin()
  const before = structuredClone(f.workbook.getSnapshot())
  const journal = structuredClone(f.state.editJournal)
  const stack = undoStack(f)
  const frames = commandStack(f)
  let throws = 0
  const observer = commands(f).beforeCommandExecuted((event) => {
    if (event.id === SetNumfmtMutation.id) {
      throws++
      throw new Error('Independent pre-mutation veto')
    }
  })
  const result = await f.execute({ summary: 'Vetoed format', operations: [format()] })
  observer.dispose()
  expect(result.ok && !result.value.execution.isError).toBe(false)
  if (result.ok) expect(result.value.receipts).toEqual([])
  expect(throws).toBe(1)
  expect(f.workbook.getSnapshot()).toEqual(before)
  expect(f.state.editJournal).toEqual(journal)
  expect(undoStack(f)).toEqual(stack)
  expect(commandStack(f)).toEqual(frames)
  expect(sheetsSourceReserved(f.state.editJournal)).toBe(false)
  f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('Manual after veto')
  expect(f.state.editJournal.cells.get('data')?.get('0:1')?.value).toBe('Manual after veto')
})

it.each(['before-journal', 'after-journal', 'after-root'] as const)(
  'retains exact post-commit uncertainty for an observer throwing %s',
  async (phase) => {
    let armed = false
    let throws = 0
    const watch = (bus: ICommandService) =>
      bus.onCommandExecuted((event) => {
        if (
          armed &&
          event.id === (phase === 'after-root' ? SetNumfmtCommand.id : SetNumfmtMutation.id)
        ) {
          throws++
          throw new Error(`Independent ${phase} observer failure`)
        }
      })
    const f = fixture(true, phase === 'before-journal' ? watch : undefined)
    const observer = phase === 'before-journal' ? undefined : watch(commands(f))
    await f.begin()
    const stack = undoStack(f)
    const frames = commandStack(f)
    armed = true
    expect(await f.execute({ summary: 'Observer failure', operations: [format()] })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    armed = false
    observer?.dispose()
    expect(throws).toBe(1)
    expect(pattern(f)).toBe('0.00')
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.numberFormat).toBe(
      phase === 'before-journal' ? undefined : '0.00',
    )
    expect(undoStack(f)).toHaveLength(stack.length + (phase === 'after-root' ? 1 : 0))
    expect(commandStack(f)).toEqual(frames)
    expect(
      await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }),
    ).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(sheetsSourceReserved(f.state.editJournal)).toBe(false)
  },
)

it('blocks native and journal reentry on selected and unselected cells without changing manual behavior afterward', async () => {
  const f = fixture()
  const rejected: boolean[] = []
  let visits = 0
  const observer = commands(f).onCommandExecuted((event) => {
    if (event.id !== SetNumfmtMutation.id) return
    visits++
    for (const subUnitId of ['data', 'total']) {
      rejected.push(
        commands(f).syncExecuteCommand(SetNumfmtCommand.id, {
          unitId: 'wb',
          subUnitId,
          values: [{ row: 0, col: 0, pattern: 'yyyy' }],
        }),
      )
      expect(() =>
        recordNeutralStyleEdit(f.state.editJournal, subUnitId, 0, 0, { numberFormat: 'yyyy' }),
      ).toThrow(/reserved/)
    }
  })
  await f.begin()
  const result = value(await f.execute({ summary: 'Reserved format', operations: [format()] }))
  observer.dispose()
  expect(result.execution.isError).not.toBe(true)
  expect(result.receipts[0]?.undo).toBe('selective')
  expect(visits).toBe(1)
  expect(rejected).toEqual([false, false])
  expect(pattern(f)).toBe('0.00')
  expect(pattern(f, 'total')).toBeNull()
  expect(f.state.editJournal.cells.has('total')).toBe(false)
  await finish(f)
  expect(
    commands(f).syncExecuteCommand(SetNumfmtCommand.id, {
      unitId: 'wb',
      subUnitId: 'total',
      values: [{ row: 0, col: 0, pattern: 'yyyy' }],
    }),
  ).toBe(true)
  expect(pattern(f, 'total')).toBe('yyyy')
  expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(pattern(f)).toBeNull()
  expect(pattern(f, 'total')).toBe('yyyy')
  expect(f.state.editJournal.cells.get('total')?.get('0:0')?.style?.numberFormat).toBe('yyyy')
})

it.each([false, true])(
  'keeps a real 2,001-cell format tail-only and enforces later-manual=%s',
  async (manual) => {
    const f = fixture()
    expand(f, 2001)
    seed(f, 'data', 0, 0, '0%')
    seed(f, 'data', 2000, 0, 'yyyy-mm-dd')
    const originalJournal = structuredClone(f.state.editJournal)
    await f.begin()
    const result = value(
      await f.execute({ summary: 'Large format', operations: [format('data', 'A1:A2001')] }),
    )
    expect(result.execution.isError).not.toBe(true)
    expect(result.receipts).toHaveLength(1)
    expect(result.receipts[0]?.undo).toBe('tail-only')
    await finish(f)
    for (const row of [0, 1, 1999, 2000]) {
      expect(pattern(f, 'data', row)).toBe('0.00')
      expect(f.state.editJournal.cells.get('data')?.get(`${row}:0`)?.style?.numberFormat).toBe(
        '0.00',
      )
    }
    if (manual) f.workbook.getSheetBySheetId('total')!.getRange('D1').setValue('Manual tail')
    const stack = undoStack(f)
    const journal = structuredClone(f.state.editJournal)
    expect(await undo(f)).toMatchObject({
      ok: true,
      value: { status: manual ? 'conflict' : 'undone' },
    })
    if (manual) {
      expect(undoStack(f)).toEqual(stack)
      expect(f.state.editJournal).toEqual(journal)
      expect(pattern(f, 'data', 2000)).toBe('0.00')
      expect(f.workbook.getSheetBySheetId('total')!.getRange('D1').getValue()).toBe('Manual tail')
    } else {
      expect(undoStack(f)).toHaveLength(stack.length - 1)
      expect(pattern(f, 'data', 0)).toBe('0%')
      expect(pattern(f, 'data', 1)).toBeNull()
      expect(pattern(f, 'data', 2000)).toBe('yyyy-mm-dd')
      expect(f.state.editJournal).toEqual(originalJournal)
      expect(await commands(f).executeCommand('univer.command.redo')).toBe(true)
      expect(f.state.editJournal).toEqual(journal)
      expect(pattern(f, 'data', 2000)).toBe('0.00')
    }
  },
)

it('counts unique format targets and keeps the 200,000-cell operation ceiling', async () => {
  const plan: ChangePlan = {
    transactionId: 'independent-boundary',
    baseRevision: 0,
    warnings: [],
    cellChanges: [],
    sheetRenames: [],
    structuralChanges: [],
    formatChanges: [
      { sheetId: 'data', range: 'A1:A1000', format: { numberFormat: '0%' }, label: 'First' },
      { sheetId: 'data', range: 'A501:A2000', format: { numberFormat: '0.00' }, label: 'Overlap' },
    ],
  }
  expect(selectiveFormatTargets(plan)).toHaveLength(2000)
  expect(
    selectiveFormatTargets({
      ...plan,
      formatChanges: [
        ...plan.formatChanges,
        {
          sheetId: 'total',
          range: 'A1',
          format: { numberFormat: '0.00' },
          label: 'Different sheet',
        },
      ],
    }),
  ).toBeNull()
  const f = fixture()
  await f.begin()
  const before = structuredClone(f.workbook.getSnapshot())
  const journal = structuredClone(f.state.editJournal)
  const stack = undoStack(f)
  const result = await f.execute({
    summary: 'Over operation cap',
    operations: [format('data', 'A1:A200001')],
  })
  expect(result.ok && !result.value.execution.isError).toBe(false)
  if (result.ok) expect(result.value.receipts).toEqual([])
  expect(f.workbook.getSnapshot()).toEqual(before)
  expect(f.state.editJournal).toEqual(journal)
  expect(undoStack(f)).toEqual(stack)
})

it.each(['before-journal', 'after-journal'] as const)(
  'retains a partially adopted selective inverse when its native observer throws %s',
  async (phase) => {
    let armed = false
    let throws = 0
    const watch = (bus: ICommandService) =>
      bus.onCommandExecuted((event) => {
        if (armed && event.id === 'sheet.mutation.set-range-values') {
          throws++
          throw new Error('Independent inverse observer failure')
        }
      })
    const f = fixture(true, phase === 'before-journal' ? watch : undefined)
    await f.begin()
    value(
      await f.execute({
        summary: 'Inverse failure targets',
        operations: [format('data', 'A1:B1')],
      }),
    )
    await finish(f)
    f.workbook.getSheetBySheetId('total')!.getRange('D1').setValue('Unrelated manual content')
    const observer = phase === 'before-journal' ? undefined : watch(commands(f))
    const stack = undoStack(f)
    const frames = commandStack(f)
    const journal = structuredClone(f.state.editJournal)
    armed = true
    expect(await undo(f)).toMatchObject({ ok: false, code: 'indeterminate' })
    armed = false
    observer?.dispose()
    expect(throws).toBe(1)
    expect([pattern(f), pattern(f, 'data', 0, 1)].filter((entry) => entry === null)).toHaveLength(1)
    expect([pattern(f), pattern(f, 'data', 0, 1)].filter((entry) => entry === '0.00')).toHaveLength(
      1,
    )
    expect(undoStack(f)).toEqual(stack)
    expect(commandStack(f)).toEqual(frames)
    expect(f.state.editJournal).toEqual(journal)
    expect(f.workbook.getSheetBySheetId('total')!.getRange('D1').getValue()).toBe(
      'Unrelated manual content',
    )
    const partial = structuredClone(f.workbook.getSnapshot())
    expect(await undo(f)).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(f.workbook.getSnapshot()).toEqual(partial)
    expect(throws).toBe(1)
    expect(sheetsSourceReserved(f.state.editJournal)).toBe(false)
  },
)
