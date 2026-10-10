// SPDX-License-Identifier: Apache-2.0
// Mixed source/output whole-run undo: real Univer commands and the real strong output host.
import { afterEach, expect, it } from 'vitest'
import { ICommandService } from '@univerjs/core'
import { SetRangeValuesCommand } from '@univerjs/sheets'
import { beginSheetsSourceActivity } from '../src/renderer/ai/shared-agent-source-activity'
import { value, workbookFixture } from './shared-agent-fixture'
import {
  addSheet,
  armedThrow,
  cellAt,
  mixedFixture,
  mixedFixtures,
  text,
} from './shared-agent-mixed-fixture'

afterEach(() => mixedFixtures.splice(0).forEach((fixture) => fixture.dispose()))
it('Sheets CSV output publishes an unsaved worksheet copy only after host acknowledgement', async () => {
  const m = mixedFixture()
  const context = await m.begin()
  expect(
    context.manifest.tools.find((entry) => entry.tool.name === 'create_document')?.effect,
  ).toBe('new-document')
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'B1', value: 'AI value' }])
  const result = await m.output('data')
  expect(result.receipts).toEqual([expect.objectContaining({ kind: 'new-document' })])
  expect(m.targets).toHaveLength(1)
  expect(m.targets[0]!.file.name).toBe('Export.csv')
  expect(m.targets[0]!.file.mimeType).toBe('text/csv')
  expect(text(m.targets[0]!.file)).toContain('2,AI value')
  const refused = value(
    await m.call('create_document', { type: 'xlsx', sheetId: 'data', title: 'Book' }),
  )
  expect(refused.receipts).toEqual([])
  expect(refused.execution.mutated).toBe(false)
  expect(m.targets).toHaveLength(1)
})

it.each([true, false])(
  'mixed undo restores the source and removes the output in one decision in lazy and full mode (full %s)',
  async (full) => {
    const m = mixedFixture({ full })
    addSheet(m, 'report', 'Report')
    await m.begin()
    await m.edit([
      { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
      full
        ? { op: 'set_formula', sheetId: 'report', address: 'A1', formula: '=Data!A1+1' }
        : { op: 'set_cell', sheetId: 'report', address: 'A1', value: 'Copied' },
      { op: 'format_range', sheetId: 'data', range: 'B1', format: { bold: true } },
    ])
    await m.edit([{ op: 'rename_sheet', sheetId: 'total', name: 'Summary' }])
    await m.edit([{ op: 'protect_sheet', sheetId: 'data', protected: true }])
    await m.output('report')
    await m.finish()
    expect(m.targets[0]!.closed).toBe(false)
    m.cell('data', 'E5').setValue('Manual later')
    const manual = m.history().undo.at(-1)
    const before = m.history().undo.length

    expect(await m.undo()).toMatchObject({
      ok: true,
      value: { status: 'undone', undoneReceiptIds: expect.any(Array) },
    })
    expect(m.targets[0]!.closed).toBe(true)
    expect(m.cell('data', 'A1').getValue()).toBe(2)
    expect(m.cell('report', 'A1').getFormula()).toBe('')
    expect(m.cell('report', 'A1').getValue()).toBe(null)
    expect(m.cell('data', 'B1').getCellStyleData()?.bl).not.toBe(1)
    expect(m.f.workbook.getSheetBySheetId('total')!.getSheetName()).toBe('Total')
    expect(m.cell('total', 'A1').getFormula()).toBe('=Data!A1*2')
    expect(m.f.state.editJournal.sheetProtection.has('data')).toBe(false)
    expect(m.cell('data', 'E5').getValue()).toBe('Manual later')
    expect(m.journal('data', '4:4')?.value).toBe('Manual later')
    // File identity and lazy mappings are untouched: no replacement lifecycle ran.
    expect(m.f.refs.lazyWorkbookRef.current).toBe(m.f.state)
    expect(m.f.state.file.sessionId).toBe('file-session')
    expect(m.f.state.loadedRanges.get('data')).toEqual({
      startRow: 0,
      endRow: 39,
      startColumn: 0,
      endColumn: 9,
    })
    // One inverse history item above the preserved manual item.
    const after = m.history().undo
    expect(after).toHaveLength(before + 1)
    expect(after.at(-2)).toBe(manual)
    expect(m.barrier()).toBe(0)
    expect(m.sourceSaveAllowed()).toBe(true)
    expect(m.calls.reserve).toHaveLength(1)
    expect(m.calls.undo).toHaveLength(1)
    expect(m.calls.release).toHaveLength(1)
    // Ordinary native undo and redo move the whole inverse as one item.
    m.focus()
    expect(await m.f.runtime.univerAPI.undo()).toBe(true)
    expect(m.cell('data', 'A1').getValue()).toBe(7)
    expect(m.f.workbook.getSheetBySheetId('total')!.getSheetName()).toBe('Summary')
    expect(m.cell('data', 'E5').getValue()).toBe('Manual later')
    expect(
      await m.f.runtime.univer
        .__getInjector()
        .get(ICommandService)
        .executeCommand('univer.command.redo'),
    ).toBe(true)
    expect(m.cell('data', 'A1').getValue()).toBe(2)
    expect(m.f.workbook.getSheetBySheetId('total')!.getSheetName()).toBe('Total')
    expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'already-undone' } })
  },
)

it('mixed undo refuses tail-only participants and hosts without strong reservations before any change', async () => {
  const tail = mixedFixture()
  await tail.begin()
  expect(
    (await tail.edit([{ op: 'insert_rows', sheetId: 'data', row: 5, count: 1 }])).receipts,
  ).toEqual([expect.objectContaining({ undo: 'tail-only' })])
  await tail.output('data')
  await tail.finish()
  const tailHistory = tail.history().undo.length
  expect(await tail.undo()).toMatchObject({ ok: false, code: 'unsupported' })
  expect(tail.calls.reserve).toHaveLength(0)
  expect(tail.targets[0]!.closed).toBe(false)
  expect(tail.history().undo).toHaveLength(tailHistory)

  const weak = mixedFixture({ strong: false })
  await weak.begin()
  await weak.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await weak.output('data')
  await weak.finish()
  expect(await weak.undo()).toMatchObject({ ok: false, code: 'unsupported' })
  expect(weak.cell('data', 'A1').getValue()).toBe(7)
  expect(weak.targets[0]!.closed).toBe(false)
})

it.each(['first-cell', 'later-cell'] as const)(
  'mixed undo compensates a throwing native observer and reports a clean unchanged failure (%s)',
  async (where) => {
    const injected = armedThrow(
      where === 'first-cell' ? cellAt('data', 0, 0) : cellAt('data', 0, 2),
    )
    const m = mixedFixture({ beforeJournal: injected.install })
    await m.begin()
    await m.edit([
      { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
      { op: 'set_cell', sheetId: 'data', address: 'C1', value: 'AI text' },
      { op: 'format_range', sheetId: 'data', range: 'B1', format: { bold: true } },
    ])
    await m.edit([{ op: 'rename_sheet', sheetId: 'total', name: 'Summary' }])
    await m.output('data')
    await m.finish()
    m.cell('data', 'E5').setValue('Manual later')
    const history = m.history()
    const journal = structuredClone([...m.f.state.editJournal.cells.get('data')!])
    const formula = m.cell('total', 'A1').getFormula()

    injected.state.armed = 1
    expect(await m.undo()).toMatchObject({ ok: false, code: 'aborted' })
    expect(injected.state.fired).toBe(1)
    expect(m.cell('data', 'A1').getValue()).toBe(7)
    expect(m.cell('data', 'C1').getValue()).toBe('AI text')
    expect(m.cell('data', 'B1').getCellStyleData()?.bl).toBe(1)
    expect(m.f.workbook.getSheetBySheetId('total')!.getSheetName()).toBe('Summary')
    expect(m.cell('total', 'A1').getFormula()).toBe(formula)
    // The journal is restored canonically (cell-entry order is not significant).
    expect(new Map(m.f.state.editJournal.cells.get('data')!)).toEqual(new Map(journal))
    expect(m.history().undo).toEqual(history.undo)
    expect(m.history().redo).toEqual(history.redo)
    expect(m.targets[0]!.closed).toBe(false)
    expect(m.barrier()).toBe(0)
    expect(m.sourceSaveAllowed()).toBe(true)
    expect(m.calls.undo).toHaveLength(0)
    expect(m.calls.release).toHaveLength(1)

    // The clean failure is retryable with a new request.
    expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(m.cell('data', 'A1').getValue()).toBe(2)
    expect(m.cell('data', 'C1').getValue()).toBe(null)
    expect(m.f.workbook.getSheetBySheetId('total')!.getSheetName()).toBe('Total')
    expect(m.cell('data', 'E5').getValue()).toBe('Manual later')
    expect(m.targets[0]!.closed).toBe(true)
    expect(m.barrier()).toBe(0)
  },
)

it.each(['read-only', 'source-replace'] as const)(
  'mixed undo keeps every lock when compensation cannot be verified and reconciles without overwriting manual edits (%s)',
  async (mode) => {
    let armed = false
    const m: ReturnType<typeof mixedFixture> = mixedFixture({
      beforeJournal: (commands) =>
        commands.onCommandExecuted((event) => {
          if (!armed || event.id !== 'sheet.mutation.set-range-values') return
          if (!cellAt('data', 0, 0)(event.params as { subUnitId: string })) return
          armed = false
          if (mode === 'read-only') m.f.setEditable(false)
          else m.f.refs.lazyWorkbookRef.current = { ...m.f.state }
        }),
    })
    await m.begin()
    await m.edit([
      { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
      { op: 'set_cell', sheetId: 'data', address: 'B1', value: 8 },
    ])
    await m.output('data')
    await m.finish()
    armed = true
    const request = m.undoRequest()
    expect(await m.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(m.targets[0]!.closed).toBe(false)
    expect(m.barrier()).toBe(1)
    expect(m.sourceSaveAllowed()).toBe(false)
    expect(m.calls.release).toHaveLength(0)
    expect(m.calls.undo).toHaveLength(0)
    // Another run or undo cannot start while the transaction is unresolved.
    expect(
      await m.source.undo({ ...m.undoRequest(), target: { receiptId: 'other' } }),
    ).toMatchObject({ ok: false, code: 'indeterminate' })
    // Unrelated manual work remains possible and is preserved by reconciliation.
    m.f.refs.lazyWorkbookRef.current = m.f.state
    m.cell('data', 'D4').setValue('Manual unrelated')
    // Reconciliation keeps waiting while the source is still unavailable.
    if (mode === 'read-only')
      expect(await m.source.reconcileUndo!(request)).toMatchObject({
        ok: false,
        code: 'indeterminate',
      })
    m.f.setEditable(true)
    expect(await m.source.reconcileUndo!(request)).toMatchObject({ ok: false, code: 'aborted' })
    expect(m.cell('data', 'A1').getValue()).toBe(7)
    expect(m.cell('data', 'B1').getValue()).toBe(8)
    expect(m.cell('data', 'D4').getValue()).toBe('Manual unrelated')
    expect(m.targets[0]!.closed).toBe(false)
    expect(m.barrier()).toBe(0)
    expect(m.sourceSaveAllowed()).toBe(true)
    expect(m.calls.release).toHaveLength(1)
    // A replaced source expires its receipts; otherwise the clean failure is retryable.
    expect(await m.undo()).toMatchObject({
      ok: true,
      value: { status: mode === 'source-replace' ? 'expired' : 'undone' },
    })
    expect(m.cell('data', 'D4').getValue()).toBe('Manual unrelated')
  },
)

it('mixed undo never overwrites a manual edit made to a target while unresolved', async () => {
  let armed = false
  const m: ReturnType<typeof mixedFixture> = mixedFixture({
    beforeJournal: (commands) =>
      commands.onCommandExecuted((event) => {
        if (!armed || event.id !== 'sheet.mutation.set-range-values') return
        if (!cellAt('data', 0, 0)(event.params as { subUnitId: string })) return
        armed = false
        m.f.setEditable(false)
      }),
  })
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  armed = true
  const request = m.undoRequest()
  expect(await m.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  m.cell('data', 'A1').setValue('Manual target')
  m.f.setEditable(true)
  expect(await m.source.reconcileUndo!(request)).toMatchObject({
    ok: false,
    code: 'indeterminate',
  })
  expect(m.cell('data', 'A1').getValue()).toBe('Manual target')
  expect(m.targets[0]!.closed).toBe(false)
  expect(m.barrier()).toBe(1)
})

it('mixed undo replays one source decision after a lost source acknowledgement', async () => {
  const m = mixedFixture()
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  const request = m.undoRequest()
  const first = await m.undo(request)
  expect(first).toMatchObject({ ok: true, value: { status: 'undone' } })
  const items = m.history().undo.length
  // The runtime lost the reply: exact replay and reconciliation return the same decision.
  expect(await m.undo(request)).toEqual(first)
  expect(await m.source.reconcileUndo!(request)).toEqual(first)
  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'already-undone' } })
  expect(m.history().undo).toHaveLength(items)
  expect(m.calls.reserve).toHaveLength(1)
  expect(m.calls.undo).toHaveLength(1)
  expect(m.cell('data', 'A1').getValue()).toBe(2)
})

it.each(['read-only', 'dispose', 'overlap'] as const)(
  'mixed undo aborts unchanged on cancellation readonly or disposal before adoption (%s)',
  async (mode) => {
    const m = mixedFixture()
    await m.begin()
    await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
    await m.output('data')
    await m.finish()
    const history = m.history()
    m.hooks.reserveOutputUndo = async (request, next) => {
      const reply = await next(request)
      if (mode === 'read-only') m.f.setEditable(false)
      if (mode === 'dispose') m.f.surface.dispose()
      if (mode === 'overlap') m.cell('data', 'A1').setValue('Manual during reservation')
      return reply
    }
    const result = await m.undo()
    expect(result).toMatchObject(
      mode === 'overlap'
        ? { ok: true, value: { status: 'conflict' } }
        : { ok: false, code: mode === 'dispose' ? 'disposed' : 'forbidden' },
    )
    expect(m.cell('data', 'A1').getValue()).toBe(
      mode === 'overlap' ? 'Manual during reservation' : 7,
    )
    if (mode !== 'overlap') expect(m.history()).toEqual(history)
    expect(m.targets[0]!.closed).toBe(false)
    expect(m.calls.release).toHaveLength(1)
    expect(m.calls.undo).toHaveLength(0)
    expect(m.barrier()).toBe(0)
    expect(m.sourceSaveAllowed()).toBe(true)
  },
)

it('mixed undo keeps the committed decision when disposed after adoption', async () => {
  const m = mixedFixture()
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  m.hooks.undoOutputs = async (request, next) => {
    m.f.surface.dispose()
    return next(request)
  }
  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(m.cell('data', 'A1').getValue()).toBe(2)
  expect(m.targets[0]!.closed).toBe(true)
  expect(m.barrier()).toBe(0)
})

it('mixed undo treats a known host preparation failure as clean and retains an unknown acquisition', async () => {
  const m = mixedFixture()
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  m.targets[0]!.edited = true
  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'conflict' } })
  expect(m.cell('data', 'A1').getValue()).toBe(7)
  expect(m.barrier()).toBe(0)
  m.targets[0]!.edited = false

  let lose = true
  m.hooks.reserveOutputUndo = async (request, next) => {
    const reply = await next(request)
    if (lose) {
      lose = false
      throw new Error('Reservation reply was lost after acquisition')
    }
    return reply
  }
  const request = m.undoRequest()
  expect(await m.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(m.cell('data', 'A1').getValue()).toBe(7)
  expect(m.barrier()).toBe(1)
  expect(await m.source.reconcileUndo!(request)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  const reservations = m.calls.reserve.slice(-2)
  expect(reservations[0]).toEqual(reservations[1])
  expect(m.cell('data', 'A1').getValue()).toBe(2)
  expect(m.targets[0]!.closed).toBe(true)
  expect(m.barrier()).toBe(0)
})

it('mixed undo replays the same reservation after a lost output acknowledgement and retries finalization', async () => {
  const m = mixedFixture()
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  let loseCommit = true,
    loseRelease = true
  m.hooks.undoOutputs = async (request, next) => {
    const reply = await next(request)
    if (loseCommit) {
      loseCommit = false
      throw new Error('Output commit reply was lost after removal')
    }
    return reply
  }
  m.hooks.releaseOutputUndo = async (request, next) => {
    if (loseRelease) {
      loseRelease = false
      throw new Error('Finalization reply was lost before release')
    }
    return next(request)
  }
  const request = m.undoRequest()
  expect(await m.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(m.targets[0]!.closed).toBe(true)
  expect(m.cell('data', 'A1').getValue()).toBe(2)
  const items = m.history().undo.length
  expect(await m.source.reconcileUndo!(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(m.barrier()).toBe(1)
  expect(await m.source.reconcileUndo!(request)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(m.calls.undo).toHaveLength(2)
  expect(m.calls.undo[0]).toEqual(m.calls.undo[1])
  expect(m.calls.release).toHaveLength(2)
  expect(m.calls.reserve).toHaveLength(1)
  expect(m.history().undo).toHaveLength(items)
  expect(m.cell('data', 'A1').getValue()).toBe(2)
  expect(m.barrier()).toBe(0)
})

it('mixed undo holds the source save barrier until finalization and never saves', async () => {
  const m = mixedFixture()
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  const observed: unknown[] = []
  m.hooks.undoOutputs = async (request, next) => {
    observed.push({ stage: 'commit', barrier: m.barrier(), save: m.sourceSaveAllowed() })
    return next(request)
  }
  m.hooks.releaseOutputUndo = async (request, next) => {
    observed.push({ stage: 'finalize', barrier: m.barrier(), save: m.sourceSaveAllowed() })
    return next(request)
  }
  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(observed).toEqual([
    { stage: 'commit', barrier: 1, save: false },
    { stage: 'finalize', barrier: 1, save: true },
  ])
  expect(m.barrier()).toBe(0)
  expect(m.sourceSaveAllowed()).toBe(true)
  // Undo only edits memory: the journal remains dirty for the user's own save.
  expect(m.f.state.editJournal.cells.get('data')?.get('0:0')).toBeDefined()
})

it('mixed undo restores a sheet-name cycle through compensation without corrupting formula identity', async () => {
  const injected = armedThrow(cellAt('data', 0, 0))
  const m = mixedFixture({ beforeJournal: injected.install })
  await m.begin()
  for (const [sheetId, name] of [
    ['data', 'Staging'],
    ['total', 'Data'],
    ['data', 'Total'],
  ])
    await m.edit([{ op: 'rename_sheet', sheetId, name }])
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('total')
  await m.finish()
  const data = m.f.workbook.getSheetBySheetId('data')!
  const total = m.f.workbook.getSheetBySheetId('total')!
  expect(total.getRange('A1').getFormula()).toBe('=Total!A1*2')
  total.getRange('B1').setFormula('=Total!A1+Data!A1')
  const history = m.history()

  injected.state.armed = 1
  expect(await m.undo()).toMatchObject({ ok: false, code: 'aborted' })
  expect(injected.state.fired).toBe(1)
  expect(data.getSheetName()).toBe('Total')
  expect(total.getSheetName()).toBe('Data')
  expect(total.getRange('A1').getFormula()).toBe('=Total!A1*2')
  expect(total.getRange('B1').getFormula()).toBe('=Total!A1+Data!A1')
  expect(m.journal('total', '0:1')?.formula).toBe('=Total!A1+Data!A1')
  expect(data.getRange('A1').getValue()).toBe(7)
  expect(m.history()).toEqual(history)
  expect(m.targets[0]!.closed).toBe(false)

  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(data.getSheetName()).toBe('Data')
  expect(total.getSheetName()).toBe('Total')
  expect(total.getRange('A1').getFormula()).toBe('=Data!A1*2')
  expect(total.getRange('B1').getFormula()).toBe('=Data!A1+Total!A1')
  expect(data.getRange('A1').getValue()).toBe(2)
  expect(m.targets[0]!.closed).toBe(true)
})

it('mixed undo rejects a later overlapping manual edit and preserves later unrelated history', async () => {
  const m = mixedFixture()
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  m.cell('data', 'A1').setValue('Manual overlap')
  m.cell('data', 'F6').setValue('Manual unrelated')
  const history = m.history()
  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'conflict' } })
  expect(m.calls.reserve).toHaveLength(0)
  expect(m.cell('data', 'A1').getValue()).toBe('Manual overlap')
  expect(m.cell('data', 'F6').getValue()).toBe('Manual unrelated')
  expect(m.history()).toEqual(history)
  expect(m.targets[0]!.closed).toBe(false)
  expect(m.barrier()).toBe(0)
})

it.each([99, 100, 104])(
  'mixed undo keeps native undo redo movement and complete journal callbacks at %s format targets',
  async (count) => {
    const m = mixedFixture()
    const rows = Math.ceil(count / 4)
    const last = count - (rows - 1) * 4
    await m.begin()
    await m.edit([
      { op: 'format_range', sheetId: 'data', range: `A3:D${rows + 1}`, format: { bold: true } },
      {
        op: 'format_range',
        sheetId: 'data',
        range: `A${rows + 2}:${'ABCD'[last - 1]}${rows + 2}`,
        format: { bold: true },
      },
      { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
    ])
    await m.output('data')
    await m.finish()
    const bold = () =>
      [...m.f.state.editJournal.cells.get('data')!.values()].filter((entry) => entry.style?.bold)
        .length
    expect(bold()).toBe(count)
    expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(bold()).toBe(0)
    expect(m.cell('data', 'A3').getCellStyleData()?.bl).not.toBe(1)
    m.focus()
    const commands = m.f.runtime.univer.__getInjector().get(ICommandService)
    expect(await commands.executeCommand('univer.command.undo')).toBe(true)
    expect(bold()).toBe(count)
    expect(m.cell('data', 'A1').getValue()).toBe(7)
    expect(m.cell('data', `${'ABCD'[last - 1]}${rows + 2}`).getCellStyleData()?.bl).toBe(1)
    expect(await commands.executeCommand('univer.command.redo')).toBe(true)
    expect(bold()).toBe(0)
    expect(m.cell('data', 'A1').getValue()).toBe(2)
  },
)

it('output-only undo removes an unchanged output and leaves an edited one with the workbook untouched', async () => {
  const m = mixedFixture()
  await m.begin()
  await m.output('data')
  await m.finish()
  m.targets[0]!.edited = true
  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'conflict' } })
  expect(m.targets[0]!.closed).toBe(false)
  m.targets[0]!.edited = false
  const request = m.undoRequest()
  expect(await m.undo(request)).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(m.targets[0]!.closed).toBe(true)
  expect(m.calls.reserve).toHaveLength(0)
  expect(m.calls.release).toHaveLength(0)
  expect(await m.source.reconcileUndo!(request)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
})

it('a stale clean-failure request cannot disturb a newer transaction for the same receipts', async () => {
  const injected = armedThrow(cellAt('data', 0, 0))
  const m = mixedFixture({ beforeJournal: injected.install })
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  injected.state.armed = 1
  const stale = m.undoRequest()
  expect(await m.undo(stale)).toMatchObject({ ok: false, code: 'aborted' })
  let lose = true
  m.hooks.undoOutputs = async (request, next) => {
    const result = await next(request)
    if (lose) {
      lose = false
      throw new Error('Output commit reply was lost')
    }
    return result
  }
  const fresh = m.undoRequest()
  expect(await m.undo(fresh)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(await m.source.reconcileUndo!(stale)).toMatchObject({ ok: false, code: 'aborted' })
  expect(await m.source.reconcileUndo!(fresh)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(m.cell('data', 'A1').getValue()).toBe(2)
  expect(m.barrier()).toBe(0)
})

it.each(['formula-rewrite', 'second-rename'] as const)(
  'mixed undo never reports a clean failure while a rename-rewritten formula is wrong (%s)',
  async (where) => {
    let armed = false
    const m = mixedFixture({
      beforeJournal: (commands) =>
        commands.onCommandExecuted((event) => {
          if (!armed) return
          const params = event.params as { subUnitId?: string; name?: string }
          const hit =
            where === 'formula-rewrite'
              ? event.id === 'sheet.mutation.set-range-values' &&
                cellAt('total', 0, 0)(params as { subUnitId: string })
              : event.id === 'sheet.mutation.set-worksheet-name' &&
                params.subUnitId === 'total' &&
                params.name === 'Total'
          if (!hit) return
          armed = false
          throw new Error('Injected observer failure inside the rename cycle')
        }),
    })
    await m.begin()
    for (const [sheetId, name] of [
      ['data', 'Staging'],
      ['total', 'Data'],
      ['data', 'Total'],
    ])
      await m.edit([{ op: 'rename_sheet', sheetId, name }])
    await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
    await m.output('total')
    await m.finish()
    const data = m.f.workbook.getSheetBySheetId('data')!
    const total = m.f.workbook.getSheetBySheetId('total')!
    total.getRange('B1').setFormula('=Total!A1+Data!A1')
    const history = m.history()
    armed = true
    const request = m.undoRequest()
    const first = await m.undo(request)
    expect(armed).toBe(false)
    const state = () => ({
      names: [data.getSheetName(), total.getSheetName()],
      imported: total.getRange('A1').getFormula(),
      manual: total.getRange('B1').getFormula(),
      journal: m.journal('total', '0:1')?.formula,
      value: data.getRange('A1').getValue(),
      output: m.targets[0]!.closed,
    })
    const unchanged = {
      names: ['Total', 'Data'],
      imported: '=Total!A1*2',
      manual: '=Total!A1+Data!A1',
      journal: '=Total!A1+Data!A1',
      value: 7,
      output: false,
    }
    if (first.ok || first.code !== 'aborted') {
      // Not proven clean on the first pass: every lock stays until reconciliation.
      expect(first).toMatchObject({ ok: false, code: 'indeterminate' })
      expect(m.barrier()).toBe(1)
      expect(await m.source.reconcileUndo!(request)).toMatchObject({ ok: false, code: 'aborted' })
    }
    expect(state()).toEqual(unchanged)
    expect(m.history().undo).toEqual(history.undo)
    expect(m.barrier()).toBe(0)
    expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(state()).toEqual({
      names: ['Data', 'Total'],
      imported: '=Data!A1*2',
      manual: '=Data!A1+Total!A1',
      journal: '=Data!A1+Total!A1',
      value: 2,
      output: true,
    })
  },
)

/** A second real workbook editor standing in for the opened (mounted) CSV output. */
function openedOutput() {
  const editor = workbookFixture()
  mixedFixtures.push(editor)
  const shell = { reported: false }
  const write = (text: string) =>
    editor.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .syncExecuteCommand(SetRangeValuesCommand.id, {
        unitId: 'wb',
        subUnitId: 'data',
        range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
        value: { 0: { 0: { v: text } } },
      })
  return {
    editor,
    shell,
    write,
    a1: () => editor.workbook.getSheetBySheetId('data')!.getRange('A1').getValue(),
    saveAllowed: () => {
      const release = beginSheetsSourceActivity(editor.state.editJournal)
      release?.()
      return !!release
    },
    open: () => ({
      reported: () => shell.reported,
      reserve: () => editor.surface.reserveOutput!(),
    }),
  }
}

it('mixed undo locks an opened output editor, restores the source and closes the output', async () => {
  const output = openedOutput()
  const m = mixedFixture({ openOutput: output.open })
  await m.begin()
  await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
  await m.output('data')
  await m.finish()
  const during = { write: true, save: true }
  m.hooks.undoOutputs = async (request, next) => {
    // The source inverse is committed; the output editor is still locked.
    during.write = output.write('Late edit')
    during.save = output.saveAllowed()
    return next(request)
  }
  expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(during).toEqual({ write: false, save: false })
  expect(output.a1()).toBe(2)
  expect(m.targets[0]!.closed).toBe(true)
  expect(m.cell('data', 'A1').getValue()).toBe(2)
  expect(m.calls.reserve).toHaveLength(1)
  expect(m.barrier()).toBe(0)
  // The lock was released with the transaction, not leaked.
  expect(output.saveAllowed()).toBe(true)
})

it.each(['reported', 'unreported'] as const)(
  'mixed undo refuses an opened output the user edited (%s) and changes nothing',
  async (report) => {
    const output = openedOutput()
    const m = mixedFixture({ openOutput: output.open })
    await m.begin()
    await m.edit([{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }])
    await m.output('data')
    await m.finish()
    expect(output.write('User edit')).toBe(true)
    // Unreported: the editor's dirty report has not reached the shell yet, so only
    // the editor's own reservation can see the edit.
    output.shell.reported = report === 'reported'
    const history = m.history().undo.length
    expect(await m.undo()).toMatchObject({ ok: true, value: { status: 'conflict' } })
    expect(m.cell('data', 'A1').getValue()).toBe(7)
    expect(m.history().undo).toHaveLength(history)
    expect(m.targets[0]!.closed).toBe(false)
    expect(output.a1()).toBe('User edit')
    expect(m.calls.undo).toHaveLength(0)
    expect(m.barrier()).toBe(0)
    expect(m.sourceSaveAllowed()).toBe(true)
    expect(output.saveAllowed()).toBe(true)
  },
)
