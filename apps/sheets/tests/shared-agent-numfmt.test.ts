// SPDX-License-Identifier: Apache-2.0
import { ICommandService, IUniverInstanceService } from '@univerjs/core'
import { INumfmtService, UniverSheetsNumfmtPlugin } from '@univerjs/preset-sheets-core'
import { afterEach, expect, it } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'
import { recordSetNumfmt } from '../src/renderer/edit-journal'
import { reserveSheetsMutations } from '../src/renderer/ai/shared-agent-mutation-authority'

const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (full = true, beforeJournal?: Parameters<typeof workbookFixture>[2]) => {
  const f = workbookFixture(full, false, beforeJournal, (univer) =>
    univer.registerPlugin(UniverSheetsNumfmtPlugin),
  )
  fixtures.push(f)
  return f
}
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
const pattern = (f: ReturnType<typeof fixture>, row = 0, column = 0) =>
  f.runtime.univer.__getInjector().get(INumfmtService).getValue('wb', 'data', row, column)
    ?.pattern ?? null
const finish = async (f: ReturnType<typeof fixture>) =>
  value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
const undo = (f: ReturnType<typeof fixture>) =>
  f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } })

it.each([
  [true, null, '0.00'],
  [true, 'General', '0.00%'],
  [true, '0.000', null],
  [false, '0.000', '#,##0.00'],
] as const)(
  'restores native number format (full %s, before %s, applied %s)',
  async (full, before, applied) => {
    const f = fixture(full)
    const sheet = f.workbook.getSheetBySheetId('data')!
    if (before !== null) sheet.getRange('A1').setNumberFormat(before)
    expect(pattern(f)).toBe(before)
    await f.begin()
    const result = value(
      await f.execute({
        summary: 'Format number',
        operations: [
          { op: 'format_range', sheetId: 'data', range: 'A1', format: { numberFormat: applied } },
        ],
      }),
    )
    expect(result.execution.isError).not.toBe(true)
    expect(result.receipts[0]?.undo).toBe('selective')
    const after = applied ?? 'General'
    expect(pattern(f)).toBe(after)
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.numberFormat).toBe(after)
    await finish(f)
    sheet.getRange('A1').setValue(51)
    sheet.getRange('A1').setFontStyle('italic')
    sheet.getRange('B1').setValue('Manual elsewhere')
    const native = f.runtime.univer
      .__getInjector()
      .get(INumfmtService)
      .getValue('wb', 'data', 0, 0)!
    native._cache = { result: { v: 'Derived rendering' }, parameters: 1 }
    expect(await undo(f)).toMatchObject({ ok: true, value: { status: 'undone' } })
    const restored = () => {
      expect(pattern(f)).toBe(before)
      expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.numberFormat).toBe(
        before ?? undefined,
      )
      expect(sheet.getRange('A1').getCellDatas()[0]?.[0]?.v).toBe(51)
      expect(sheet.getRange('A1').getCellStyleData()?.it).toBe(1)
      expect(sheet.getRange('B1').getValue()).toBe('Manual elsewhere')
    }
    restored()
    f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(pattern(f)).toBe(after)
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.numberFormat).toBe(after)
    expect(
      await f.runtime.univer
        .__getInjector()
        .get(ICommandService)
        .executeCommand('univer.command.redo'),
    ).toBe(true)
    restored()
  },
)

it('rejects a changed authoritative pattern before undoing any other receipt', async () => {
  const f = fixture()
  await f.begin()
  const result = value(
    await f.execute({
      summary: 'Cell and number',
      operations: [
        { op: 'set_cell', sheetId: 'data', address: 'B1', value: 9 },
        { op: 'format_range', sheetId: 'data', range: 'A1', format: { numberFormat: '0.00' } },
      ],
    }),
  )
  expect(result.execution.isError).not.toBe(true)
  expect(result.receipts[0]?.undo).toBe('selective')
  await finish(f)
  f.workbook.getSheetBySheetId('data')!.getRange('A1').setNumberFormat('0.000%')
  expect(value(await undo(f)).status).toBe('conflict')
  expect(pattern(f)).toBe('0.000%')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBe(9)
})

it('holds exact number-format authority across reentrant native and journal attempts', async () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const accepted: boolean[] = []
  let rejected = 0
  const listener = commands.onCommandExecuted((event) => {
    if (event.id !== 'sheet.mutation.set.numfmt') return
    accepted.push(
      commands.syncExecuteCommand('sheet.command.numfmt.set.numfmt', {
        unitId: 'wb',
        subUnitId: 'total',
        values: [{ row: 0, col: 0, pattern: '0.000%' }],
      }),
    )
    try {
      recordSetNumfmt(f.state.editJournal, 'total', {
        refMap: { x: { pattern: '0.000%' } },
        values: { x: { ranges: [{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }] } },
      })
    } catch {
      rejected++
    }
  })
  await f.begin()
  const applied = value(
    await f.execute({
      summary: 'Number format',
      operations: [
        { op: 'format_range', sheetId: 'data', range: 'A1', format: { numberFormat: '0.00' } },
      ],
    }),
  )
  listener.dispose()
  expect(applied.execution.isError).not.toBe(true)
  expect(applied.receipts[0]?.undo).toBe('selective')
  expect(accepted).toEqual([false])
  expect(rejected).toBe(1)
  expect(
    f.runtime.univer.__getInjector().get(INumfmtService).getValue('wb', 'total', 0, 0),
  ).toBeNull()
  expect(f.state.editJournal.cells.has('total')).toBe(false)
})

it('binds number-format journal permits to the exact pattern ranges sheet and journal once', () => {
  const f = fixture()
  const other = fixture()
  const payload = {
    refMap: { x: { pattern: '0.00' } },
    values: { x: { ranges: [{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }] } },
  }
  const lease = reserveSheetsMutations({
    commands: f.runtime.univer.__getInjector().get(ICommandService),
    journal: f.state.editJournal,
    unitId: 'wb',
    mutations: [],
    isCurrent: () => true,
    assertCurrent() {},
  })
  lease.journal({ kind: 'number-format', sheetId: 'data', payload }, (token) => {
    expect(() => recordSetNumfmt(other.state.editJournal, 'data', payload, token)).toThrow(
      /reserved/,
    )
    expect(() => recordSetNumfmt(f.state.editJournal, 'total', payload, token)).toThrow(/reserved/)
    expect(() =>
      recordSetNumfmt(
        f.state.editJournal,
        'data',
        { ...payload, refMap: { x: { pattern: '0.000%' } } },
        token,
      ),
    ).toThrow(/reserved/)
    expect(() =>
      recordSetNumfmt(
        f.state.editJournal,
        'data',
        { ...payload, values: { x: { ranges: [] } } },
        token,
      ),
    ).toThrow(/reserved/)
    recordSetNumfmt(f.state.editJournal, 'data', payload, token)
    expect(() => recordSetNumfmt(f.state.editJournal, 'data', payload, token)).toThrow(/reserved/)
  })
  lease.release()
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.numberFormat).toBe('0.00')
  expect(other.state.editJournal.cells.size).toBe(0)
})

it('combines repeated number formats with cells rename and protection in one native inverse', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('A1').setNumberFormat('0.0')
  await f.begin()
  for (const numberFormat of ['0.00', '0.000'])
    expect(
      value(
        await f.execute({
          summary: 'Repeated format',
          operations: [
            { op: 'format_range', sheetId: 'data', range: 'A1', format: { numberFormat } },
          ],
        }),
      ).execution.isError,
    ).not.toBe(true)
  expect(
    value(
      await f.execute({
        summary: 'Mixed properties',
        operations: [
          { op: 'set_cell', sheetId: 'data', address: 'B1', value: 9 },
          { op: 'rename_sheet', sheetId: 'data', name: 'Input' },
          { op: 'protect_sheet', sheetId: 'data', protected: true },
        ],
      }),
    ).execution.isError,
  ).not.toBe(true)
  await finish(f)
  sheet.getRange('A1').setValue(51)
  sheet.getRange('A1').setFontStyle('italic')
  expect(value(await undo(f)).status).toBe('undone')
  expect(pattern(f)).toBe('0.0')
  expect(sheet.getSheetName()).toBe('Data')
  expect(sheet.getRange('B1').getValue()).toBeNull()
  expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
  f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(pattern(f)).toBe('0.000')
  expect(sheet.getSheetName()).toBe('Input')
  expect(sheet.getRange('B1').getValue()).toBe(9)
  expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
  expect(sheet.getRange('A1').getCellDatas()[0]?.[0]?.v).toBe(51)
  expect(sheet.getRange('A1').getCellStyleData()?.it).toBe(1)
})

it('retains all number-format journal callbacks across a 104-cell native undo redo item', async () => {
  const f = fixture()
  await f.begin()
  const applied = value(
    await f.execute({
      summary: 'Formats',
      operations: [
        { op: 'format_range', sheetId: 'data', range: 'A1:H13', format: { numberFormat: '0.00' } },
      ],
    }),
  )
  expect(applied.execution.isError).not.toBe(true)
  expect(applied.receipts[0]?.undo).toBe('selective')
  await finish(f)
  expect(value(await undo(f)).status).toBe('undone')
  const check = (expected: string | null) => {
    for (let row = 0; row < 13; row++)
      for (let col = 0; col < 8; col++) {
        expect(pattern(f, row, col)).toBe(expected)
        expect(
          f.state.editJournal.cells.get('data')?.get(`${row}:${col}`)?.style?.numberFormat,
        ).toBe(expected ?? undefined)
      }
  }
  check(null)
  f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  check('0.00')
  expect(
    await f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .executeCommand('univer.command.redo'),
  ).toBe(true)
  check(null)
})

it.each(['larger', 'forced-tail'] as const)(
  'retains uncertainty after a swallowed number-format observer failure on the %s path',
  async (mode) => {
    const f = fixture(true, (commands) =>
      commands.onCommandExecuted((event) => {
        if (event.id === 'sheet.mutation.set.numfmt') throw new Error('Native observer failed')
      }),
    )
    if (mode === 'larger') {
      f.workbook.getSheetBySheetId('data')!.getSheet().setRowCount(2100)
      f.state.file.sheets[0] = { ...f.state.file.sheets[0]!, rowCount: 2100 }
    }
    await f.begin()
    const result = await f.execute({
      summary: 'Tail-only number format',
      operations: [
        {
          op: 'format_range',
          sheetId: 'data',
          range: mode === 'larger' ? 'A1:A2001' : 'A1',
          format: {
            numberFormat: '0.00',
            ...(mode === 'forced-tail' ? { border: { type: 'all' } } : {}),
          },
        },
      ],
    })
    expect(pattern(f)).toBe('0.00')
    expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(await f.surface.queryRun({ ...f.request(), runId: 'run' })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    const commands = f.runtime.univer.__getInjector().get(ICommandService) as ICommandService & {
      _commandExecutionStack: unknown[]
    }
    expect(commands._commandExecutionStack).toEqual([])
  },
)

it('keeps larger number formats tail-only and rejects operations beyond the existing budget', async () => {
  const f = fixture()
  f.workbook.getSheetBySheetId('data')!.getSheet().setRowCount(2100)
  f.state.file.sheets[0] = { ...f.state.file.sheets[0]!, rowCount: 2100 }
  await f.begin()
  const applied = value(
    await f.execute({
      summary: 'Larger format',
      operations: [
        {
          op: 'format_range',
          sheetId: 'data',
          range: 'A1:A2001',
          format: { numberFormat: '0.00' },
        },
      ],
    }),
  )
  expect(applied.execution.isError).not.toBe(true)
  expect(applied.receipts[0]?.undo).toBe('tail-only')
  expect(pattern(f, 2000, 0)).toBe('0.00')
  await finish(f)
  f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('Unrelated manual')
  expect(value(await undo(f)).status).toBe('conflict')
  expect(pattern(f, 2000, 0)).toBe('0.00')

  const oversized = fixture()
  await oversized.begin()
  const rejected = value(
    await oversized.execute({
      summary: 'Beyond budget',
      operations: [
        {
          op: 'format_range',
          sheetId: 'data',
          range: 'A1:A200001',
          format: { numberFormat: '0.00' },
        },
      ],
    }),
  )
  expect(rejected.execution.isError).toBe(true)
  expect(rejected.receipts).toEqual([])
  expect(pattern(oversized)).toBeNull()
})

it('retains uncertainty when a number-format observer throws before journal acknowledgement', async () => {
  const f = fixture(true, (commands) =>
    commands.onCommandExecuted((event) => {
      if (event.id === 'sheet.mutation.set.numfmt')
        throw new Error('Observer failed after native number-format commit')
    }),
  )
  await f.begin()
  const commands = f.runtime.univer.__getInjector().get(ICommandService) as ICommandService & {
    _commandExecutionStack: unknown[]
  }
  const priorFrames = [...commands._commandExecutionStack]
  const result = await f.execute({
    summary: 'Number format',
    operations: [
      { op: 'format_range', sheetId: 'data', range: 'A1', format: { numberFormat: '0.00' } },
    ],
  })
  expect(pattern(f)).toBe('0.00')
  expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(await f.surface.queryRun({ ...f.request(), runId: 'run' })).toMatchObject({
    ok: false,
    code: 'indeterminate',
  })
  expect(commands._commandExecutionStack).toEqual(priorFrames)
})
