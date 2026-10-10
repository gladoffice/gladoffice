// SPDX-License-Identifier: Apache-2.0
// Public shared rename reservation, native history, and uncertain settlement acceptance.
import { afterEach, expect, it, vi } from 'vitest'
import { value, workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = () => {
  const f = workbookFixture()
  fixtures.push(f)
  return f
}
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))

it('never accepts then overwrites a reentrant manual formula during a combined rename', async () => {
  const f = fixture()
  await f.begin()
  const { ICommandService } = await import('@univerjs/core')
  let fired = false
  let manualAccepted = false
  const listener = f.runtime.univer
    .__getInjector()
    .get(ICommandService)
    .onCommandExecuted((event) => {
      if (fired || event.id !== 'sheet.mutation.set-worksheet-name') return
      fired = true
      f.workbook.getSheetBySheetId('total')!.getRange('B1').setFormula('=Input!A1+99')
      manualAccepted =
        f.workbook.getSheetBySheetId('total')!.getRange('B1').getFormula() === '=Input!A1+99'
    })
  const result = await f.execute({
    summary: 'Formula and rename',
    operations: [
      { op: 'set_formula', sheetId: 'total', address: 'B1', formula: '=Data!A1+3' },
      { op: 'rename_sheet', sheetId: 'data', name: 'Input' },
    ],
  })
  listener.dispose()
  expect({
    result,
    formula: f.workbook.getSheetBySheetId('total')!.getRange('B1').getFormula(),
    journal: f.state.editJournal.cells.get('total')?.get('0:1')?.formula,
  }).toMatchObject(
    manualAccepted
      ? {
          result: { ok: false, code: 'indeterminate' },
          formula: '=Input!A1+99',
          journal: '=Input!A1+99',
        }
      : { result: { ok: true }, formula: '=Input!A1+3', journal: '=Input!A1+3' },
  )
})

it('preserves native rename command events and history, then restores ordinary commands', async () => {
  const f = fixture()
  await f.begin()
  const { ICommandService, IUniverInstanceService } = await import('@univerjs/core')
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const seen: string[] = []
  const before = commands.beforeCommandExecuted((event) => {
    if (event.id === 'sheet.command.set-worksheet-name') seen.push('before')
  })
  const after = commands.onCommandExecuted((event) => {
    if (event.id === 'sheet.command.set-worksheet-name') seen.push('after')
  })
  const result = await f.execute({
    summary: 'Rename',
    operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
  })
  expect(result.ok).toBe(true)
  expect(seen).toEqual(['before', 'after'])
  f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit(f.workbook.getId())
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Data')
  f.workbook.getSheetBySheetId('data')!.setName('Manual')
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Manual')
  expect(seen).toEqual(['before', 'after', 'before', 'after'])
  before.dispose()
  after.dispose()
})

it.each(['throw', 'replace', 'revoke'] as const)(
  'retains uncertain rename settlement after a %s observer',
  async (failure) => {
    const f = fixture()
    await f.begin()
    const { ICommandService } = await import('@univerjs/core')
    const listener = f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted((event) => {
        if (event.id !== 'sheet.mutation.set-worksheet-name') return
        if (failure === 'replace') f.refs.lazyWorkbookRef.current = { ...f.state }
        else if (failure === 'revoke') void f.surface.setAccess({ generation: 2, available: false })
        else throw new Error('After raw rename commit')
      })
    const result = await f.execute({
      summary: 'Rename',
      operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
    })
    listener.dispose()
    expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(await f.surface.queryRun({ ...f.request(), runId: 'run' })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    f.workbook.getSheetBySheetId('data')!.setName('Manual after failure')
    expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Manual after failure')
  },
)

it('does not clear uncertainty when a listener throws before the journal and receipt observers run', async () => {
  let early!: { dispose(): void }
  const f = workbookFixture(true, false, (commands) => {
    early = commands.onCommandExecuted((event) => {
      if (event.id === 'sheet.mutation.set-worksheet-name') throw new Error('Before journal')
    })
  })
  fixtures.push(f)
  await f.begin()
  expect(
    await f.execute({
      summary: 'Rename',
      operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
    }),
  ).toMatchObject({ ok: false, code: 'indeterminate' })
  early.dispose()
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Input')
  expect(f.state.editJournal.sheets.renamed.has('data')).toBe(false)
  expect(
    await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }),
  ).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(await f.surface.queryRun({ ...f.request(), runId: 'run' })).toMatchObject({
    ok: false,
    code: 'indeterminate',
  })
})

it('restores original native descriptors even when wrapper registration fails partway', async () => {
  const f = fixture()
  await f.begin()
  const { ICommandService } = await import('@univerjs/core')
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const originalRegister = commands.registerCommand.bind(commands)
  let failed = false
  const register = vi.spyOn(commands, 'registerCommand').mockImplementation((command) => {
    if (!failed && command.id === 'sheet.command.set-worksheet-name') {
      failed = true
      throw new Error('Registration failed')
    }
    return originalRegister(command)
  })
  const result = await f.execute({
    summary: 'Rename',
    operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
  })
  register.mockRestore()
  expect(result).toMatchObject({ ok: true, value: { execution: { isError: true }, receipts: [] } })
  f.workbook.getSheetBySheetId('data')!.setName('Manual')
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Manual')
})

it('selective rename undo rejects reentrant native edits and preserves unrelated manual work', async () => {
  const f = fixture()
  await f.begin()
  expect(
    (
      await f.execute({
        summary: 'Rename',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
      })
    ).ok,
  ).toBe(true)
  await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' })
  f.workbook.getSheetBySheetId('total')!.getRange('C1').setValue('Manual')
  const { ICommandService } = await import('@univerjs/core')
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  let accepted: boolean | undefined
  const listener = commands.onCommandExecuted((event) => {
    if (event.id !== 'sheet.mutation.set-worksheet-name') return
    accepted = commands.syncExecuteCommand('sheet.mutation.set-range-values', {
      unitId: 'wb',
      subUnitId: 'total',
      cellValue: { 0: { 2: { v: 'Overwritten' } } },
    })
  })
  expect(
    await f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } })
  listener.dispose()
  expect(accepted).toBe(false)
  expect(f.workbook.getSheetBySheetId('total')!.getRange('C1').getValue()).toBe('Manual')
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Data')
})

it('keeps real formula recalculation and native undo working after the reserved rename', async () => {
  const f = fixture()
  await f.begin()
  expect(
    (
      await f.execute({
        summary: 'Rename',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
      })
    ).ok,
  ).toBe(true)
  await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' })
  f.workbook.getSheetBySheetId('data')!.getRange('A1').setValue(7)
  await expect
    .poll(() => f.workbook.getSheetBySheetId('total')!.getRange('A1').getValue(), { timeout: 3000 })
    .toBe(14)
  expect(
    await f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
  expect(f.workbook.getSheetBySheetId('total')!.getRange('A1').getFormula()).toBe('=Data!A1*2')
  await expect
    .poll(() => f.workbook.getSheetBySheetId('total')!.getRange('A1').getValue(), { timeout: 3000 })
    .toBe(14)
})

it('refuses rename undo before any inverse when a source activity is already running', async () => {
  const f = fixture()
  await f.begin()
  await f.execute({
    summary: 'Rename',
    operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
  })
  await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' })
  const { beginSheetsSourceActivity } =
    await import('../src/renderer/ai/shared-agent-source-activity')
  const release = beginSheetsSourceActivity(f.state.editJournal)!
  expect(
    await f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } }),
  ).toMatchObject({ ok: true, value: { status: 'conflict' } })
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Input')
  release()
  expect(
    await f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } })
})

it('rename inverse never overwrites a manual formula accepted while native interceptors stage', async () => {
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
    const { ICommandService } = await import('@univerjs/core')
    const commands = f.runtime.univer.__getInjector().get(ICommandService)
    const stack = () => [
      ...(commands as unknown as { _commandExecutionStack: unknown[] })._commandExecutionStack,
    ]
    const beforeStack = stack()
    let accepted = false
    const intercept = f.runtime.univer
      .__getInjector()
      .get(SheetInterceptorService)
      .interceptCommand({
        getMutations(command) {
          if (command.id === SetWorksheetNameCommand.id) {
            f.workbook.getSheetBySheetId('total')!.getRange('A1').setFormula('=Input!A1+99')
            accepted =
              f.workbook.getSheetBySheetId('total')!.getRange('A1').getFormula() === '=Input!A1+99'
          }
          return { redos: [], undos: [] }
        },
      })
    const outcome = await f.surface.undo({
      ...f.request(),
      expected: f.host.current()!,
      target: { runId: 'run' },
    })
    intercept.dispose()
    expect(stack()).toEqual(beforeStack)
    expect({
      accepted,
      outcome,
      formula: f.workbook.getSheetBySheetId('total')!.getRange('A1').getFormula(),
      journal: f.state.editJournal.cells.get('total')?.get('0:0')?.formula,
    }).toMatchObject(
      accepted
        ? {
            outcome: { ok: false, code: 'indeterminate' },
            formula: '=Input!A1+99',
            journal: '=Input!A1+99',
          }
        : { outcome: { ok: true, value: { status: 'undone' } } },
    )
  } finally {
    f.dispose()
  }
})
