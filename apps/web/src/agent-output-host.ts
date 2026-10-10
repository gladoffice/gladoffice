// SPDX-License-Identifier: Apache-2.0
import { copyOfficeFile } from '@gladoffice/platform'
import type { AgentOutputReservationAttempt } from './agent-output-reservation'
import { validLaunchInstruction } from './agent-host-rpc'
import type {
  AgentAccess,
  AgentHostPort,
  AgentLaunchRequest,
  AgentOutputReceipt,
  AgentOutputRequest,
  AgentOutputUndoReservation,
  AgentOutputUndoResult,
  AgentSurface,
  CallRequest,
  DocumentStamp,
  EditorOutputReservation,
  OfficeFile,
  Reply,
} from '@gladoffice/platform'

export interface AgentOutputTarget {
  stamp: DocumentStamp
  /** Includes unsaved state, mount identity, user changes and pending saves. */
  unchanged(): boolean
  /** Another strong transaction owns shell commands for this target. */
  reserved?(): boolean
  /** Synchronous removal after every target in the transaction was checked. */
  discard(): void
  /** Remote targets require an editor-side check and acknowledged discard. */
  discardRemote?: () => Promise<Reply<boolean>>
  /** Holds a genuine editor mutation lock until release or output disposal. */
  reserveRemote?: (signal: AbortSignal) => Promise<AgentOutputReservationAttempt>
  /** Strong shell + editor reservation, including prevention of initial mounting. */
  reserve?: (signal: AbortSignal) => Promise<AgentOutputReservationAttempt>
}
export interface AgentOutputHostOptions {
  sessionId: string
  surface: AgentSurface
  access(): AgentAccess
  /** Shell-observed mutation generation, independent of the editor's revision. */
  sourceEpoch(): number
  alive(): boolean
  reserveSource?(): Reply<EditorOutputReservation>
  launch(request: AgentLaunchRequest): void
  /** A refused launch for this session: release its captured selection in the editor. */
  release?(selectionId: string): void
  /** Atomic in-memory adoption; never save, activate or await an editor mount. */
  adopt(file: OfficeFile): AgentOutputTarget
  /** Atomic shell resource commit: false changes nothing; true removes every target. */
  commitOutputs?(targets: AgentOutputTarget[], onCommitted?: () => void): boolean
  /** The session's bytes for a file the user attached to this run (Sheets merge). */
  readAttachment?(
    runId: string,
    attachmentId: string,
    accept: string[],
  ): Promise<Reply<{ name: string; bytes: Uint8Array }>>
}
const failure = <T>(
  code:
    | 'forbidden'
    | 'disposed'
    | 'invalid'
    | 'stale'
    | 'aborted'
    | 'conflict'
    | 'expired'
    | 'indeterminate'
    | 'unsupported',
  message: string,
): Reply<T> => ({ ok: false, code, message })
const same = (a: DocumentStamp, b: DocumentStamp) =>
  a.sessionId === b.sessionId &&
  a.sourceGeneration === b.sourceGeneration &&
  a.revision === b.revision
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256
const MAX_OUTPUTS = 128
function sameOutput(a: AgentOutputRequest, b: AgentOutputRequest) {
  return (
    a.sessionId === b.sessionId &&
    a.runId === b.runId &&
    a.operationId === b.operationId &&
    a.accessGeneration === b.accessGeneration &&
    same(a.expected, b.expected) &&
    a.file.name === b.file.name &&
    a.file.mimeType === b.file.mimeType &&
    a.file.id === b.file.id &&
    a.file.lastModified === b.file.lastModified &&
    a.file.bytes.length === b.file.bytes.length &&
    a.file.bytes.every((byte, index) => byte === b.file.bytes[index])
  )
}

/** Coordinates shell-owned resources; editor content and inverses stay with the editor. */
export function createAgentOutputHost(options: AgentOutputHostOptions) {
  const runs = new Map<
    string,
    { generation: number; policyRevision: number; active: boolean; attachmentIds: string[] }
  >()
  const executing = new Map<string, { request: CallRequest; epoch: number }>()
  const outputs = new Map<
    string,
    { receipt: AgentOutputReceipt; target: AgentOutputTarget; undone: boolean }
  >()
  const publications = new Map<
    string,
    { request: AgentOutputRequest; promise: Promise<Reply<AgentOutputReceipt>> }
  >()
  const reservations = new Map<
    string,
    {
      receiptIds: string[]
      locks?: EditorOutputReservation[]
      sourceLock?: EditorOutputReservation
      releaseStarted?: boolean
      committing?: boolean
      releasePending?: Promise<Reply<boolean>>
      released?: boolean
      result?: Reply<AgentOutputUndoResult>
      pending?: Promise<Reply<AgentOutputUndoResult>>
    }
  >()
  const failedPreparations = new Map<string, EditorOutputReservation[]>()
  // Releasing known leases cannot settle another participant whose acquisition
  // failed without an exact cleanup capability. Retain that outcome separately.
  const unresolvedPreparations = new Map<string, Reply<AgentOutputUndoReservation>>()
  const strongPreparations = new Map<
    string,
    { signature: string; promise: Promise<Reply<AgentOutputUndoReservation>> }
  >()
  const preparations = new Map<
    string,
    { signature: string; reply: Reply<AgentOutputUndoReservation> }
  >()
  const pendingReservations = new Set<AbortController>()
  async function releaseLocks(
    locks: EditorOutputReservation[],
  ): Promise<EditorOutputReservation[]> {
    const failed: EditorOutputReservation[] = []
    for (const lock of locks) {
      try {
        if (lock.releaseConfirmed) {
          if (!(await lock.releaseConfirmed())) failed.push(lock)
        } else lock.release()
      } catch {
        failed.push(lock)
      }
    }
    return failed
  }
  let disposed = false,
    authorityVersion = 0
  const ended = new Set<string>()
  const active = () => !disposed && options.alive()
  const key = (runId: string, operationId: string) => JSON.stringify([runId, operationId])
  const invalidate = () => {
    authorityVersion++
    for (const run of runs.values()) run.active = false
  }
  const validRequest = (request: { sessionId: string; requestId: string }) =>
    active() && request.sessionId === options.sessionId && id(request.requestId)
  const source: AgentSurface = {
    inspect: (request) => options.surface.inspect(request),
    setAccess(access) {
      const authoritative = options.access()
      if (!access.available || access.generation !== authoritative.generation) invalidate()
      for (const run of runs.values()) if (run.generation !== access.generation) run.active = false
      return options.surface.setAccess(access)
    },
    async beginRun(request) {
      const generation = options.access().generation,
        version = authorityVersion
      const result = await options.surface.beginRun(request)
      if (
        result.ok &&
        result.value.status === 'active' &&
        version === authorityVersion &&
        !ended.has(request.runId) &&
        active() &&
        options.access().available &&
        generation === options.access().generation
      )
        runs.set(request.runId, {
          generation: request.accessGeneration,
          policyRevision: request.policyRevision,
          active: true,
          attachmentIds: [...request.attachmentIds],
        })
      return result
    },
    execute(request) {
      const operationKey = key(request.runId, request.operationId)
      const prior = executing.get(operationKey)
      if (!prior)
        executing.set(operationKey, {
          request: structuredClone(request),
          epoch: options.sourceEpoch(),
        })
      return options.surface.execute(request).finally(() => {
        if (!prior) executing.delete(operationKey)
      })
    },
    endRun(request) {
      ended.add(request.runId)
      const run = runs.get(request.runId)
      if (run) run.active = false
      return options.surface.endRun(request)
    },
    queryRun: (request) => options.surface.queryRun(request),
    undo: (request) => options.surface.undo(request),
    ...(options.surface.reconcileUndo
      ? { reconcileUndo: options.surface.reconcileUndo.bind(options.surface) }
      : {}),
    ...(options.surface.verifyResponse
      ? { verifyResponse: options.surface.verifyResponse.bind(options.surface) }
      : {}),
  }
  const allowed = (request: AgentOutputRequest) => {
    const access = options.access(),
      run = runs.get(request.runId)
    const operation = executing.get(key(request.runId, request.operationId))
    return (
      validRequest(request) &&
      access.available &&
      access.generation === request.accessGeneration &&
      run?.active &&
      run.generation === access.generation &&
      operation &&
      operation.epoch === options.sourceEpoch() &&
      same(operation.request.expected, request.expected)
    )
  }
  const host: AgentHostPort = {
    requestAgent(request) {
      if (
        active() &&
        options.access().available &&
        request.sessionId === options.sessionId &&
        id(request.requestId) &&
        ['compose', 'send-preset', 'send'].includes(request.intent) &&
        (request.selectionId === undefined || id(request.selectionId)) &&
        (request.presetId === undefined || id(request.presetId)) &&
        (request.instruction === undefined || validLaunchInstruction(request.instruction))
      )
        options.launch(structuredClone(request))
      else if (request?.sessionId === options.sessionId && id(request.selectionId))
        options.release?.(request.selectionId)
    },
    async readAttachment(request) {
      if (
        !request ||
        !validRequest(request) ||
        !id(request.runId) ||
        !id(request.operationId) ||
        !id(request.attachmentId) ||
        !Array.isArray(request.accept) ||
        request.accept.length === 0 ||
        request.accept.length > 16 ||
        !request.accept.every((value) => typeof value === 'string' && /^[a-z0-9]{1,8}$/.test(value))
      )
        return failure('invalid', 'Invalid attachment request')
      const access = options.access(),
        run = runs.get(request.runId)
      // Only the user's own files for this run, while one of its operations executes.
      if (
        !options.readAttachment ||
        !access.available ||
        !run?.active ||
        run.generation !== access.generation ||
        !executing.has(key(request.runId, request.operationId)) ||
        !run.attachmentIds.includes(request.attachmentId)
      )
        return failure('forbidden', 'The attachment is not available to this operation')
      const reply = await options.readAttachment(request.runId, request.attachmentId, [
        ...request.accept,
      ])
      if (!reply.ok) return reply
      return { ok: true, value: { name: reply.value.name, bytes: reply.value.bytes.slice() } }
    },
    publishOutput(request) {
      if (
        !request ||
        !request.file ||
        !ArrayBuffer.isView(request.file.bytes) ||
        Object.prototype.toString.call(request.file.bytes) !== '[object Uint8Array]' ||
        !id(request.operationId) ||
        !id(request.runId) ||
        !id(request.file.id) ||
        !request.file.name ||
        request.file.name.length > 1024 ||
        !Number.isFinite(request.file.lastModified) ||
        request.file.bytes.byteLength > 64 * 1024 * 1024 ||
        !request.expected
      )
        return Promise.resolve(failure('invalid', 'Invalid output request'))
      const operationKey = key(request.runId, request.operationId)
      const prior = publications.get(operationKey)
      if (prior)
        return sameOutput(prior.request, request)
          ? prior.promise.then((reply) => structuredClone(reply))
          : Promise.resolve(failure('invalid', 'Output operation was reused with different data'))
      if (publications.size >= MAX_OUTPUTS)
        return Promise.resolve(failure('expired', 'Output capacity reached'))
      if (!allowed(request))
        return Promise.resolve(failure('aborted', 'The source operation is no longer current'))
      const captured = {
        ...structuredClone(request),
        file: copyOfficeFile({ ...request.file, bytes: new Uint8Array(request.file.bytes) }),
      }
      const promise = (async (): Promise<Reply<AgentOutputReceipt>> => {
        try {
          const ledger = await options.surface.queryRun({
            sessionId: options.sessionId,
            requestId: crypto.randomUUID(),
            runId: captured.runId,
          })
          if (
            !allowed(captured) ||
            !ledger.ok ||
            ledger.value.status !== 'active' ||
            !ledger.value.current ||
            !same(ledger.value.current, captured.expected)
          )
            return failure('aborted', 'The source run ended before output adoption')
          const context = await options.surface.inspect({
            sessionId: options.sessionId,
            requestId: crypto.randomUUID(),
          })
          if (!allowed(captured) || !context.ok || !same(context.value.stamp, captured.expected))
            return failure('stale', 'The source changed before output adoption')
          const operation = executing.get(operationKey)
          if (
            context.value.manifest.policyRevision !== runs.get(captured.runId)?.policyRevision ||
            !context.value.manifest.tools.some(
              (entry) =>
                entry.tool.name === operation?.request.call.name && entry.effect === 'new-document',
            )
          )
            return failure('forbidden', 'The source no longer permits this output operation')
          // There is deliberately no await between the final check and adoption.
          const target = options.adopt(copyOfficeFile(captured.file))
          const receipt: AgentOutputReceipt = {
            id: crypto.randomUUID(),
            runId: captured.runId,
            operationId: captured.operationId,
            summary: 'Created an unsaved document. Save it to keep it after closing this page.',
            undo: 'selective',
            kind: 'new-document',
            source: { ...captured.expected },
            output: { ...target.stamp },
          }
          outputs.set(receipt.id, { receipt, target, undone: false })
          return { ok: true, value: structuredClone(receipt) }
        } catch {
          return failure('indeterminate', 'Output adoption could not be acknowledged')
        }
      })()
      publications.set(operationKey, { request: captured, promise })
      return promise.then((result) => structuredClone(result))
    },
    async prepareOutputUndo(request) {
      if (
        !validRequest(request) ||
        !Array.isArray(request.receiptIds) ||
        !request.receiptIds.length ||
        request.receiptIds.some((entry) => !id(entry)) ||
        new Set(request.receiptIds).size !== request.receiptIds.length
      )
        return failure('invalid', 'Invalid output undo request')
      const signature = JSON.stringify(request.receiptIds)
      const prior = preparations.get(request.requestId)
      if (prior)
        return prior.signature === signature
          ? structuredClone(prior.reply)
          : failure('invalid', 'Undo request ID was reused')
      if (reservations.size >= MAX_OUTPUTS)
        return failure('expired', 'Output undo capacity reached')
      if (request.receiptIds.length > 1 && !options.commitOutputs)
        return failure('unsupported', 'The host has no atomic output removal authority')
      const records = request.receiptIds.map((entry) => outputs.get(entry))
      if (records.some((entry) => !entry))
        return failure('expired', 'Output receipt is unavailable')
      if (
        records.length > 1 &&
        records.some(
          (entry) => !entry!.undone && entry!.target.discardRemote && !entry!.target.reserveRemote,
        )
      )
        return failure('unsupported', 'Atomic multi-frame output undo requires editor reservations')
      if (
        records.some(
          (entry) => !entry!.undone && (!entry!.target.unchanged() || entry!.target.reserved?.()),
        )
      )
        return failure('conflict', 'An output was changed saved or closed')
      const reservationId = crypto.randomUUID()
      reservations.set(reservationId, { receiptIds: [...request.receiptIds] })
      const reply: Reply<AgentOutputUndoReservation> = {
        ok: true,
        value: { reservationId, receiptIds: [...request.receiptIds] },
      }
      preparations.set(request.requestId, { signature, reply })
      return structuredClone(reply)
    },
    reserveOutputUndo(request) {
      if (
        !validRequest(request) ||
        !Array.isArray(request.receiptIds) ||
        !request.receiptIds.length ||
        request.receiptIds.some((entry) => !id(entry)) ||
        new Set(request.receiptIds).size !== request.receiptIds.length
      )
        return Promise.resolve(failure('invalid', 'Invalid strong output reservation'))
      const captured = structuredClone(request)
      const signature = JSON.stringify(captured.receiptIds)
      const prior = strongPreparations.get(captured.requestId)
      if (prior) {
        if (prior.signature !== signature)
          return Promise.resolve(failure('invalid', 'Reservation request ID was reused'))
        return prior.promise.then(async (reply) => {
          const pendingCleanup = failedPreparations.get(captured.requestId)
          if (pendingCleanup) {
            const failed = await releaseLocks(pendingCleanup)
            if (failed.length) {
              failedPreparations.set(captured.requestId, failed)
              return failure('indeterminate', 'Output reservation cleanup must be reconciled')
            }
            failedPreparations.delete(captured.requestId)
            const result: Reply<AgentOutputUndoReservation> =
              unresolvedPreparations.get(captured.requestId) ??
              failure('aborted', 'Output reservation was released before source commitment')
            prior.promise = Promise.resolve(result)
            return structuredClone(result)
          }
          return reply.ok && reservations.get(reply.value.reservationId)?.released
            ? failure('expired', 'Output reservation was released')
            : structuredClone(reply)
        })
      }
      if (strongPreparations.size >= MAX_OUTPUTS)
        return Promise.resolve(failure('expired', 'Output reservation capacity reached'))
      const controller = new AbortController()
      pendingReservations.add(controller)
      const promise = (async (): Promise<Reply<AgentOutputUndoReservation>> => {
        const locks: EditorOutputReservation[] = []
        let retained = false
        let acquisitionCleanup = false
        const prepare = async (): Promise<Reply<AgentOutputUndoReservation>> => {
          try {
            const records = captured.receiptIds.map((receiptId) => outputs.get(receiptId))
            if (records.some((entry) => !entry))
              return failure('expired', 'Output receipt is unavailable')
            if (
              !options.reserveSource ||
              !options.commitOutputs ||
              records.some((entry) => !entry!.undone && !entry!.target.reserve)
            )
              return failure('unsupported', 'Strong output reservations are unavailable')
            if (records.some((entry) => !entry!.undone && !entry!.target.unchanged()))
              return failure('conflict', 'An output was changed saved or closed')
            const sourceLock = options.reserveSource()
            if (!sourceLock.ok) return sourceLock
            locks.push(sourceLock.value)
            for (const entry of records)
              if (!entry!.undone) {
                const locked = await entry!.target.reserve!(controller.signal)
                if (!locked.ok) {
                  if (locked.cleanup) {
                    locks.push(locked.cleanup)
                    acquisitionCleanup = true
                  }
                  return failure(locked.code, locked.message)
                }
                locks.push(locked.value)
              }
            if (controller.signal.aborted || !active())
              return failure('aborted', 'The source closed during output reservation')
            if (records.some((entry) => !entry!.undone && !entry!.target.unchanged()))
              return failure('conflict', 'An output changed during reservation')
            const reservationId = crypto.randomUUID()
            reservations.set(reservationId, {
              receiptIds: [...captured.receiptIds],
              locks,
              sourceLock: locks[0],
            })
            retained = true
            return {
              ok: true,
              value: { reservationId, receiptIds: [...captured.receiptIds], locked: true },
            }
          } catch {
            return failure('indeterminate', 'Output reservation could not be acknowledged')
          }
        }
        const result = await prepare()
        if (!result.ok && result.code === 'indeterminate' && !acquisitionCleanup)
          unresolvedPreparations.set(captured.requestId, result)
        pendingReservations.delete(controller)
        if (!retained) {
          const failed = await releaseLocks(locks)
          controller.abort()
          if (failed.length) {
            failedPreparations.set(captured.requestId, failed)
            return failure('indeterminate', 'Output reservation cleanup must be reconciled')
          }
          if (acquisitionCleanup && !result.ok && result.code === 'indeterminate')
            return failure('aborted', 'Output reservation was released before source commitment')
        }
        return result
      })()
      strongPreparations.set(captured.requestId, { signature, promise })
      return promise.then((reply) => structuredClone(reply))
    },
    async releaseOutputUndo(request) {
      if (!validRequest(request) || !id(request.reservationId))
        return failure('invalid', 'Invalid output reservation release')
      const reservation = reservations.get(request.reservationId)
      if (!reservation?.locks) return failure('expired', 'Strong output reservation is unavailable')
      if (reservation.committing)
        return failure('indeterminate', 'Output commitment is still in progress')
      if (reservation.releasePending) return reservation.releasePending
      const committed =
        !!reservation.result?.ok &&
        ['undone', 'already-undone'].includes(reservation.result.value.status)
      if (reservation.released) return { ok: true, value: !committed }
      reservation.releaseStarted = true
      const pending = (async (): Promise<Reply<boolean>> => {
        reservation.locks = await releaseLocks(reservation.locks!)
        if (reservation.locks.length)
          return failure('indeterminate', 'Output reservation release must be reconciled')
        reservation.released = true
        return { ok: true, value: !committed }
      })()
      reservation.releasePending = pending
      void pending.finally(() => {
        reservation.releasePending = undefined
      })
      return pending
    },
    async undoOutputs(request) {
      if (!validRequest(request) || !id(request.reservationId))
        return failure('invalid', 'Invalid output undo commit')
      const reservation = reservations.get(request.reservationId)
      if (!reservation) return failure('expired', 'Output undo reservation expired')
      if (reservation.committing)
        return failure('indeterminate', 'Output commitment is still in progress')
      if (reservation.result) return structuredClone(reservation.result)
      if (reservation.pending) return reservation.pending
      if (reservation.released || reservation.releaseStarted)
        return failure('expired', 'Output reservation was released')
      const records = reservation.receiptIds.map((entry) => outputs.get(entry)!)
      if (reservation.locks) {
        // Strong barriers prohibit save/close/remount and real editor locks prohibit
        // mutations. Any broken invariant is in doubt, never a safe source rollback.
        if (records.some((entry) => !entry.undone && !entry.target.unchanged()))
          return failure('indeterminate', 'A held output reservation lost its target')
        reservation.committing = true
        try {
          const acknowledge = () => {
            for (const entry of records) entry.undone = true
            reservation.result = {
              ok: true,
              value: { status: 'undone', undoneReceiptIds: [...reservation.receiptIds] },
            }
          }
          try {
            const committed = options.commitOutputs!(
              records.filter((entry) => !entry.undone).map((entry) => entry.target),
              acknowledge,
            )
            if (!committed && !reservation.result)
              return failure('indeterminate', 'A held output reservation could not commit')
            // Older direct hosts may lack the pre-teardown callback, but the
            // committing guard still prevents reentrant abort/finalization.
            if (!reservation.result) acknowledge()
          } catch {
            if (!reservation.result)
              return failure('indeterminate', 'Output transaction commitment must be reconciled')
          }
          // Keep the guard through output cleanup: a release callback is also
          // potentially reentrant. Only the source adapter may finalize later.
          for (const lock of reservation.locks)
            if (lock !== reservation.sourceLock) {
              try {
                lock.release()
              } catch {
                /* The resource itself has been removed. */
              }
            }
          reservation.locks = reservation.sourceLock ? [reservation.sourceLock] : []
          return structuredClone(reservation.result!)
        } finally {
          reservation.committing = false
        }
      }
      if (
        records.some(
          (entry) => !entry.undone && (!entry.target.unchanged() || entry.target.reserved?.()),
        )
      )
        return { ok: true, value: { status: 'conflict', undoneReceiptIds: [] } }
      if (
        records.length > 1 &&
        records.some(
          (entry) => !entry.undone && entry.target.discardRemote && !entry.target.reserveRemote,
        )
      )
        return failure('unsupported', 'Atomic multi-frame output undo requires editor reservations')
      if (
        records.length > 1 &&
        records.some((entry) => !entry.undone && entry.target.discardRemote)
      ) {
        const controller = new AbortController()
        pendingReservations.add(controller)
        const pending = (async (): Promise<Reply<AgentOutputUndoResult>> => {
          const locks: EditorOutputReservation[] = []
          const lockedTargets = new Set<AgentOutputTarget>()
          try {
            for (const entry of records) {
              if (controller.signal.aborted || !active())
                return failure('aborted', 'Output undo was canceled before removal')
              if (!entry.undone && entry.target.discardRemote) {
                const acquired = await entry.target.reserveRemote!(controller.signal)
                if (!acquired.ok) {
                  if (acquired.cleanup) locks.push(acquired.cleanup)
                  return failure(acquired.code, acquired.message)
                }
                locks.push(acquired.value)
                lockedTargets.add(entry.target)
              }
            }
            if (controller.signal.aborted || !active())
              return failure('aborted', 'Output undo was canceled before removal')
            if (
              records.some(
                (entry) =>
                  !entry.undone &&
                  (!entry.target.unchanged() ||
                    entry.target.reserved?.() ||
                    (entry.target.discardRemote && !lockedTargets.has(entry.target))),
              )
            )
              return { ok: true, value: { status: 'conflict', undoneReceiptIds: [] } }
            // Real remote locks remain held. No await or remote mutation follows
            // this final check: the shell removes all resources in one turn.
            if (
              !options.commitOutputs!(
                records.filter((entry) => !entry.undone).map((entry) => entry.target),
              )
            )
              return { ok: true, value: { status: 'conflict', undoneReceiptIds: [] } }
            for (const entry of records) entry.undone = true
            reservation.result = {
              ok: true,
              value: { status: 'undone', undoneReceiptIds: [...reservation.receiptIds] },
            }
            return structuredClone(reservation.result)
          } catch {
            return failure('indeterminate', 'Output transaction could not be acknowledged')
          } finally {
            for (const lock of locks) {
              try {
                lock.release()
              } catch {
                /* Keep releasing the remaining participants. */
              }
            }
            controller.abort()
            pendingReservations.delete(controller)
          }
        })()
        reservation.pending = pending
        void pending.finally(() => {
          reservation.pending = undefined
        })
        return pending
      }
      const remote = records.find((entry) => !entry.undone && entry.target.discardRemote)
      if (remote) {
        const pending = (async (): Promise<Reply<AgentOutputUndoResult>> => {
          try {
            const result = await remote.target.discardRemote!()
            if (!result.ok) return result
            if (!result.value)
              return { ok: true, value: { status: 'conflict', undoneReceiptIds: [] } }
            remote.undone = true
            reservation.result = {
              ok: true,
              value: { status: 'undone', undoneReceiptIds: [...reservation.receiptIds] },
            }
            return structuredClone(reservation.result)
          } catch {
            return failure(
              'indeterminate',
              'Output discard acknowledgement could not be established',
            )
          }
        })()
        reservation.pending = pending
        void pending.finally(() => {
          reservation.pending = undefined
        })
        return pending
      }
      const already = records.every((entry) => entry.undone)
      // Multi-target removal belongs to one shell authority, not a sequence of
      // arbitrary callbacks that could throw after removing only the first tab.
      const remaining = records.filter((entry) => !entry.undone)
      if (remaining.length > 1) {
        if (!options.commitOutputs)
          return failure('unsupported', 'The host has no atomic output removal authority')
        try {
          if (!options.commitOutputs(remaining.map((entry) => entry.target)))
            return { ok: true, value: { status: 'conflict', undoneReceiptIds: [] } }
        } catch {
          return failure('indeterminate', 'Output removal could not be acknowledged')
        }
      } else if (remaining.length) remaining[0].target.discard()
      for (const entry of remaining) entry.undone = true
      reservation.result = {
        ok: true,
        value: {
          status: already ? 'already-undone' : 'undone',
          undoneReceiptIds: [...reservation.receiptIds],
        },
      }
      return structuredClone(reservation.result)
    },
  }
  return {
    host,
    surface: source,
    invalidate,
    dispose() {
      disposed = true
      for (const controller of pendingReservations) controller.abort()
      for (const [requestId, locks] of failedPreparations)
        void releaseLocks(locks).then((failed) => {
          if (failed.length) failedPreparations.set(requestId, failed)
          else failedPreparations.delete(requestId)
        })
      // Acknowledged strong reservations are deliberately retained: the private
      // source decision may already exist and must reconcile before release.
      invalidate()
    },
  }
}
