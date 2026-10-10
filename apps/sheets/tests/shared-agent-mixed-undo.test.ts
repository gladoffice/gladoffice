// SPDX-License-Identifier: Apache-2.0
// Mixed source/output whole-run undo: real Univer commands and the real strong output host.
import { ICommandService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { afterEach, expect, it, vi } from 'vitest'
import type {
  AgentAccess,
  AgentHostPort,
  AgentOutputUndoCommit,
  AgentOutputUndoRequest,
  AgentSurface,
  EditorOutputReservation,
  OfficeFile,
  Reply,
  UndoRequest,
} from '@gladoffice/platform'

// The real shell host. Imported by a runtime path so this package's stricter
// compiler options do not re-check the web app's sources.
const HOST_MODULE = new URL('../../web/src/agent-output-host.ts', import.meta.url).pathname
const { createAgentOutputHost } = (await import(/* @vite-ignore */ HOST_MODULE)) as {
  createAgentOutputHost(options: {
    sessionId: string
    surface: AgentSurface
    access(): AgentAccess
    sourceEpoch(): number
    alive(): boolean
    launch(request: unknown): void
    reserveSource(): Reply<EditorOutputReservation>
    commitOutputs(targets: { discard(): void }[]): boolean
    adopt(file: OfficeFile): {
      stamp: { sessionId: string; sourceGeneration: number; revision: string }
      unchanged(): boolean
      reserve(signal: AbortSignal): Promise<Reply<EditorOutputReservation>>
      discard(): void
    }
  }): { host: Required<AgentHostPort>; surface: AgentSurface; dispose(): void }
}
import { beginSheetsSourceActivity } from '../src/renderer/ai/shared-agent-source-activity'
import { value, workbookFixture } from './shared-agent-fixture'

type Next<K extends 'reserveOutputUndo' | 'releaseOutputUndo' | 'undoOutputs'> = NonNullable<
  AgentHostPort[K]
>
interface Hooks {
  reserveOutputUndo?: (
    request: AgentOutputUndoRequest,
    next: Next<'reserveOutputUndo'>,
  ) => ReturnType<Next<'reserveOutputUndo'>>
  releaseOutputUndo?: (
    request: AgentOutputUndoCommit,
    next: Next<'releaseOutputUndo'>,
  ) => ReturnType<Next<'releaseOutputUndo'>>
  undoOutputs?: (
    request: AgentOutputUndoCommit,
    next: Next<'undoOutputs'>,
  ) => ReturnType<Next<'undoOutputs'>>
}
const fixtures: { dispose(): void }[] = []
afterEach(() => fixtures.splice(0).forEach((fixture) => fixture.dispose()))

function mixedFixture(
  options: {
    full?: boolean
    strong?: boolean
    beforeJournal?: (commands: ICommandService) => void
  } = {},
) {
  const hooks: Hooks = {}
  const calls = {
    reserve: [] as AgentOutputUndoRequest[],
    release: [] as AgentOutputUndoCommit[],
    undo: [] as AgentOutputUndoCommit[],
  }
  // The port is created before the binding that wraps the editor surface.
  // eslint-disable-next-line prefer-const
  let binding: ReturnType<typeof createAgentOutputHost>
  const port: AgentHostPort = {
    requestAgent: (request) => binding.host.requestAgent(request),
    publishOutput: (request) => binding.host.publishOutput(request),
    prepareOutputUndo: (request) => binding.host.prepareOutputUndo(request),
    undoOutputs: (request) => {
      calls.undo.push(structuredClone(request))
      const next: Next<'undoOutputs'> = (inner) => binding.host.undoOutputs(inner)
      return hooks.undoOutputs ? hooks.undoOutputs(request, next) : next(request)
    },
    ...(options.strong === false
      ? {}
      : {
          reserveOutputUndo: (request: AgentOutputUndoRequest) => {
            calls.reserve.push(structuredClone(request))
            const next: Next<'reserveOutputUndo'> = (inner) =>
              binding.host.reserveOutputUndo!(inner)
            return hooks.reserveOutputUndo ? hooks.reserveOutputUndo(request, next) : next(request)
          },
          releaseOutputUndo: (request: AgentOutputUndoCommit) => {
            calls.release.push(structuredClone(request))
            const next: Next<'releaseOutputUndo'> = (inner) =>
              binding.host.releaseOutputUndo!(inner)
            return hooks.releaseOutputUndo ? hooks.releaseOutputUndo(request, next) : next(request)
          },
        }),
  }
  const f = workbookFixture(options.full ?? true, false, options.beforeJournal, undefined, port)
  let barrier = 0
  const targets: { file: OfficeFile; closed: boolean; edited: boolean }[] = []
  binding = createAgentOutputHost({
    sessionId: 'tab',
    surface: f.surface,
    access: () => ({ generation: 1, available: true }),
    sourceEpoch: () => 0,
    alive: () => true,
    launch: vi.fn(),
    reserveSource: () => {
      barrier++
      let held = true
      return {
        ok: true,
        value: {
          release() {
            if (!held) return
            held = false
            barrier--
          },
        },
      }
    },
    commitOutputs: (outputs) => {
      outputs.forEach((output) => output.discard())
      return true
    },
    adopt: (file) => {
      const target = { file, closed: false, edited: false }
      targets.push(target)
      return {
        stamp: { sessionId: `output-${targets.length}`, sourceGeneration: 0, revision: 'adopted' },
        unchanged: () => !target.closed && !target.edited,
        reserve: async () => ({ ok: true, value: { release() {} } }),
        discard: () => {
          target.closed = true
        },
      }
    },
  })
  const source = binding.surface
  let n = 0
  const req = () => ({ sessionId: 'tab', requestId: `mixed-${++n}` })
  const call = (name: string, input: Record<string, unknown>, runId = 'run') =>
    source.execute({
      ...req(),
      runId,
      operationId: `op-${++n}`,
      expected: f.host.current()!,
      call: { id: `call-${n}`, name, input },
    })
  const history = () => {
    const service = f.runtime.univer.__getInjector().get(IUndoRedoService) as unknown as {
      _undoStacks: Map<string, unknown[]>
      _redoStacks: Map<string, unknown[]>
    }
    return {
      undo: [...(service._undoStacks.get('wb') ?? [])],
      redo: [...(service._redoStacks.get('wb') ?? [])],
    }
  }
  const fixture = {
    f,
    hooks,
    calls,
    targets,
    source,
    binding,
    barrier: () => barrier,
    req,
    call,
    history,
    cell: (sheetId: string, a1: string) => f.workbook.getSheetBySheetId(sheetId)!.getRange(a1),
    journal: (sheetId: string, key: string) => f.state.editJournal.cells.get(sheetId)?.get(key),
    sourceSaveAllowed: () => {
      const release = beginSheetsSourceActivity(f.state.editJournal)
      release?.()
      return !!release
    },
    async begin(runId = 'run') {
      value(await source.setAccess({ generation: 1, available: true }))
      const context = value(await source.inspect(req()))
      value(
        await source.beginRun({
          ...req(),
          runId,
          contextId: context.contextId,
          expected: context.stamp,
          policyRevision: context.manifest.policyRevision,
          accessGeneration: 1,
          attachmentIds: [],
        }),
      )
      return context
    },
    async edit(operations: unknown[], runId = 'run') {
      const result = value(await call('propose_operations', { summary: 'Edit', operations }, runId))
      expect(result.receipts, result.execution.output).not.toEqual([])
      return result
    },
    async output(sheetId = 'data', runId = 'run') {
      return value(await call('create_document', { type: 'csv', sheetId, title: 'Export' }, runId))
    },
    finish: (runId = 'run') => source.endRun({ ...req(), runId, outcome: 'finished' }).then(value),
    undoRequest: (runId = 'run'): UndoRequest => ({
      ...req(),
      target: { runId },
      expected: f.host.current()!,
    }),
    undo(request?: UndoRequest) {
      return source.undo(request ?? fixture.undoRequest())
    },
    focus: () => f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb'),
    dispose() {
      binding.dispose()
      f.dispose()
    },
  }
  fixtures.push(fixture)
  return fixture
}

/** Sheet added in-session: lazy mode can export it without streaming. */
function addSheet(m: ReturnType<typeof mixedFixture>, id: string, name: string) {
  const sheet = m.f.workbook.insertSheet(name, { sheet: { id, rowCount: 40, columnCount: 10 } })
  m.f.state.loadedRanges.set(id, { startRow: 0, endRow: 39, startColumn: 0, endColumn: 9 })
  m.f.state.sheetProtections.set(id, { protected: false, hasPassword: false })
  return sheet
}
const text = (file: OfficeFile) => new TextDecoder().decode(file.bytes)

/** Throws once from a native observer registered before the journal recorder. */
function armedThrow(match: (params: { subUnitId: string; cellValue?: unknown }) => boolean) {
  const state = { armed: 0, fired: 0 }
  const install = (commands: ICommandService) => {
    commands.onCommandExecuted((event) => {
      if (!state.armed || event.id !== 'sheet.mutation.set-range-values') return
      if (!match(event.params as { subUnitId: string; cellValue?: unknown })) return
      state.armed--
      state.fired++
      throw new Error('Injected observer failure after the primary mutation')
    })
  }
  return { state, install }
}
const cellAt =
  (sheetId: string, row: number, column: number) =>
  (params: { subUnitId: string; cellValue?: unknown }) =>
    params.subUnitId === sheetId &&
    !!(params.cellValue as Record<number, Record<number, unknown>> | undefined)?.[row]?.[column]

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
