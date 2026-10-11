// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's `AgentHostPort` across the tab's MessagePort (docs/spec/agent-rpc.md):
 * editor launches (fire and forget) and run attachment reads (request and response).
 */
import type {
  AgentAttachmentFile,
  AgentAttachmentRequest,
  AgentHostPort,
  AgentLaunchRequest,
  Reply,
} from '@gladoffice/platform'

export type AgentHostRequest = {
  type: 'agent-host-request'
  sessionId: string
  requestId: string
  args: AgentAttachmentRequest
}
export type AgentHostResponse = {
  type: 'agent-host-response'
  sessionId: string
  requestId: string
  reply: Reply<AgentAttachmentFile>
}
export type AgentHostLaunch = {
  type: 'agent-host-launch'
  sessionId: string
  request: AgentLaunchRequest
}
const MAX_BYTES = 64 * 1024 * 1024
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256
const keys = (value: Record<string, unknown>, allowed: string[]) =>
  Object.keys(value).every((key) => allowed.includes(key))
const failure = (code: 'invalid' | 'disposed' | 'timeout', message: string): Reply<never> => ({
  ok: false,
  code,
  message,
})
/** A typed editor instruction: trimmed text of 1 to 4,096 characters (agent-panel-launch). */
export function validLaunchInstruction(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 4096
}
function launch(value: unknown): value is AgentLaunchRequest {
  return (
    record(value) &&
    keys(value, ['sessionId', 'requestId', 'selectionId', 'presetId', 'instruction', 'intent']) &&
    id(value.sessionId) &&
    id(value.requestId) &&
    ['compose', 'send-preset', 'send'].includes(value.intent as string) &&
    (value.selectionId === undefined || id(value.selectionId)) &&
    (value.presetId === undefined || id(value.presetId)) &&
    (value.instruction === undefined || validLaunchInstruction(value.instruction))
  )
}
function attachmentRequest(value: unknown): value is AgentAttachmentRequest {
  return (
    record(value) &&
    keys(value, ['runId', 'attachmentId', 'accept']) &&
    id(value.runId) &&
    id(value.attachmentId) &&
    Array.isArray(value.accept) &&
    value.accept.length > 0 &&
    value.accept.length <= 16 &&
    value.accept.every((entry) => typeof entry === 'string' && /^[a-z0-9]{1,8}$/.test(entry))
  )
}
function attachmentReply(reply: unknown): reply is Reply<AgentAttachmentFile> {
  if (!record(reply)) return false
  if (reply.ok === false) return typeof reply.code === 'string' && typeof reply.message === 'string'
  const value = reply.value
  return (
    reply.ok === true &&
    record(value) &&
    keys(value, ['name', 'bytes']) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    value.name.length <= 1024 &&
    value.bytes instanceof Uint8Array &&
    value.bytes.byteLength <= MAX_BYTES
  )
}

/** The editor side: an `AgentHostPort` that posts to the shell. */
export function createAgentHostClient(options: {
  sessionId: string
  send(message: AgentHostRequest | AgentHostLaunch): void
  timeoutMs?: number
}) {
  let disposed = false
  let sequence = 0
  const pending = new Map<
    string,
    { finish(reply: Reply<AgentAttachmentFile>): void; timer: ReturnType<typeof setTimeout> }
  >()
  const settle = (requestId: string, reply: Reply<AgentAttachmentFile>) => {
    const entry = pending.get(requestId)
    if (!entry) return
    pending.delete(requestId)
    clearTimeout(entry.timer)
    entry.finish(reply)
  }
  const host: AgentHostPort = {
    requestAgent(value) {
      if (!disposed && launch(value) && value.sessionId === options.sessionId)
        options.send({
          type: 'agent-host-launch',
          sessionId: options.sessionId,
          request: structuredClone(value),
        })
    },
    readAttachment(args) {
      if (disposed) return Promise.resolve(failure('disposed', 'The editor was closed.'))
      if (!attachmentRequest(args))
        return Promise.resolve(failure('invalid', 'Invalid attachment request.'))
      const requestId = `${options.sessionId}:attachment:${++sequence}`
      return new Promise((finish) => {
        pending.set(requestId, {
          finish,
          timer: setTimeout(
            () => settle(requestId, failure('timeout', 'The shell did not respond.')),
            options.timeoutMs ?? 30_000,
          ),
        })
        try {
          options.send({
            type: 'agent-host-request',
            sessionId: options.sessionId,
            requestId,
            args: structuredClone(args),
          })
        } catch {
          settle(requestId, failure('disposed', 'The editor was closed.'))
        }
      })
    },
  }
  return {
    host,
    receive(value: unknown): boolean {
      if (!record(value) || value.type !== 'agent-host-response') return false
      if (value.sessionId !== options.sessionId || !id(value.requestId)) return true
      settle(
        value.requestId,
        attachmentReply(value.reply) ? value.reply : failure('invalid', 'Invalid shell reply.'),
      )
      return true
    },
    dispose() {
      disposed = true
      for (const requestId of [...pending.keys()])
        settle(requestId, failure('disposed', 'The editor was closed.'))
    },
  }
}

/** The shell side: routes editor launches and attachment reads to the mount's host. */
export function createAgentHostServer(options: {
  sessionId: string
  host: AgentHostPort
  send(message: AgentHostResponse): void
}) {
  let disposed = false
  const answer = (requestId: string, reply: Reply<AgentAttachmentFile>) => {
    if (disposed) return
    try {
      options.send({ type: 'agent-host-response', sessionId: options.sessionId, requestId, reply })
    } catch {
      /* The editor's request times out. */
    }
  }
  return {
    receive(value: unknown): boolean {
      if (
        !record(value) ||
        !['agent-host-request', 'agent-host-launch'].includes(value.type as string)
      )
        return false
      if (disposed || value.sessionId !== options.sessionId) return true
      if (value.type === 'agent-host-launch') {
        if (launch(value.request) && value.request.sessionId === options.sessionId)
          options.host.requestAgent(structuredClone(value.request))
        return true
      }
      if (!id(value.requestId)) return true
      const requestId = value.requestId
      if (!attachmentRequest(value.args) || !options.host.readAttachment) {
        answer(requestId, failure('invalid', 'Invalid attachment request.'))
        return true
      }
      void options.host
        .readAttachment(structuredClone(value.args))
        .then(
          (reply) =>
            attachmentReply(reply) ? reply : failure('invalid', 'The attachment is unavailable.'),
          () => failure('invalid', 'The attachment is unavailable.'),
        )
        .then((reply) => answer(requestId, reply))
      return true
    },
    dispose() {
      disposed = true
    },
  }
}
