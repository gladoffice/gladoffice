// SPDX-License-Identifier: Apache-2.0
/**
 * Plain request/response between the shell's agent dock and an editor's agent
 * surface over the tab's existing MessagePort (docs/spec/agent-rpc.md). The request
 * ID only pairs a reply with its request. A request that gets no reply in time fails
 * with `timeout`; disposal fails every pending request.
 */
import type { AgentErrorCode, AgentSurface, EditorControlPort, Reply } from './agent'

const SURFACE_METHODS = [
  'inspect',
  'beginRun',
  'execute',
  'endRun',
  'undoRun',
  'verifyResponse',
] as const
/** Editor-level actions of the workspace control (docs/spec/agent-rpc.md). */
const CONTROL_METHODS = ['undo', 'redo', 'navigate', 'exportFormats', 'exportAs'] as const
const METHODS = [...SURFACE_METHODS, ...CONTROL_METHODS] as const
export type AgentRpcMethod = (typeof METHODS)[number]
type ControlMethod = (typeof CONTROL_METHODS)[number]
const isControl = (method: AgentRpcMethod): method is ControlMethod =>
  (CONTROL_METHODS as readonly string[]).includes(method)
export interface AgentRpcRequest {
  type: 'agent-request'
  sessionId: string
  requestId: string
  method: AgentRpcMethod
  args: Record<string, unknown>
}
export interface AgentRpcResponse {
  type: 'agent-response'
  sessionId: string
  requestId: string
  reply: Reply<unknown>
}

const MAX_BYTES = 1024 * 1024
/**
 * A tool call's reply carries its pictures (a render: at most 8 MiB of base64,
 * agent-core `MAX_TOOL_IMAGES_BASE64`) besides bounded text; a larger `execute` reply
 * is refused. Other replies keep their own bounds.
 */
export const MAX_REPLY_BYTES = 12 * 1024 * 1024
/** Whether a reply to `method` is within its bound. */
const replyFits = (method: string, reply: unknown) =>
  method !== 'execute' || fits(reply, MAX_REPLY_BYTES)
const CODES: readonly AgentErrorCode[] = [
  'invalid',
  'unsupported',
  'forbidden',
  'stale',
  'busy',
  'timeout',
  'disposed',
]
const GENERIC = 'The editor could not complete the request.'
const failure = <T>(code: AgentErrorCode, message: string): Reply<T> => ({
  ok: false,
  code,
  message,
})
const record = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256
/** Whether `value` encodes as JSON within `max` UTF-8 bytes. */
function fits(value: unknown, max: number): boolean {
  try {
    const encoded = JSON.stringify(value)
    return encoded.length <= max && new TextEncoder().encode(encoded).length <= max
  } catch {
    return false
  }
}
/** A plain JSON object of at most 1 MiB. */
function plain(value: unknown): value is Record<string, unknown> {
  return record(value) && fits(value, MAX_BYTES)
}
const TOO_LARGE = 'The editor reply is too large.'
function validReply(value: unknown): value is Reply<unknown> {
  if (!record(value) || typeof value.ok !== 'boolean') return false
  if (value.ok) return 'value' in value
  return CODES.includes(value.code as AgentErrorCode) && typeof value.message === 'string'
}

export interface AgentRpcClientOptions {
  sessionId: string
  send(message: AgentRpcRequest): void
  /** Milliseconds before an unanswered request fails with `timeout` (default 30 seconds). */
  timeoutMs?: number
}
export interface AgentRpcClient {
  surface: AgentSurface
  /** The editor's history, navigation and exports. */
  control: EditorControlPort
  /** Route one incoming message; true when it was an agent response. */
  receive(message: unknown): boolean
  /** Restart the deadline of every pending request (a long tool call is still active). */
  extend(): void
  dispose(): void
}

/** The dock's proxy for one editor mount. */
export function createAgentRpcClient(options: AgentRpcClientOptions): AgentRpcClient {
  const timeoutMs = options.timeoutMs ?? 30_000
  const prefix = globalThis.crypto.randomUUID()
  let sequence = 0
  let disposed = false
  const pending = new Map<
    string,
    {
      method: AgentRpcMethod
      resolve(reply: Reply<unknown>): void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  const settle = (requestId: string, reply: Reply<unknown>) => {
    const entry = pending.get(requestId)
    if (!entry) return
    pending.delete(requestId)
    clearTimeout(entry.timer)
    entry.resolve(reply)
  }
  const deadline = (requestId: string) =>
    setTimeout(
      () => settle(requestId, failure('timeout', 'The editor did not respond.')),
      timeoutMs,
    )
  function request<T>(method: AgentRpcMethod, args: unknown): Promise<Reply<T>> {
    if (disposed) return Promise.resolve(failure('disposed', 'The editor was closed.'))
    if (!plain(args)) return Promise.resolve(failure('invalid', 'The request is not valid.'))
    const requestId = `${prefix}:${++sequence}`
    return new Promise<Reply<T>>((resolve) => {
      pending.set(requestId, {
        method,
        resolve: resolve as (reply: Reply<unknown>) => void,
        timer: deadline(requestId),
      })
      try {
        options.send({
          type: 'agent-request',
          sessionId: options.sessionId,
          requestId,
          method,
          args: structuredClone(args),
        })
      } catch {
        settle(requestId, failure('disposed', 'The editor was closed.'))
      }
    })
  }
  const call =
    <M extends (typeof SURFACE_METHODS)[number]>(method: M) =>
    (args: Parameters<NonNullable<AgentSurface[M]>>[0]) =>
      request(method, args) as ReturnType<NonNullable<AgentSurface[M]>>
  const control =
    <M extends ControlMethod>(method: M) =>
    (args: Parameters<EditorControlPort[M]>[0]) =>
      request(method, args) as ReturnType<EditorControlPort[M]>
  return {
    surface: {
      inspect: call('inspect'),
      beginRun: call('beginRun'),
      execute: call('execute'),
      endRun: call('endRun'),
      undoRun: call('undoRun'),
      verifyResponse: call('verifyResponse'),
    },
    control: {
      undo: control('undo'),
      redo: control('redo'),
      navigate: control('navigate'),
      exportFormats: control('exportFormats'),
      exportAs: control('exportAs'),
    },
    receive(message) {
      if (!record(message) || message.type !== 'agent-response') return false
      if (message.sessionId !== options.sessionId || !id(message.requestId)) return true
      const method = pending.get(message.requestId)?.method
      settle(
        message.requestId,
        !validReply(message.reply)
          ? failure('invalid', 'The editor returned an invalid reply.')
          : method && !replyFits(method, message.reply)
            ? failure('invalid', TOO_LARGE)
            : structuredClone(message.reply),
      )
      return true
    },
    extend() {
      for (const [requestId, entry] of pending) {
        clearTimeout(entry.timer)
        entry.timer = deadline(requestId)
      }
    },
    dispose() {
      disposed = true
      for (const requestId of [...pending.keys()])
        settle(requestId, failure('disposed', 'The editor was closed.'))
    },
  }
}

export interface AgentRpcServerOptions {
  sessionId: string
  surface(): AgentSurface | undefined
  /** The editor's history, navigation and exports; without it those methods are unsupported. */
  control?(): EditorControlPort | undefined
  send(message: AgentRpcResponse): void
}
export interface AgentRpcServer {
  /** Route one incoming message; true when it was an agent request. */
  receive(message: unknown): boolean
  dispose(): void
}

/** The editor side: answers each request; a thrown error becomes a fixed message. */
export function createAgentRpcServer(options: AgentRpcServerOptions): AgentRpcServer {
  let disposed = false
  const answer = (requestId: string, reply: Reply<unknown>) => {
    if (disposed) return
    try {
      options.send({
        type: 'agent-response',
        sessionId: options.sessionId,
        requestId,
        reply,
      })
    } catch {
      /* The shell's request times out. */
    }
  }
  async function dispatch(message: Record<string, unknown>): Promise<Reply<unknown>> {
    if (disposed) return failure('disposed', 'The editor was closed.')
    const method = message.method as AgentRpcMethod
    if (!METHODS.includes(method) || !plain(message.args))
      return failure('invalid', 'The request is not valid.')
    let target: AgentSurface | EditorControlPort | undefined
    try {
      target = isControl(method) ? options.control?.() : options.surface()
    } catch {
      return failure('invalid', GENERIC)
    }
    const handler = (target as Record<string, unknown> | undefined)?.[method] as
      ((args: unknown) => Promise<unknown>) | undefined
    if (!target || !handler) return failure('unsupported', 'This editor cannot do that.')
    try {
      const reply = await handler.call(target, structuredClone(message.args))
      if (!validReply(reply)) return failure('invalid', GENERIC)
      return replyFits(method, reply) ? structuredClone(reply) : failure('invalid', TOO_LARGE)
    } catch {
      return failure('invalid', GENERIC)
    }
  }
  return {
    receive(message) {
      if (!record(message) || message.type !== 'agent-request') return false
      if (message.sessionId !== options.sessionId || !id(message.requestId)) return true
      const requestId = message.requestId
      void dispatch(message).then(
        (reply) => answer(requestId, reply),
        () => answer(requestId, failure('invalid', GENERIC)),
      )
      return true
    },
    dispose() {
      disposed = true
    },
  }
}
