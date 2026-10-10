// SPDX-License-Identifier: Apache-2.0
import type {
  AgentWriterHandle,
  AgentWriterPort,
  AgentWriterResult,
  AgentWriterSpec,
  AgentWriterUpdate,
} from '@gladoffice/platform'

/** Same cap as the Docs writer's DOC_MAX_CHARS; the shell never sends more. */
export const WRITER_MAX_HTML = 200_000
/** The writer request builder reads at most these lengths. */
export const WRITER_PLAN_MAX = 6000
export const WRITER_CONTEXT_MAX = 8000
export const WRITER_TITLE_MAX = 1000
const ERROR_MAX = 256

type Envelope = { type: 'agent-writer-request'; sessionId: string; requestId: string }
/** Editor to shell. Credential-free: the shell supplies provider, model and language. */
export type AgentWriterRequest =
  | (Envelope & { action: 'write'; runId: string; spec: AgentWriterSpec })
  | (Envelope & { action: 'stop' })
  | (Envelope & { action: 'cancel' })
  | (Envelope & { action: 'decide'; writeId: number; keep: boolean })
type EventEnvelope = { type: 'agent-writer-event'; sessionId: string; requestId: string }
/** Shell to editor: bounded snapshots, decision acknowledgements and the safe result. */
export type AgentWriterEvent =
  | (EventEnvelope & { kind: 'update'; update: AgentWriterUpdate })
  | (EventEnvelope & { kind: 'decided'; writeId: number; accepted: boolean })
  | (EventEnvelope & { kind: 'result'; result: AgentWriterResult })

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256
const keys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key))
const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max
const count = (value: unknown, min: number) =>
  Number.isSafeInteger(value) && (value as number) >= min
const ENVELOPE = ['type', 'sessionId', 'requestId']

export function isWriterRequest(value: unknown): value is AgentWriterRequest {
  if (
    !record(value) ||
    value.type !== 'agent-writer-request' ||
    !id(value.sessionId) ||
    !id(value.requestId)
  )
    return false
  if (value.action === 'stop' || value.action === 'cancel')
    return keys(value, [...ENVELOPE, 'action'])
  if (value.action === 'decide')
    return (
      keys(value, [...ENVELOPE, 'action', 'writeId', 'keep']) &&
      count(value.writeId, 1) &&
      typeof value.keep === 'boolean'
    )
  const spec = value.spec
  return (
    value.action === 'write' &&
    keys(value, [...ENVELOPE, 'action', 'runId', 'spec']) &&
    id(value.runId) &&
    record(spec) &&
    keys(spec, ['plan', 'title', 'context']) &&
    text(spec.plan, WRITER_PLAN_MAX) &&
    !!(spec.plan as string).trim() &&
    (spec.title === undefined || text(spec.title, WRITER_TITLE_MAX)) &&
    (spec.context === undefined || text(spec.context, WRITER_CONTEXT_MAX))
  )
}

function validUpdate(value: unknown): value is AgentWriterUpdate {
  if (!record(value) || !count(value.writeId, 1) || !count(value.blocks, 0)) return false
  if (!text(value.html, WRITER_MAX_HTML)) return false
  if (value.status === 'writing') return keys(value, ['status', 'writeId', 'html', 'blocks'])
  return (
    value.status === 'partial' &&
    keys(value, ['status', 'writeId', 'html', 'blocks', 'reason']) &&
    ['error', 'stopped', 'max_tokens'].includes(value.reason as string)
  )
}
function validResult(value: unknown): value is AgentWriterResult {
  return (
    record(value) &&
    keys(value, ['ok', 'html', 'truncated', 'error']) &&
    typeof value.ok === 'boolean' &&
    (value.html === undefined || text(value.html, WRITER_MAX_HTML)) &&
    (value.truncated === undefined || typeof value.truncated === 'boolean') &&
    (value.error === undefined || text(value.error, ERROR_MAX))
  )
}
export function isWriterEvent(value: unknown): value is AgentWriterEvent {
  if (
    !record(value) ||
    value.type !== 'agent-writer-event' ||
    !id(value.sessionId) ||
    !id(value.requestId)
  )
    return false
  if (value.kind === 'update')
    return keys(value, [...ENVELOPE, 'kind', 'update']) && validUpdate(value.update)
  if (value.kind === 'decided')
    return (
      keys(value, [...ENVELOPE, 'kind', 'writeId', 'accepted']) &&
      count(value.writeId, 1) &&
      typeof value.accepted === 'boolean'
    )
  return (
    value.kind === 'result' &&
    keys(value, [...ENVELOPE, 'kind', 'result']) &&
    validResult(value.result)
  )
}

const CANCELED: AgentWriterResult = { ok: false, error: 'The writer was canceled.' }
const UNAVAILABLE: AgentWriterResult = { ok: false, error: 'Document writing is unavailable.' }

/** The fixed reply for a write that reaches the shell before its writer host exists. */
export function unavailableWriterEvent(
  request: Extract<AgentWriterRequest, { action: 'write' }>,
): AgentWriterEvent {
  return {
    type: 'agent-writer-event',
    sessionId: request.sessionId,
    requestId: request.requestId,
    kind: 'result',
    result: { ...UNAVAILABLE },
  }
}

interface PendingWrite {
  onUpdate(update: AgentWriterUpdate): void
  finish(result: AgentWriterResult): void
  decision?: {
    writeId: number
    resolve(accepted: boolean): void
    timer: ReturnType<typeof setTimeout>
  }
}

/** Editor-frame end of the writer channel. It never waits for the shell to honor cancellation. */
export function createAgentWriterClient(options: {
  sessionId: string
  send(message: AgentWriterRequest): void
  decisionTimeoutMs?: number
}) {
  let disposed = false
  const writes = new Map<string, PendingWrite>()
  const post = (message: AgentWriterRequest) => {
    try {
      options.send(message)
      return true
    } catch {
      return false
    }
  }
  const settleDecision = (entry: PendingWrite, accepted: boolean) => {
    const decision = entry.decision
    if (!decision) return
    entry.decision = undefined
    clearTimeout(decision.timer)
    decision.resolve(accepted)
  }
  const port: AgentWriterPort = {
    write(request, onUpdate, signal) {
      const requestId = globalThis.crypto.randomUUID()
      let finish!: (result: AgentWriterResult) => void
      const result = new Promise<AgentWriterResult>((resolve) => {
        finish = resolve
      })
      const entry: PendingWrite = {
        onUpdate,
        finish(value) {
          if (writes.get(requestId) !== entry) return
          writes.delete(requestId)
          signal.removeEventListener('abort', abort)
          settleDecision(entry, false)
          finish(structuredClone(value))
        },
      }
      const envelope = {
        type: 'agent-writer-request' as const,
        sessionId: options.sessionId,
        requestId,
      }
      const abort = () => {
        if (!writes.has(requestId)) return
        post({ ...envelope, action: 'cancel' })
        entry.finish(CANCELED)
      }
      const handle: AgentWriterHandle = {
        result,
        stop() {
          if (writes.get(requestId) === entry) post({ ...envelope, action: 'stop' })
        },
        decide(writeId, keep) {
          if (writes.get(requestId) !== entry || entry.decision || !count(writeId, 1))
            return Promise.resolve(false)
          return new Promise<boolean>((resolve) => {
            entry.decision = {
              writeId,
              resolve,
              timer: setTimeout(
                () => settleDecision(entry, false),
                options.decisionTimeoutMs ?? 30_000,
              ),
            }
            if (!post({ ...envelope, action: 'decide', writeId, keep }))
              settleDecision(entry, false)
          })
        },
      }
      if (disposed || signal.aborted) {
        finish(disposed ? { ...UNAVAILABLE } : { ...CANCELED })
        return handle
      }
      const spec: AgentWriterSpec = { plan: request.spec.plan.slice(0, WRITER_PLAN_MAX) }
      if (request.spec.title !== undefined)
        spec.title = request.spec.title.slice(0, WRITER_TITLE_MAX)
      if (request.spec.context !== undefined)
        spec.context = request.spec.context.slice(0, WRITER_CONTEXT_MAX)
      const message: AgentWriterRequest = {
        ...envelope,
        action: 'write',
        runId: request.runId,
        spec,
      }
      if (!isWriterRequest(message)) {
        finish({ ...UNAVAILABLE })
        return handle
      }
      writes.set(requestId, entry)
      signal.addEventListener('abort', abort, { once: true })
      if (!post(message)) entry.finish(UNAVAILABLE)
      return handle
    },
  }
  return {
    port,
    receive(value: unknown): boolean {
      if (!record(value) || value.type !== 'agent-writer-event') return false
      if (disposed || value.sessionId !== options.sessionId || !isWriterEvent(value)) return true
      const entry = writes.get(value.requestId)
      if (!entry) return true
      if (value.kind === 'result') entry.finish(value.result)
      else if (value.kind === 'decided') {
        if (entry.decision?.writeId === value.writeId) settleDecision(entry, value.accepted)
      } else {
        try {
          entry.onUpdate(structuredClone(value.update))
        } catch {
          /* A failing view cannot block settlement. */
        }
      }
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const [requestId, entry] of [...writes]) {
        post({
          type: 'agent-writer-request',
          sessionId: options.sessionId,
          requestId,
          action: 'cancel',
        })
        entry.finish(CANCELED)
      }
    },
  }
}
