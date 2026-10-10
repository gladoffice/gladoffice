// SPDX-License-Identifier: Apache-2.0
// Real Univer workbook joined with the real strong shell output host.
import { ICommandService, IUndoRedoService, IUniverInstanceService } from '@univerjs/core'
import { expect, vi } from 'vitest'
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
/** The shell's view of a mounted output editor: its reported dirty state and lock. */
export interface OpenedOutput {
  /** False once the editor reported a change to the shell. */
  reported(): boolean
  reserve(): Reply<EditorOutputReservation>
}
/** Fixtures created since the last cleanup; tests dispose them in afterEach. */
export const mixedFixtures: { dispose(): void }[] = []

export function mixedFixture(
  options: {
    full?: boolean
    strong?: boolean
    beforeJournal?: (commands: ICommandService) => void
    access?: () => AgentAccess
    /** The output was opened (mounted) in a real editor that owns its lock. */
    openOutput?: (file: OfficeFile) => OpenedOutput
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
    access: options.access ?? (() => ({ generation: 1, available: true })),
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
      const opened = options.openOutput?.(file)
      const unchanged = () => !target.closed && !target.edited && !opened?.reported()
      return {
        stamp: { sessionId: `output-${targets.length}`, sourceGeneration: 0, revision: 'adopted' },
        unchanged,
        // Like the shell: an unmounted output needs only the shell barrier; a
        // mounted one must also hold its editor's real mutation reservation.
        reserve: async () => {
          if (!opened) return { ok: true, value: { release() {} } }
          const locked = opened.reserve()
          if (!locked.ok) return locked
          if (!unchanged()) {
            locked.value.release()
            return { ok: false, code: 'conflict', message: 'Output changed during reservation' }
          }
          return locked
        },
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
  mixedFixtures.push(fixture)
  return fixture
}

/** Sheet added in-session: lazy mode can export it without streaming. */
export function addSheet(m: ReturnType<typeof mixedFixture>, id: string, name: string) {
  const sheet = m.f.workbook.insertSheet(name, { sheet: { id, rowCount: 40, columnCount: 10 } })
  m.f.state.loadedRanges.set(id, { startRow: 0, endRow: 39, startColumn: 0, endColumn: 9 })
  m.f.state.sheetProtections.set(id, { protected: false, hasPassword: false })
  return sheet
}
export const text = (file: OfficeFile) => new TextDecoder().decode(file.bytes)

/** Throws once from a native observer registered before the journal recorder. */
export function armedThrow(match: (params: { subUnitId: string; cellValue?: unknown }) => boolean) {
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
export const cellAt =
  (sheetId: string, row: number, column: number) =>
  (params: { subUnitId: string; cellValue?: unknown }) =>
    params.subUnitId === sheetId &&
    !!(params.cellValue as Record<number, Record<number, unknown>> | undefined)?.[row]?.[column]
