// SPDX-License-Identifier: Apache-2.0
import type { AgentWriterResult, AgentWriterSpec, AgentWriterUpdate } from '@gladoffice/platform'
import { record, id, keys, text } from './rpc-shapes'

/** The writer request builder reads at most these lengths. */
export const WRITER_PLAN_MAX = 6000
export const WRITER_CONTEXT_MAX = 8000
export const WRITER_TITLE_MAX = 1000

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

export const count = (value: unknown, min: number) =>
  Number.isSafeInteger(value) && (value as number) >= min
export const ENVELOPE = ['type', 'sessionId', 'requestId']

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

export const UNAVAILABLE: AgentWriterResult = {
  ok: false,
  error: 'Document writing is unavailable.',
}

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
