// SPDX-License-Identifier: Apache-2.0
import { ICommandService } from '@univerjs/core'
import { afterEach, expect, it, vi } from 'vitest'
import { recordSheetProtection, recordSetRangeValues } from '../src/renderer/edit-journal'
import { reserveSheetsMutations } from '../src/renderer/ai/shared-agent-mutation-authority'
import { workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = () => {
  const f = workbookFixture()
  fixtures.push(f)
  return f
}
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
const cellMutation = (value: number) => ({
  id: 'sheet.mutation.set-range-values',
  params: { unitId: 'wb', subUnitId: 'data', cellValue: { 0: { 0: { v: value, f: null } } } },
})
const reserve = (f: ReturnType<typeof fixture>, values = [7]) =>
  reserveSheetsMutations({
    commands: f.runtime.univer.__getInjector().get(ICommandService),
    journal: f.state.editJournal,
    unitId: 'wb',
    isCurrent: () => f.refs.lazyWorkbookRef.current === f.state,
    assertCurrent() {},
    mutations: values.map(cellMutation),
  })

it('allows only captured owned native mutations and journals them through the same authority', () => {
  const f = fixture()
  const lease = reserve(f)
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  expect(commands.syncExecuteCommand(cellMutation(99).id, cellMutation(99).params)).toBe(false)
  expect(() => recordSheetProtection(f.state.editJournal, 'data', true, false)).toThrow(/reserved/)
  expect(() => recordSetRangeValues(f.state.editJournal, 'data', { 0: { 0: { v: 99 } } })).toThrow(
    /reserved/,
  )
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
  expect(lease.execute(0)).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(7)
  expect(() => lease.execute(0)).toThrow(/already|order/)
  lease.release()
  f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('Manual')
  recordSheetProtection(f.state.editJournal, 'data', true, false)
  expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
})

it('rejects reentrant native and journal writes even inside an owned mutation notification', () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  let reentered: boolean | undefined
  let journalRejected = false
  const listener = commands.onCommandExecuted((event) => {
    if (event.id !== 'sheet.mutation.set-range-values') return
    reentered = commands.syncExecuteCommand(cellMutation(99).id, cellMutation(99).params)
    try {
      recordSheetProtection(f.state.editJournal, 'data', true, false)
    } catch {
      journalRejected = true
    }
  })
  const lease = reserve(f)
  expect(lease.execute(0)).toBe(true)
  expect(reentered).toBe(false)
  expect(journalRejected).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
  expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
  lease.release()
  listener.dispose()
})

it('rejects nested reservations, changed sources, cancelled guards and replayed leases', () => {
  const f = fixture()
  const lease = reserve(f)
  expect(() => reserve(f)).toThrow(/reserved/)
  f.refs.lazyWorkbookRef.current = { ...f.state }
  expect(() => lease.execute(0)).toThrow(/source/)
  lease.release()
  expect(() => lease.execute(0)).toThrow(/released/)
  f.refs.lazyWorkbookRef.current = f.state
  let cancelled = false
  const second = reserveSheetsMutations({
    commands: f.runtime.univer.__getInjector().get(ICommandService),
    journal: f.state.editJournal,
    unitId: 'wb',
    isCurrent: () => true,
    assertCurrent() {
      if (cancelled) throw new Error('cancelled')
    },
    mutations: [cellMutation(8)],
  })
  cancelled = true
  expect(() => second.execute(0)).toThrow('cancelled')
  second.release()
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
})

it('guards every exported journal mutation helper while preserving ordinary unreserved callers', async () => {
  const f = fixture()
  const journal = await import('../src/renderer/edit-journal')
  const writers = Object.entries(journal).filter(([name]) =>
    /^(record|remove|restore|update)[A-Z]/.test(name),
  )
  expect(writers.length).toBeGreaterThan(30)
  const lease = reserve(f)
  for (const [name, write] of writers) {
    expect(() => (write as (journal: unknown) => unknown)(f.state.editJournal), name).toThrow(
      /reserved/,
    )
  }
  lease.release()
})

it('does not authorize changed caller aliases, forged tokens, or notification token replay', async () => {
  const f = fixture()
  const { sheetsJournalPermit } = await import('../src/renderer/ai/shared-agent-mutation-authority')
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const mutation = cellMutation(7)
  const lease = reserveSheetsMutations({
    commands,
    journal: f.state.editJournal,
    unitId: 'wb',
    mutations: [mutation],
    isCurrent: () => true,
    assertCurrent() {},
  })
  mutation.params.cellValue[0][0].v = 99
  expect(() =>
    recordSetRangeValues(f.state.editJournal, 'data', {}, undefined, {} as never),
  ).toThrow(/reserved/)
  let replayRejected = false
  const listener = commands.onCommandExecuted((event, options) => {
    if (event.id !== mutation.id) return
    const params = event.params as typeof mutation.params
    try {
      recordSetRangeValues(
        f.state.editJournal,
        params.subUnitId,
        params.cellValue,
        undefined,
        sheetsJournalPermit(options),
      )
    } catch {
      replayRejected = true
    }
  })
  expect(lease.execute(0)).toBe(true)
  expect(replayRejected).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
  lease.release()
  listener.dispose()
})

it('stages real rename interceptor mutations under the same native and journal authority', async () => {
  const f = fixture()
  f.workbook.getSheetBySheetId('total')!.getRange('B1').setFormula('=Data!A1+3')
  const { SheetInterceptorService, SetWorksheetNameCommand } = await import('@univerjs/sheets')
  const params = { unitId: 'wb', subUnitId: 'data', name: 'Input' }
  const captured = f.runtime.univer
    .__getInjector()
    .get(SheetInterceptorService)
    .onCommandExecute({ id: SetWorksheetNameCommand.id, params })
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  let manualAccepted: boolean | undefined
  const observer = commands.onCommandExecuted((event) => {
    if (event.id !== 'sheet.mutation.set-worksheet-name') return
    manualAccepted = commands.syncExecuteCommand('sheet.mutation.set-range-values', {
      unitId: 'wb',
      subUnitId: 'total',
      cellValue: { 0: { 1: { f: '=Input!A1+99' } } },
    })
  })
  const mutations = [
    ...(captured.preRedos ?? []),
    { id: 'sheet.mutation.set-worksheet-name', params },
    ...captured.redos,
  ]
  const lease = reserveSheetsMutations({
    commands,
    journal: f.state.editJournal,
    unitId: 'wb',
    mutations: mutations as { id: string; params: Record<string, unknown> }[],
    isCurrent: () => true,
    assertCurrent() {},
  })
  try {
    for (let index = 0; index < mutations.length; index++) expect(lease.execute(index)).toBe(true)
    expect(manualAccepted).toBe(false)
    expect(f.workbook.getSheetBySheetId('total')!.getRange('B1').getFormula()).toBe('=Input!A1+3')
    expect(f.state.editJournal.cells.get('total')?.get('0:1')?.formula).toBe('=Input!A1+3')
    expect(f.state.editJournal.sheets.renamed.get('data')).toBe('Input')
  } finally {
    lease.release()
    observer.dispose()
  }
})

it('retains the reservation after a throwing post-commit observer and forbids further adoption', () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const observer = commands.onCommandExecuted((event) => {
    if (event.id === 'sheet.mutation.set-range-values') throw new Error('Observer failed')
  })
  const lease = reserve(f, [7, 8])
  expect(() => lease.execute(0)).toThrow('Observer failed')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(7)
  expect(() => lease.execute(1)).toThrow(/reconciliation/)
  expect(commands.syncExecuteCommand(cellMutation(99).id, cellMutation(99).params)).toBe(false)
  observer.dispose()
  lease.release()
})

it('keeps the captured payload immutable to reentrant observers and binds it to one workbook', () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  expect(() =>
    reserveSheetsMutations({
      commands,
      journal: f.state.editJournal,
      unitId: 'other',
      mutations: [cellMutation(7)],
      isCurrent: () => true,
      assertCurrent() {},
    }),
  ).toThrow(/another workbook/)
  const lease = reserve(f)
  const observer = commands.beforeCommandExecuted((event) => {
    if (event.id !== 'sheet.mutation.set-range-values') return
    const params = event.params as ReturnType<typeof cellMutation>['params']
    params.cellValue[0][0].v = 99
  })
  expect(lease.execute(0)).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(7)
  observer.dispose()
  lease.release()
})

it('releases source activity when native gate acquisition fails', async () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const hook = vi.spyOn(commands, 'beforeCommandExecuted').mockImplementationOnce(() => {
    throw new Error('Gate installation failed')
  })
  expect(() => reserve(f)).toThrow('Gate installation failed')
  hook.mockRestore()
  const { beginSheetsSourceActivity } =
    await import('../src/renderer/ai/shared-agent-source-activity')
  const release = beginSheetsSourceActivity(f.state.editJournal)
  expect(release).not.toBeNull()
  release?.()
  const lease = reserve(f)
  expect(lease.execute(0)).toBe(true)
  lease.release()
})

it('releases source activity even when native gate disposal throws', async () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const original = commands.beforeCommandExecuted.bind(commands)
  const hook = vi.spyOn(commands, 'beforeCommandExecuted').mockImplementationOnce((listener) => {
    const gate = original(listener)
    return {
      dispose() {
        gate.dispose()
        throw new Error('Gate disposal failed')
      },
    }
  })
  const lease = reserve(f)
  hook.mockRestore()
  expect(() => lease.release()).toThrow('Gate disposal failed')
  const { beginSheetsSourceActivity } =
    await import('../src/renderer/ai/shared-agent-source-activity')
  const release = beginSheetsSourceActivity(f.state.editJournal)
  expect(release).not.toBeNull()
  release?.()
  f.workbook.getSheetBySheetId('data')!.getRange('A1').setValue(99)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(99)
})

it('removes rejected native frames by identity without popping the active owned command', () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const stack = () => [
    ...(commands as unknown as { _commandExecutionStack: unknown[] })._commandExecutionStack,
  ]
  const before = stack()
  const lease = reserve(f)
  for (let index = 0; index < 20; index++) {
    expect(
      commands.syncExecuteCommand('sheet.command.set-range-values', {
        unitId: 'wb',
        subUnitId: 'data',
        range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
        value: [[{ v: 99 }]],
      }),
    ).toBe(false)
  }
  expect(stack()).toEqual(before)
  let nested = false
  const listener = commands.onCommandExecuted((event) => {
    if (event.id !== cellMutation(7).id) return
    const active = stack()
    expect(active.length).toBe(before.length + 1)
    expect(commands.syncExecuteCommand(cellMutation(99).id, cellMutation(99).params)).toBe(false)
    expect(stack()).toEqual(active)
    nested = true
  })
  expect(lease.execute(0)).toBe(true)
  expect(nested).toBe(true)
  expect(stack()).toEqual(before)
  lease.release()
  listener.dispose()
})

it('cleans its own native frame after an acknowledged raw mutation observer throws', () => {
  const f = fixture()
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const stack = () => [
    ...(commands as unknown as { _commandExecutionStack: unknown[] })._commandExecutionStack,
  ]
  const before = stack()
  const listener = commands.onCommandExecuted((event) => {
    if (event.id === cellMutation(7).id) throw new Error('Throwing observer')
  })
  const lease = reserve(f)
  expect(() => lease.execute(0)).toThrow('Throwing observer')
  expect(stack()).toEqual(before)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(7)
  lease.release()
  listener.dispose()
})

it('binds protection journal permits to the exact sheet and desired/original property values once', () => {
  const f = fixture()
  const lease = reserve(f)
  lease.journal(
    { kind: 'sheet-protection', sheetId: 'data', payload: { desired: true, original: false } },
    (token) => {
      expect(() => recordSheetProtection(f.state.editJournal, 'total', true, false, token)).toThrow(
        /reserved/,
      )
      expect(() => recordSheetProtection(f.state.editJournal, 'data', false, false, token)).toThrow(
        /reserved/,
      )
      expect(() => recordSheetProtection(f.state.editJournal, 'data', true, true, token)).toThrow(
        /reserved/,
      )
      recordSheetProtection(f.state.editJournal, 'data', true, false, token)
      expect(() => recordSheetProtection(f.state.editJournal, 'data', true, false, token)).toThrow(
        /reserved/,
      )
    },
  )
  expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
  expect(f.state.editJournal.sheetProtection.has('total')).toBe(false)
  lease.release()
  recordSheetProtection(f.state.editJournal, 'data', false, false)
  expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
})
