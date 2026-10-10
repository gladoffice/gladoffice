// SPDX-License-Identifier: Apache-2.0
// Independent review of the property-containing selective inverse authority.
import { ICommandService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { afterEach, expect, it, vi } from 'vitest'
import { createEditJournal, recordSheetProtection } from '../src/renderer/edit-journal'
import {
  reserveSheetsMutations,
  type SheetsJournalPermit,
} from '../src/renderer/ai/shared-agent-mutation-authority'
import {
  beginSheetsSourceActivity,
  sheetsSourceReserved,
} from '../src/renderer/ai/shared-agent-source-activity'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (beforeJournal?: (commands: ICommandService) => void) => {
  const f = workbookFixture(true, false, beforeJournal)
  fixtures.push(f)
  return f
}
afterEach(() => {
  vi.restoreAllMocks()
  fixtures.splice(0).forEach((f) => f.dispose())
})
const finish = (f: ReturnType<typeof fixture>) =>
  f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }).then(value)
const undo = (f: ReturnType<typeof fixture>) =>
  f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } })
const focus = (f: ReturnType<typeof fixture>) =>
  f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
const stack = (commands: ICommandService) => [
  ...(commands as unknown as { _commandExecutionStack: unknown[] })._commandExecutionStack,
]
const assertReleased = (f: ReturnType<typeof fixture>) => {
  expect(sheetsSourceReserved(f.state.editJournal)).toBe(false)
  const release = beginSheetsSourceActivity(f.state.editJournal)
  expect(release).not.toBeNull()
  release?.()
}

it('keeps mixed property format and content inverse history separate from later manual history', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Formula and format',
      operations: [
        { op: 'set_formula', sheetId: 'total', address: 'B1', formula: '=Data!A1+3' },
        { op: 'format_range', sheetId: 'total', range: 'B1', format: { bold: true } },
      ],
    }),
  )
  value(
    await f.execute({
      summary: 'Properties',
      operations: [
        { op: 'rename_sheet', sheetId: 'data', name: 'Input' },
        { op: 'protect_sheet', sheetId: 'data', protected: true },
      ],
    }),
  )
  await finish(f)
  const journal = f.state.editJournal
  const file = f.state.file
  const loaded = f.state.loadedRanges
  const data = f.workbook.getSheetBySheetId('data')!
  const formula = f.workbook.getSheetBySheetId('total')!.getRange('B1')
  formula.setFontStyle('italic')
  data.getRange('C1').setValue('Manual history item')
  recordSheetProtection(journal, 'total', true, false)
  expect(formula.getFormula()).toBe('=Input!A1+3')
  expect(formula.getCellStyleData()?.bl).toBe(1)
  expect(journal.cells.get('total')?.get('0:1')?.formula).toBe('=Input!A1+3')
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService)
  focus(f)
  const manualTop = history.pitchTopUndoElement()
  const checkManual = () => {
    expect(data.getRange('C1').getValue()).toBe('Manual history item')
    expect(formula.getCellStyleData()?.it).toBe(1)
    expect(journal.cells.get('total')?.get('0:1')?.style?.italic).toBe(true)
    expect(journal.sheetProtection.get('total')).toBe(true)
    expect(f.state.editJournal).toBe(journal)
    expect(f.state.file).toBe(file)
    expect(f.state.loadedRanges).toBe(loaded)
  }
  expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
  const inverseTop = history.pitchTopUndoElement()
  expect(inverseTop).not.toBe(manualTop)
  for (let cycle = 0; cycle < 3; cycle++) {
    expect(data.getSheetName()).toBe('Data')
    expect(formula.getFormula()).toBeFalsy()
    expect(formula.getCellStyleData()?.bl).not.toBe(1)
    expect(journal.sheetProtection.has('data')).toBe(false)
    checkManual()
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(history.pitchTopUndoElement()).toBe(manualTop)
    expect(data.getSheetName()).toBe('Input')
    expect(formula.getFormula()).toBe('=Input!A1+3')
    expect(formula.getCellStyleData()?.bl).toBe(1)
    expect(journal.sheetProtection.get('data')).toBe(true)
    checkManual()
    expect(await commands.executeCommand('univer.command.redo')).toBe(true)
    expect(history.pitchTopUndoElement()).toBe(inverseTop)
  }
  assertReleased(f)
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(data.getRange('C1').getValue()).toBeNull()
  expect(data.getSheetName()).toBe('Input')
  expect(formula.getFormula()).toBe('=Input!A1+3')
  expect(formula.getCellStyleData()?.it).toBe(1)
})

it.each([false, true])(
  'round-trips a protection-only inverse with original protection %s',
  async (original) => {
    const f = fixture()
    f.state.sheetProtections.set('data', { protected: original, hasPassword: false })
    await f.begin()
    value(
      await f.execute({
        summary: 'Change protection',
        operations: [{ op: 'protect_sheet', sheetId: 'data', protected: !original }],
      }),
    )
    await finish(f)
    recordSheetProtection(f.state.editJournal, 'total', true, false)
    expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
    expect(f.state.editJournal.sheetProtection.get('total')).toBe(true)
    focus(f)
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(f.state.editJournal.sheetProtection.get('data')).toBe(!original)
    expect(f.state.editJournal.sheetProtection.get('total')).toBe(true)
    expect(
      await f.runtime.univer
        .__getInjector()
        .get(ICommandService)
        .executeCommand('univer.command.redo'),
    ).toBe(true)
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
    assertReleased(f)
  },
)

it.each(['before-journal', 'after-journal'] as const)(
  'retains uncertainty and removes owned command frames when a rename observer throws %s',
  async (order) => {
    let armed = false
    let throws = 0
    const observer = (commands: ICommandService) =>
      commands.onCommandExecuted((event) => {
        if (armed && event.id === 'sheet.mutation.set-worksheet-name') {
          throws++
          throw new Error('Independent rename observer failure')
        }
      })
    const f = fixture(order === 'before-journal' ? observer : undefined)
    await f.begin()
    value(
      await f.execute({
        summary: 'Cell then name',
        operations: [
          { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
          { op: 'rename_sheet', sheetId: 'data', name: 'Input' },
        ],
      }),
    )
    await finish(f)
    const data = f.workbook.getSheetBySheetId('data')!
    data.getRange('C1').setValue('Manual before')
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    const after = order === 'after-journal' ? observer(commands) : undefined
    const baseline = stack(commands)
    armed = true
    expect(await undo(f)).toMatchObject({ ok: false, code: 'indeterminate' })
    armed = false
    after?.dispose()
    expect(throws).toBe(1)
    expect(stack(commands)).toEqual(baseline)
    expect(data.getRange('A1').getValue()).toBe(7)
    expect(data.getRange('C1').getValue()).toBe('Manual before')
    // Source-only uncertainty is retained; it is not an atomic source/output transaction.
    expect(await undo(f)).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(throws).toBe(1)
    assertReleased(f)
    data.getRange('D1').setValue('Manual after failure')
    expect(data.getRange('D1').getValue()).toBe('Manual after failure')
    expect(f.state.editJournal.cells.get('data')?.get('0:3')?.value).toBe('Manual after failure')
  },
)

it('does not leak property authority after native batch acquisition fails', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Property',
      operations: [{ op: 'protect_sheet', sheetId: 'data', protected: true }],
    }),
  )
  await finish(f)
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService)
  const fail = vi.spyOn(history, '__tempBatchingUndoRedo').mockImplementationOnce(() => {
    throw new Error('Independent batch acquisition failure')
  })
  expect((await undo(f)).ok).toBe(false)
  fail.mockRestore()
  expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
  assertReleased(f)
  expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
})

it('holds property authority through native batch settlement and releases it after settlement throws', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Properties',
      operations: [
        { op: 'rename_sheet', sheetId: 'data', name: 'Input' },
        { op: 'protect_sheet', sheetId: 'data', protected: true },
      ],
    }),
  )
  await finish(f)
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService)
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const nativeBatch = history.__tempBatchingUndoRedo.bind(history)
  let settled = false
  const hook = vi.spyOn(history, '__tempBatchingUndoRedo').mockImplementationOnce((unitId) => {
    const batch = nativeBatch(unitId)
    return {
      dispose() {
        expect(sheetsSourceReserved(f.state.editJournal)).toBe(true)
        expect(
          commands.syncExecuteCommand('sheet.command.set-range-values', {
            unitId: 'wb',
            subUnitId: 'data',
            range: { startRow: 0, endRow: 0, startColumn: 3, endColumn: 3 },
            value: [[{ v: 'Rejected settlement reentry' }]],
          }),
        ).toBe(false)
        expect(() => recordSheetProtection(f.state.editJournal, 'total', true, false)).toThrow(
          /reserved/,
        )
        batch.dispose()
        settled = true
        throw new Error('Independent batch settlement failure')
      },
    }
  })
  expect(await undo(f)).toMatchObject({ ok: false, code: 'indeterminate' })
  hook.mockRestore()
  expect(settled).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('D1').getValue()).toBeNull()
  expect(f.state.editJournal.sheetProtection.has('total')).toBe(false)
  assertReleased(f)
  focus(f)
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Input')
  expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
})

it('rejects cross-journal and expired protection permits without consuming the valid exact write', () => {
  const f = fixture()
  const journal = f.state.editJournal
  const other = createEditJournal()
  const lease = reserveSheetsMutations({
    commands: f.runtime.univer.__getInjector().get(ICommandService),
    journal,
    unitId: 'wb',
    mutations: [],
    isCurrent: () => f.refs.lazyWorkbookRef.current === f.state,
    assertCurrent() {},
  })
  let retained: SheetsJournalPermit | undefined
  lease.journal(
    {
      kind: 'sheet-protection',
      sheetId: 'data',
      payload: { desired: true, original: false },
    },
    (token) => {
      retained = token
      expect(() => recordSheetProtection(other, 'data', true, false, token)).toThrow(/reserved/)
      expect(() => recordSheetProtection(journal, 'total', true, false, token)).toThrow(/reserved/)
      expect(() => recordSheetProtection(journal, 'data', false, false, token)).toThrow(/reserved/)
      expect(() => recordSheetProtection(journal, 'data', true, true, token)).toThrow(/reserved/)
      recordSheetProtection(journal, 'data', true, false, token)
      expect(() => recordSheetProtection(journal, 'data', true, false, token)).toThrow(/reserved/)
    },
  )
  lease.release()
  expect(other.sheetProtection.size).toBe(0)
  expect(journal.sheetProtection.get('data')).toBe(true)
  expect(() => recordSheetProtection(journal, 'data', false, false, retained)).toThrow(/reserved/)
  recordSheetProtection(journal, 'data', false, false)
  expect(journal.sheetProtection.has('data')).toBe(false)
  assertReleased(f)
})

it('keeps all 104 mixed-property format callbacks live across repeated native undo and redo', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Format beyond the visual token cap',
      operations: [
        { op: 'format_range', sheetId: 'data', range: 'A1:D26', format: { bold: true } },
      ],
    }),
  )
  value(
    await f.execute({
      summary: 'Name and protection',
      operations: [
        { op: 'rename_sheet', sheetId: 'data', name: 'Input' },
        { op: 'protect_sheet', sheetId: 'data', protected: true },
      ],
    }),
  )
  await finish(f)
  const data = f.workbook.getSheetBySheetId('data')!
  const total = f.workbook.getSheetBySheetId('total')!
  total.getRange('C1').setValue('Manual outside the formatted range')
  const before = f.state.editJournal
  expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
  focus(f)
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const check = (applied: boolean) => {
    expect(data.getSheetName()).toBe(applied ? 'Input' : 'Data')
    expect(f.state.editJournal.sheetProtection.get('data')).toBe(applied ? true : undefined)
    expect(total.getRange('C1').getValue()).toBe('Manual outside the formatted range')
    expect(f.state.editJournal).toBe(before)
    for (let row = 0; row < 26; row++) {
      for (let column = 0; column < 4; column++) {
        const address = `${String.fromCharCode(65 + column)}${row + 1}`
        expect(data.getRange(address).getCellStyleData()?.bl === 1, address).toBe(applied)
        expect(before.cells.get('data')?.get(`${row}:${column}`)?.style?.bold, address).toBe(
          applied ? true : undefined,
        )
      }
    }
  }
  for (let cycle = 0; cycle < 2; cycle++) {
    check(false)
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    check(true)
    expect(await commands.executeCommand('univer.command.redo')).toBe(true)
  }
  check(false)
  assertReleased(f)
})
