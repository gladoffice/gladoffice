// SPDX-License-Identifier: Apache-2.0
/**
 * A per-mount agent surface for editors whose edits are synchronous, local and
 * undoable (Code & Text, the artboard editor): the session/run/receipt ledger of
 * docs/spec/agent-rpc.md around a small editor host. It follows the Sheets surface:
 * captured contexts and selections are bound to their document stamp, one run is
 * active at a time, provider access generations only move forward, operation and
 * undo request IDs are idempotent, mutations are serialized, cancellation keeps
 * already committed receipts and disposal revokes everything. The host keeps the
 * document authority: it validates, edits through the editor's own undoable path
 * and undoes from the inverses it recorded. Imported as
 * `@gladoffice/platform/agent-ledger`; the package index does not re-export it.
 */
import type {
  AgentAccess,
  AgentContext,
  AgentDomain,
  AgentErrorCode,
  AgentManifest,
  AgentReceipt,
  AgentSurface,
  AgentToolCall,
  AgentToolCapability,
  CallRequest,
  CallResult,
  DocumentStamp,
  ExecutedToolCall,
  Reply,
  Request,
  RunState,
  ToolExecution,
  UndoResult,
} from './agent'

/** A failure with a contract error code; any other thrown value becomes a generic `invalid`. */
export class AgentLedgerError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
  ) {
    super(message)
  }
}

export interface AgentLedgerPermissions {
  read: boolean
  edit: boolean
}

/** What a mutating tool reports right after its edit is installed. */
export interface AgentLedgerCommit<I> {
  summary: string
  /** Editor-local undo material; never leaves the editor. */
  inverse: I
  undo: 'selective' | 'tail-only'
}

export interface AgentLedgerExecution<S, I> {
  /** The selection captured for this run. */
  selection: S | null
  /** Throws unless the run, provider access, permissions and stamp are still current. */
  guard(): void
  /** Record an installed edit; call it synchronously after the edit, before awaiting. */
  commit(change: AgentLedgerCommit<I>): void
}

export interface AgentLedgerHost<S, I> {
  domain: AgentDomain
  /** Trusted application text for the model, never document content. */
  systemPrompt: string
  /** Changes whenever the advertised tools change. */
  catalogRevision: string
  current(): DocumentStamp | null
  permissions(): AgentLedgerPermissions
  /** The live selection, captured by value. */
  selection(): S | null
  summarize(selection: S): string
  /** Bounded, untrusted document context for the model. */
  document(selection: S | null): string
  tools(permissions: AgentLedgerPermissions): AgentToolCapability[]
  execute(
    call: AgentToolCall,
    context: AgentLedgerExecution<S, I>,
  ): ToolExecution | Promise<ToolExecution>
  /**
   * Undo these receipts' inverses (newest first) as one editor change. Throw an
   * `AgentLedgerError('conflict')` to refuse without changing anything.
   */
  undo(inverses: I[], guard: () => void): void | Promise<void>
  verify?(text: string, executed: ExecutedToolCall[]): string | null
}

export interface AgentLedgerSurface<S> extends AgentSurface {
  /** Freeze the live (or given) selection for a later inspect. */
  captureSelection(selection?: S | null): Reply<{ selectionId: string }>
  dispose(): void
  readonly disposed: boolean
}

interface Run<S> {
  id: string
  status: RunState['status']
  expected: DocumentStamp
  generation: number
  selection: S | null
  policyRevision: number
  pending: Set<Promise<Reply<CallResult>>>
  fingerprint: string
  indeterminate: boolean
}
interface ReceiptEntry<I> {
  receipt: AgentReceipt
  inverse: I
  undone: boolean
}

const success = <T>(value: T): Reply<T> => ({ ok: true, value })
const failure = <T>(code: AgentErrorCode, message: string): Reply<T> => ({
  ok: false,
  code,
  message,
})
export const sameStamp = (a: DocumentStamp | null | undefined, b: DocumentStamp): boolean =>
  !!a &&
  a.sessionId === b.sessionId &&
  a.sourceGeneration === b.sourceGeneration &&
  a.revision === b.revision
const key = (value: unknown): string => JSON.stringify(value)
const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256
/** Bounds of the remembered state; capacity failures never permit a replay. */
const LIMITS = { contexts: 32, selections: 32, runs: 64, operations: 256, undos: 256 }

export function createAgentLedger<S, I>(options: {
  sessionId: string
  host: AgentLedgerHost<S, I>
}): AgentLedgerSurface<S> {
  if (!validId(options.sessionId)) throw new Error('An agent surface requires a session identity')
  const { sessionId, host } = options
  let disposed = false,
    sequence = 0,
    policyRevision = 0,
    policyKey = ''
  let access: AgentAccess = { generation: 0, available: false }
  let queue: Promise<unknown> = Promise.resolve()
  const contexts = new Map<string, { context: AgentContext; selection: S | null }>()
  const selections = new Map<string, { stamp: DocumentStamp; value: S | null }>()
  const runs = new Map<string, Run<S>>()
  const receipts: ReceiptEntry<I>[] = []
  const operations = new Map<string, { fingerprint: string; promise: Promise<Reply<CallResult>> }>()
  const undoResults = new Map<
    string,
    { fingerprint: string; promise: Promise<Reply<UndoResult>> }
  >()
  let uncertainUndo = false
  const id = (kind: string) => `${sessionId}:${kind}:${++sequence}`
  const remember = <K, V>(map: Map<K, V>, k: K, v: V, limit: number) => {
    map.set(k, v)
    if (map.size > limit) map.delete(map.keys().next().value!)
  }
  const checkRequest = (request: Request) => {
    if (disposed) throw new AgentLedgerError('disposed', 'The editor is closed')
    if (request.sessionId !== sessionId || !validId(request.requestId))
      throw new AgentLedgerError('invalid', 'Invalid editor session')
  }
  const current = () => {
    const value = host.current()
    if (!value || value.sessionId !== sessionId)
      throw new AgentLedgerError('stale', 'The document is unavailable')
    return value
  }
  const permissions = () => {
    const value = host.permissions(),
      next = key(value)
    if (next !== policyKey) {
      policyKey = next
      policyRevision++
    }
    return value
  }
  const checkStamp = (stamp: DocumentStamp) => {
    if (!sameStamp(current(), stamp))
      throw new AgentLedgerError('stale', 'The document changed after this request')
  }
  const error = <T>(value: unknown): Reply<T> =>
    value instanceof AgentLedgerError
      ? failure(value.code, value.message)
      : failure('invalid', 'The editor operation could not be completed')
  const safe = async <T>(action: () => T | Promise<T>): Promise<Reply<T>> => {
    try {
      return success(await action())
    } catch (value) {
      return error(value)
    }
  }
  const serialize = <T>(action: () => Promise<Reply<T>>) => {
    const result = queue.then(action)
    queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
  const runState = (run: Run<S>): RunState => {
    const value = host.current()
    return {
      runId: run.id,
      status: run.status,
      current:
        !disposed && value?.sourceGeneration === run.expected.sourceGeneration ? value : null,
      receipts: receipts
        .filter((entry) => entry.receipt.runId === run.id)
        .map((entry) => structuredClone(entry.receipt)),
    }
  }
  const getRun = (runId: string): Run<S> => {
    const run = runs.get(runId)
    if (!run) throw new AgentLedgerError('expired', 'The run is unknown')
    return run
  }
  const checkRun = (run: Run<S>, expected: DocumentStamp, edit: boolean) => {
    if (disposed) throw new AgentLedgerError('disposed', 'The editor is closed')
    if (run.status !== 'active') throw new AgentLedgerError('aborted', 'The run has ended')
    if (!access.available || access.generation !== run.generation)
      throw new AgentLedgerError('forbidden', 'The AI provider changed')
    const allowed = permissions()
    if (!allowed.read || (edit && !allowed.edit) || run.policyRevision !== policyRevision)
      throw new AgentLedgerError('forbidden', 'The document permissions changed')
    checkStamp(expected)
    if (!sameStamp(run.expected, expected))
      throw new AgentLedgerError('stale', 'The run revision is stale')
  }
  const manifest = (): AgentManifest => {
    const allowed = permissions()
    return {
      version: 1,
      domain: host.domain,
      catalogRevision: host.catalogRevision,
      policyRevision,
      systemPrompt: host.systemPrompt,
      tools: !access.available || !allowed.read ? [] : host.tools(allowed),
    }
  }

  async function execute(request: CallRequest): Promise<Reply<CallResult>> {
    return safe(async () => {
      checkRequest(request)
      const run = getRun(request.runId)
      const capability = manifest().tools.find((entry) => entry.tool.name === request.call.name)
      const edit = capability?.effect === 'source-edit'
      let expected = request.expected
      const guard = () => checkRun(run, expected, edit)
      guard()
      if (!capability || capability.effect === 'new-document')
        throw new AgentLedgerError('unsupported', 'This tool is unavailable')
      if (request.call.inputError || request.call.truncated)
        throw new AgentLedgerError('invalid', 'The tool arguments are incomplete')
      const effects: AgentReceipt[] = []
      const commit = (change: AgentLedgerCommit<I>) => {
        if (!edit) throw new AgentLedgerError('forbidden', 'A read tool cannot edit')
        const after = host.current()
        if (!after || after.sourceGeneration !== expected.sourceGeneration) {
          run.indeterminate = true
          throw new AgentLedgerError('indeterminate', 'The source was replaced during an edit')
        }
        const receipt: AgentReceipt = {
          id: id('receipt'),
          runId: run.id,
          operationId: request.operationId,
          summary: String(change.summary).slice(0, 300),
          undo: change.undo,
          kind: 'source-edit',
          before: expected,
          after,
        }
        receipts.push({ receipt, inverse: change.inverse, undone: false })
        effects.push(receipt)
        expected = after
        run.expected = after
      }
      let execution: ToolExecution
      try {
        execution = await host.execute(structuredClone(request.call), {
          selection: run.selection,
          guard,
          commit,
        })
      } catch (value) {
        // An edit installed before the failure keeps its receipt.
        if (!effects.length) throw value
        execution = { output: 'The edit was applied, then the tool stopped.', summary: '' }
      }
      if (edit) execution = { ...execution, mutated: effects.length > 0 }
      // A completed edit keeps its receipt even when the run was canceled meanwhile.
      if (!effects.length) guard()
      const last = effects.at(-1)
      return {
        execution,
        current: last?.kind === 'source-edit' ? last.after : current(),
        receipts: structuredClone(effects),
      }
    })
  }

  const surface: AgentLedgerSurface<S> = {
    get disposed() {
      return disposed
    },
    captureSelection(value = host.selection()) {
      try {
        if (disposed) throw new AgentLedgerError('disposed', 'The editor is closed')
        const selectionId = id('selection')
        remember(
          selections,
          selectionId,
          { stamp: current(), value: structuredClone(value) },
          LIMITS.selections,
        )
        return success({ selectionId })
      } catch (value) {
        return error(value)
      }
    },
    inspect: (request) =>
      safe(() => {
        checkRequest(request)
        const stamp = current()
        let selection = host.selection()
        if (request.selectionId) {
          const captured = selections.get(request.selectionId)
          if (!captured) throw new AgentLedgerError('expired', 'The captured selection expired')
          checkStamp(captured.stamp)
          selection = structuredClone(captured.value)
        }
        const context: AgentContext = {
          contextId: id('context'),
          stamp,
          manifest: manifest(),
          document: permissions().read ? host.document(selection).slice(0, 64_000) : '',
          selection: selection
            ? {
                id: request.selectionId ?? id('selection'),
                summary: host.summarize(selection).slice(0, 2_000),
              }
            : null,
        }
        remember(contexts, context.contextId, { context, selection }, LIMITS.contexts)
        return structuredClone(context)
      }),
    setAccess: async (next) => {
      if (disposed) return failure('disposed', 'The editor is closed')
      if (
        !Number.isSafeInteger(next.generation) ||
        next.generation < 0 ||
        typeof next.available !== 'boolean'
      )
        return failure('invalid', 'Invalid provider access generation')
      if (
        next.generation < access.generation ||
        (next.generation === access.generation && next.available !== access.available)
      )
        return failure('stale', 'The provider update is stale')
      const changed = next.generation !== access.generation || !next.available
      access = { generation: next.generation, available: next.available }
      if (changed)
        for (const run of runs.values()) if (run.status === 'active') run.status = 'canceled'
      await Promise.all([...runs.values()].flatMap((run) => [...run.pending]))
      return success([...runs.values()].map(runState))
    },
    beginRun: (request) =>
      serialize(() =>
        safe(() => {
          checkRequest(request)
          if (!validId(request.runId)) throw new AgentLedgerError('invalid', 'Invalid run ID')
          const existing = runs.get(request.runId),
            fingerprint = key({ ...request, requestId: undefined })
          if (existing) {
            if (existing.fingerprint !== fingerprint)
              throw new AgentLedgerError('invalid', 'The run ID was reused')
            return runState(existing)
          }
          if (uncertainUndo || [...runs.values()].some((run) => run.indeterminate))
            throw new AgentLedgerError(
              'indeterminate',
              'Resolve the prior edit before starting another run',
            )
          if ([...runs.values()].some((run) => run.status === 'active'))
            throw new AgentLedgerError('conflict', 'Another run is active')
          if (runs.size >= LIMITS.runs)
            throw new AgentLedgerError('expired', 'Run capacity reached')
          if (!access.available || request.accessGeneration !== access.generation)
            throw new AgentLedgerError('forbidden', 'The AI provider is unavailable')
          const record = contexts.get(request.contextId)
          if (!record) throw new AgentLedgerError('expired', 'The document context expired')
          checkStamp(request.expected)
          if (!sameStamp(record.context.stamp, request.expected))
            throw new AgentLedgerError('stale', 'The document context changed')
          const allowed = permissions()
          if (
            !allowed.read ||
            request.policyRevision !== policyRevision ||
            record.context.manifest.policyRevision !== policyRevision
          )
            throw new AgentLedgerError('forbidden', 'The document policy changed')
          const run: Run<S> = {
            id: request.runId,
            status: 'active',
            expected: current(),
            generation: access.generation,
            selection: structuredClone(record.selection),
            policyRevision,
            pending: new Set(),
            fingerprint,
            indeterminate: false,
          }
          runs.set(run.id, run)
          return runState(run)
        }),
      ),
    execute(request) {
      if (!validId(request.runId) || !validId(request.operationId))
        return Promise.resolve(failure('invalid', 'Invalid operation ID'))
      const operationKey = key([request.runId, request.operationId]),
        fingerprint = key({ ...request, requestId: undefined })
      const prior = operations.get(operationKey)
      if (prior)
        return prior.fingerprint === fingerprint
          ? prior.promise
          : Promise.resolve(failure('invalid', 'The operation ID was reused'))
      if (operations.size >= LIMITS.operations)
        return Promise.resolve(failure('expired', 'Operation capacity reached'))
      const promise = serialize(() => execute(request))
      operations.set(operationKey, { fingerprint, promise })
      const run = runs.get(request.runId)
      run?.pending.add(promise)
      void promise.finally(() => run?.pending.delete(promise))
      return promise
    },
    endRun: async (request) =>
      safe(async () => {
        checkRequest(request)
        const run = getRun(request.runId)
        if (request.outcome === 'canceled' && run.status === 'active') run.status = 'canceled'
        await Promise.all(run.pending)
        if (run.status === 'active') run.status = request.outcome
        if (run.indeterminate)
          throw new AgentLedgerError('indeterminate', 'An edit has no reliable acknowledgement')
        return runState(run)
      }),
    queryRun: (request) =>
      safe(() => {
        checkRequest(request)
        const run = getRun(request.runId)
        if (run.indeterminate)
          throw new AgentLedgerError('indeterminate', 'An edit has no reliable acknowledgement')
        return runState(run)
      }),
    undo(request) {
      const fingerprint = key(request),
        prior = undoResults.get(request.requestId)
      if (prior)
        return prior.fingerprint === fingerprint
          ? prior.promise
          : Promise.resolve(failure('invalid', 'The undo request ID was reused'))
      if (undoResults.size >= LIMITS.undos)
        return Promise.resolve(failure('expired', 'Undo request capacity reached'))
      const promise = serialize<UndoResult>(() =>
        safe(async () => {
          if (uncertainUndo)
            throw new AgentLedgerError('indeterminate', 'A prior undo requires reconciliation')
          checkRequest(request)
          checkStamp(request.expected)
          if ([...runs.values()].some((run) => run.status === 'active'))
            throw new AgentLedgerError('conflict', 'Finish the active run before undo')
          const chosen = receipts.filter((entry) =>
            'runId' in request.target
              ? entry.receipt.runId === request.target.runId
              : entry.receipt.id === request.target.receiptId,
          )
          if (!chosen.length)
            return { status: 'expired' as const, undoneReceiptIds: [], current: current() }
          const pending = chosen.filter((entry) => !entry.undone)
          if (!pending.length)
            return { status: 'already-undone' as const, undoneReceiptIds: [], current: current() }
          const before = current()
          if (
            pending.some(
              (entry) =>
                entry.receipt.kind !== 'source-edit' ||
                entry.receipt.after.sourceGeneration !== before.sourceGeneration,
            )
          )
            return { status: 'expired' as const, undoneReceiptIds: [], current: before }
          if (!permissions().edit)
            throw new AgentLedgerError('forbidden', 'The document is read-only')
          const guard = () => {
            checkRequest(request)
            checkStamp(before)
            if (!permissions().edit)
              throw new AgentLedgerError('forbidden', 'The document is read-only')
          }
          try {
            await host.undo(pending.map((entry) => entry.inverse).reverse(), guard)
          } catch (value) {
            if (value instanceof AgentLedgerError && value.code === 'conflict')
              return { status: 'conflict' as const, undoneReceiptIds: [], current: current() }
            const after = host.current()
            // An undo that changed the document before failing cannot be reported as unchanged.
            if (!after || !sameStamp(after, before)) uncertainUndo = true
            throw value
          }
          const after = current()
          if (after.sourceGeneration !== before.sourceGeneration) {
            uncertainUndo = true
            throw new AgentLedgerError('indeterminate', 'The source was replaced during undo')
          }
          pending.forEach((entry) => {
            entry.undone = true
          })
          return {
            status: 'undone' as const,
            undoneReceiptIds: pending.map((entry) => entry.receipt.id),
            current: after,
          }
        }),
      )
      undoResults.set(request.requestId, { fingerprint, promise })
      return promise
    },
    verifyResponse: (request) =>
      safe(() => {
        checkRequest(request)
        getRun(request.runId)
        return host.verify?.(request.text, request.executed) ?? null
      }),
    dispose() {
      disposed = true
      for (const run of runs.values()) if (run.status === 'active') run.status = 'canceled'
      contexts.clear()
      selections.clear()
    },
  }
  return surface
}
