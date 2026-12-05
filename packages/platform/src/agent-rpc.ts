// SPDX-License-Identifier: Apache-2.0
/**
 * Plain request/response between the shell's agent dock and an editor's agent
 * surface over the tab's existing MessagePort (docs/spec/agent-rpc.md). The request
 * ID only pairs a reply with its request. A request that gets no reply in time fails
 * with `timeout`; a progress report restarts that deadline, up to a hard cap. Disposal
 * fails every pending request.
 */
import type {
  AgentCallOptions,
  AgentErrorCode,
  AgentProgress,
  AgentSurface,
  EditorControlPort,
  Reply,
} from './agent'

const SURFACE_METHODS = [
  'inspect',
  'beginRun',
  'execute',
  'endRun',
  'undoRun',
  'verifyResponse',
  'assess',
] as const
/** Editor-level actions of the workspace control (docs/spec/agent-rpc.md). */
const CONTROL_METHODS = [
  'undo',
  'redo',
  'navigate',
  'exportFormats',
  'exportAs',
  'findControls',
  'showControl',
] as const
const METHODS = [...SURFACE_METHODS, ...CONTROL_METHODS] as const
/** The methods that may run long and report progress (docs/spec/agent-rpc.md, Long calls). */
const LONG_METHODS: readonly string[] = ['execute', 'exportAs']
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
/** The editor is still working on a request (docs/spec/agent-rpc.md, Long calls). */
export interface AgentRpcProgress {
  type: 'agent-progress'
  sessionId: string
  requestId: string
  progress: AgentProgress
}

const MAX_BYTES = 1024 * 1024
/**
 * A tool call's reply carries its pictures (a render: at most 8 MiB of base64,
 * agent-core `MAX_TOOL_IMAGES_BASE64`) besides bounded text; a larger `execute` reply
 * is refused. Other replies keep their own bounds.
 */
const MAX_REPLY_BYTES = 12 * 1024 * 1024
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
/** Only whole, non-negative counts cross; anything else is left out. */
function progressOf(value: unknown): AgentProgress | undefined {
  if (!record(value)) return undefined
  const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0
  const progress: AgentProgress = {}
  if (count(value.done)) progress.done = value.done as number
  if (count(value.total)) progress.total = value.total as number
  if (value.waiting === true) progress.waiting = true
  return progress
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
  /**
   * Milliseconds before an unanswered request fails with `timeout` (default 30 seconds);
   * each progress report of the request starts this wait again.
   */
  timeoutMs?: number
  /**
   * The hard cap of one request, however often it reports progress (default 10 minutes;
   * tools in `TOOL_MAX_MS` have their own). Time spent waiting on the user does not count.
   */
  maxMs?: number
}
/** Tools with a longer cap than the default: the Docs writer streams long documents. */
const TOOL_MAX_MS: Readonly<Record<string, number>> = { write_document: 30 * 60_000 }
export interface AgentRpcClient {
  surface: AgentSurface
  /** The editor's history, navigation and exports. */
  control: EditorControlPort
  /** Route one incoming message; true when it was an agent response or progress. */
  receive(message: unknown): boolean
  dispose(): void
}

/** The dock's proxy for one editor mount. */
export function createAgentRpcClient(options: AgentRpcClientOptions): AgentRpcClient {
  const timeoutMs = options.timeoutMs ?? 30_000
  const maxMs = options.maxMs ?? 10 * 60_000
  const prefix = globalThis.crypto.randomUUID()
  let sequence = 0
  let disposed = false
  interface Pending {
    method: AgentRpcMethod
    resolve(reply: Reply<unknown>): void
    timer?: ReturnType<typeof setTimeout>
    /** When the cap's clock started; moved on by the time spent waiting on the user. */
    started: number
    cap: number
    /** Set while the tool reports that it waits on the user: the cap's clock stands still. */
    waitingSince?: number
    onProgress?: AgentCallOptions['onProgress']
  }
  const pending = new Map<string, Pending>()
  const settle = (requestId: string, reply: Reply<unknown>) => {
    const entry = pending.get(requestId)
    if (!entry) return
    pending.delete(requestId)
    clearTimeout(entry.timer)
    entry.resolve(reply)
  }
  /** Wait `timeoutMs` again, but never past the request's hard cap. */
  const arm = (requestId: string, entry: Pending) => {
    clearTimeout(entry.timer)
    const now = Date.now()
    const waiting = entry.waitingSince !== undefined
    const left = entry.started + entry.cap - (waiting ? entry.waitingSince! : now)
    const capped = failure<never>('timeout', 'The editor did not finish in time.')
    if (left <= 0) return settle(requestId, capped)
    // a wait on the user only needs the editor to keep saying so
    if (waiting) {
      entry.timer = setTimeout(
        () => settle(requestId, failure('timeout', 'The editor did not respond.')),
        timeoutMs,
      )
      return
    }
    entry.timer = setTimeout(
      () =>
        settle(
          requestId,
          left > timeoutMs ? failure('timeout', 'The editor did not respond.') : capped,
        ),
      Math.min(timeoutMs, left),
    )
  }
  function request<T>(
    method: AgentRpcMethod,
    args: unknown,
    callOptions?: AgentCallOptions,
  ): Promise<Reply<T>> {
    if (disposed) return Promise.resolve(failure('disposed', 'The editor was closed.'))
    if (!plain(args)) return Promise.resolve(failure('invalid', 'The request is not valid.'))
    const requestId = `${prefix}:${++sequence}`
    return new Promise<Reply<T>>((resolve) => {
      const tool =
        method === 'execute' && record(args) && record(args.call) ? args.call.name : undefined
      const entry: Pending = {
        method,
        resolve: resolve as (reply: Reply<unknown>) => void,
        started: Date.now(),
        cap:
          (typeof tool === 'string' && Object.hasOwn(TOOL_MAX_MS, tool)
            ? TOOL_MAX_MS[tool]
            : undefined) ?? maxMs,
        ...(callOptions?.onProgress ? { onProgress: callOptions.onProgress } : {}),
      }
      pending.set(requestId, entry)
      arm(requestId, entry)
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
    (args: Parameters<NonNullable<AgentSurface[M]>>[0], callOptions?: AgentCallOptions) =>
      request(method, args, callOptions) as ReturnType<NonNullable<AgentSurface[M]>>
  const control =
    <M extends ControlMethod>(method: M) =>
    (args: Parameters<NonNullable<EditorControlPort[M]>>[0], callOptions?: AgentCallOptions) =>
      request(method, args, callOptions) as ReturnType<NonNullable<EditorControlPort[M]>>
  return {
    surface: {
      inspect: call('inspect'),
      beginRun: call('beginRun'),
      execute: call('execute'),
      endRun: call('endRun'),
      undoRun: call('undoRun'),
      verifyResponse: call('verifyResponse'),
      assess: call('assess'),
    },
    control: {
      undo: control('undo'),
      redo: control('redo'),
      navigate: control('navigate'),
      exportFormats: control('exportFormats'),
      exportAs: control('exportAs'),
      findControls: control('findControls'),
      showControl: control('showControl'),
    },
    receive(message) {
      if (!record(message)) return false
      if (message.type === 'agent-progress') {
        if (message.sessionId !== options.sessionId || !id(message.requestId)) return true
        const entry = pending.get(message.requestId)
        const progress = progressOf(message.progress)
        if (!entry || !progress) return true
        const now = Date.now()
        if (progress.waiting && entry.waitingSince === undefined) entry.waitingSince = now
        if (!progress.waiting && entry.waitingSince !== undefined) {
          entry.started += now - entry.waitingSince
          delete entry.waitingSince
        }
        arm(message.requestId, entry)
        try {
          entry.onProgress?.(progress)
        } catch {
          /* Showing progress is best effort. */
        }
        return true
      }
      if (message.type !== 'agent-response') return false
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
  send(message: AgentRpcResponse | AgentRpcProgress): void
}
export interface AgentRpcServer {
  /** Route one incoming message; true when it was an agent request. */
  receive(message: unknown): boolean
  dispose(): void
}

/** Progress reports of one request are sent at most this often; the latest one wins. */
const PROGRESS_MS = 250

/** The editor side: answers each request; a thrown error becomes a fixed message. */
export function createAgentRpcServer(options: AgentRpcServerOptions): AgentRpcServer {
  let disposed = false
  const post = (message: AgentRpcResponse | AgentRpcProgress) => {
    if (disposed) return
    try {
      options.send(message)
    } catch {
      /* The shell's request times out. */
    }
  }
  const answer = (requestId: string, reply: Reply<unknown>) =>
    post({ type: 'agent-response', sessionId: options.sessionId, requestId, reply })
  /** The request's progress reporter, throttled; `end` drops a report still waiting. */
  const reporter = (requestId: string) => {
    let last = -Infinity
    let latest: AgentProgress = {}
    let timer: ReturnType<typeof setTimeout> | undefined
    let ended = false
    const flush = () => {
      timer = undefined
      last = Date.now()
      post({ type: 'agent-progress', sessionId: options.sessionId, requestId, progress: latest })
    }
    return {
      report(progress: AgentProgress) {
        if (ended) return
        latest = progressOf(progress) ?? {}
        if (timer) return
        const wait = last + PROGRESS_MS - Date.now()
        if (wait <= 0) flush()
        else timer = setTimeout(flush, wait)
      },
      end() {
        ended = true
        clearTimeout(timer)
      },
    }
  }
  async function dispatch(
    message: Record<string, unknown>,
    onProgress: (progress: AgentProgress) => void,
  ): Promise<Reply<unknown>> {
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
      ((args: unknown, options?: AgentCallOptions) => Promise<unknown>) | undefined
    if (!target || !handler) return failure('unsupported', 'This editor cannot do that.')
    try {
      const args = structuredClone(message.args)
      const reply = await (LONG_METHODS.includes(method)
        ? handler.call(target, args, { onProgress })
        : handler.call(target, args))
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
      const progress = reporter(requestId)
      void dispatch(message, progress.report)
        .then(
          (reply) => answer(requestId, reply),
          () => answer(requestId, failure('invalid', GENERIC)),
        )
        .finally(progress.end)
      return true
    },
    dispose() {
      disposed = true
    },
  }
}
