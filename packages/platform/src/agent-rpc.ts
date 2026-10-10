// SPDX-License-Identifier: Apache-2.0
import type {
  AgentAccess,
  AgentReceipt,
  AgentContext,
  AgentSurface,
  BeginRequest,
  CallRequest,
  CallResult,
  EndRunRequest,
  InspectRequest,
  Reply,
  RunRequest,
  RunState,
  UndoRequest,
  UndoResult,
  VerifyResponseRequest,
} from './agent'

export interface AgentRpcMethods {
  inspect: { args: InspectRequest; value: AgentContext }
  setAccess: { args: AgentAccess; value: RunState[] }
  beginRun: { args: BeginRequest; value: RunState }
  execute: { args: CallRequest; value: CallResult }
  endRun: { args: EndRunRequest; value: RunState }
  queryRun: { args: RunRequest; value: RunState }
  undo: { args: UndoRequest; value: UndoResult }
  verifyResponse: { args: VerifyResponseRequest; value: string | null }
}
export type AgentRpcMethod = keyof AgentRpcMethods
export type AgentRpcRequest = {
  [M in AgentRpcMethod]: {
    type: 'agent-request'
    sessionId: string
    requestId: string
    method: M
    args: AgentRpcMethods[M]['args']
  }
}[AgentRpcMethod]
export type AgentRpcResponse = {
  [M in AgentRpcMethod]: {
    type: 'agent-response'
    sessionId: string
    requestId: string
    method: M
    reply: Reply<AgentRpcMethods[M]['value']>
  }
}[AgentRpcMethod]

const METHODS: readonly AgentRpcMethod[] = [
  'inspect',
  'setAccess',
  'beginRun',
  'execute',
  'endRun',
  'queryRun',
  'undo',
  'verifyResponse',
]
const MAX_BYTES = 1024 * 1024
const MAX_REMEMBERED = 2048
type JsonRecord = Record<string, unknown>
const string = (value: unknown): value is string => typeof value === 'string'
const id = (value: unknown): value is string =>
  string(value) && value.length > 0 && value.length <= 256
const integer = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0
const boolean = (value: unknown): value is boolean => typeof value === 'boolean'
function record(value: unknown): value is JsonRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
function fields(value: unknown, required: string[], optional: string[] = []): value is JsonRecord {
  return (
    record(value) &&
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) || optional.includes(key))
  )
}
function json(value: unknown, depth = 0): boolean {
  if (depth > 32) return false
  if (value === null || string(value) || boolean(value)) return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => json(item, depth + 1))
  return record(value) && Object.values(value).every((item) => json(item, depth + 1))
}
function bounded(value: unknown): boolean {
  try {
    const encoded = JSON.stringify(value)
    return (
      typeof encoded === 'string' &&
      encoded.length <= MAX_BYTES &&
      new TextEncoder().encode(encoded).length <= MAX_BYTES
    )
  } catch {
    return false
  }
}
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value)
const array = (value: unknown, check: (value: unknown) => boolean) =>
  Array.isArray(value) && value.every(check)
function stamp(value: unknown): boolean {
  return (
    fields(value, ['sessionId', 'sourceGeneration', 'revision']) &&
    id(value.sessionId) &&
    integer(value.sourceGeneration) &&
    string(value.revision) &&
    value.revision.length > 0
  )
}
function request(
  value: unknown,
  extra: string[] = [],
  optionalKeys: string[] = [],
): value is JsonRecord {
  return (
    fields(value, ['requestId', 'sessionId', ...extra], optionalKeys) &&
    id(value.requestId) &&
    id(value.sessionId)
  )
}
function toolCall(value: unknown): boolean {
  return (
    fields(value, ['id', 'name', 'input'], ['inputError', 'truncated', 'signature']) &&
    id(value.id) &&
    id(value.name) &&
    record(value.input) &&
    json(value.input) &&
    optional(value.inputError, string) &&
    optional(value.truncated, boolean) &&
    optional(value.signature, string)
  )
}
function argumentsValid(method: AgentRpcMethod, value: unknown): boolean {
  if (method === 'setAccess')
    return (
      fields(value, ['generation', 'available']) &&
      integer(value.generation) &&
      boolean(value.available)
    )
  if (method === 'inspect')
    return request(value, [], ['selectionId']) && optional(value.selectionId, id)
  if (method === 'undo')
    return (
      request(value, ['target', 'expected']) &&
      stamp(value.expected) &&
      ((fields(value.target, ['runId']) && id(value.target.runId)) ||
        (fields(value.target, ['receiptId']) && id(value.target.receiptId)))
    )
  const extras =
    method === 'beginRun'
      ? ['contextId', 'expected', 'policyRevision', 'accessGeneration', 'attachmentIds']
      : method === 'execute'
        ? ['operationId', 'expected', 'call']
        : method === 'endRun'
          ? ['outcome']
          : method === 'verifyResponse'
            ? ['text', 'executed']
            : []
  if (!request(value, ['runId', ...extras]) || !id(value.runId)) return false
  if (method === 'beginRun')
    return (
      id(value.contextId) &&
      stamp(value.expected) &&
      integer(value.policyRevision) &&
      integer(value.accessGeneration) &&
      array(value.attachmentIds, id)
    )
  if (method === 'execute')
    return id(value.operationId) && stamp(value.expected) && toolCall(value.call)
  if (method === 'endRun') return value.outcome === 'finished' || value.outcome === 'canceled'
  if (method === 'verifyResponse')
    return (
      string(value.text) &&
      array(
        value.executed,
        (entry) => fields(entry, ['name', 'ok']) && id(entry.name) && boolean(entry.ok),
      )
    )
  return true
}
function receipt(value: unknown): boolean {
  const base = ['id', 'runId', 'operationId', 'summary', 'undo', 'kind']
  if (!record(value)) return false
  const parts =
    value.kind === 'source-edit'
      ? ['before', 'after']
      : value.kind === 'new-document'
        ? ['source', 'output']
        : null
  return (
    !!parts &&
    fields(value, [...base, ...parts]) &&
    id(value.id) &&
    id(value.runId) &&
    id(value.operationId) &&
    string(value.summary) &&
    (value.undo === 'tail-only' || value.undo === 'selective') &&
    parts.every((key) => stamp(value[key]))
  )
}
function runState(value: unknown): boolean {
  return (
    fields(value, ['runId', 'status', 'current', 'receipts']) &&
    id(value.runId) &&
    ['active', 'finished', 'canceled'].includes(value.status as string) &&
    (value.current === null || stamp(value.current)) &&
    array(value.receipts, receipt)
  )
}
function execution(value: unknown): boolean {
  if (
    !fields(value, ['output', 'summary'], ['isError', 'mutated', 'display']) ||
    !string(value.output) ||
    !string(value.summary) ||
    !optional(value.isError, boolean) ||
    !optional(value.mutated, boolean)
  )
    return false
  return optional(
    value.display,
    (display) =>
      fields(display, ['kind'], ['items', 'text']) &&
      ['images', 'links', 'text'].includes(display.kind as string) &&
      optional(display.text, string) &&
      optional(display.items, (items) =>
        array(
          items,
          (item) =>
            fields(item, ['url'], ['title', 'thumb']) &&
            string(item.url) &&
            optional(item.title, string) &&
            optional(item.thumb, string),
        ),
      ),
  )
}
function context(value: unknown): boolean {
  if (
    !fields(value, ['contextId', 'stamp', 'manifest', 'document', 'selection']) ||
    !id(value.contextId) ||
    !stamp(value.stamp) ||
    !string(value.document)
  )
    return false
  const m = value.manifest
  return (
    fields(m, [
      'version',
      'domain',
      'catalogRevision',
      'policyRevision',
      'tools',
      'systemPrompt',
    ]) &&
    m.version === 1 &&
    ['docs', 'sheets', 'artboard', 'text', 'pdf'].includes(m.domain as string) &&
    id(m.catalogRevision) &&
    integer(m.policyRevision) &&
    string(m.systemPrompt) &&
    array(
      m.tools,
      (entry) =>
        fields(entry, ['tool', 'effect', 'undo']) &&
        ['read', 'view', 'source-edit', 'new-document'].includes(entry.effect as string) &&
        ['none', 'tail-only', 'selective'].includes(entry.undo as string) &&
        fields(entry.tool, ['name', 'description', 'inputSchema']) &&
        id(entry.tool.name) &&
        string(entry.tool.description) &&
        record(entry.tool.inputSchema) &&
        json(entry.tool.inputSchema),
    ) &&
    (value.selection === null ||
      (fields(value.selection, ['id', 'summary']) &&
        id(value.selection.id) &&
        string(value.selection.summary)))
  )
}
function replyValid(method: AgentRpcMethod, reply: unknown): boolean {
  if (!record(reply)) return false
  if (reply.ok === false)
    return (
      fields(reply, ['ok', 'code', 'message']) &&
      [
        'invalid',
        'unsupported',
        'forbidden',
        'stale',
        'aborted',
        'disposed',
        'expired',
        'conflict',
        'indeterminate',
      ].includes(reply.code as string) &&
      string(reply.message)
    )
  if (reply.ok !== true || !fields(reply, ['ok', 'value'])) return false
  const value = reply.value
  switch (method) {
    case 'inspect':
      return context(value)
    case 'setAccess':
      return array(value, runState)
    case 'beginRun':
    case 'endRun':
    case 'queryRun':
      return runState(value)
    case 'execute':
      return (
        fields(value, ['execution', 'current', 'receipts']) &&
        execution(value.execution) &&
        stamp(value.current) &&
        array(value.receipts, receipt)
      )
    case 'undo':
      return (
        fields(value, ['status', 'undoneReceiptIds', 'current']) &&
        ['undone', 'already-undone', 'conflict', 'expired', 'indeterminate'].includes(
          value.status as string,
        ) &&
        array(value.undoneReceiptIds, id) &&
        (value.current === null || stamp(value.current))
      )
    case 'verifyResponse':
      return value === null || string(value)
  }
}
function envelope(value: unknown, type: string, payload: string): value is JsonRecord {
  return (
    fields(value, ['type', 'sessionId', 'requestId', 'method', payload]) &&
    value.type === type &&
    id(value.sessionId) &&
    id(value.requestId) &&
    METHODS.includes(value.method as AgentRpcMethod)
  )
}
export function isAgentRpcRequest(value: unknown): value is AgentRpcRequest {
  try {
    return (
      bounded(value) &&
      envelope(value, 'agent-request', 'args') &&
      argumentsValid(value.method as AgentRpcMethod, value.args)
    )
  } catch {
    return false
  }
}
export function isAgentRpcResponse(value: unknown): value is AgentRpcResponse {
  try {
    return (
      bounded(value) &&
      envelope(value, 'agent-response', 'reply') &&
      replyValid(value.method as AgentRpcMethod, value.reply)
    )
  } catch {
    return false
  }
}
const failure = (
  code: Extract<Reply<never>, { ok: false }>['code'],
  message: string,
): Reply<never> => ({ ok: false, code, message })
const isMutation = (method: AgentRpcMethod) => method === 'execute' || method === 'undo'
const needsReconciliation = (method: AgentRpcMethod) =>
  isMutation(method) || method === 'beginRun' || method === 'endRun' || method === 'setAccess'
/** Structural validity alone must not accept another editor's receipt or stamp. */
function replyBound(message: AgentRpcRequest, reply: Reply<unknown>): boolean {
  if (!reply.ok) return true
  const owns = (value: unknown) =>
    value === null || (record(value) && value.sessionId === message.sessionId)
  const receipts = (values: AgentReceipt[]) =>
    values.every((entry) =>
      entry.kind === 'source-edit'
        ? owns(entry.before) && owns(entry.after)
        : owns(entry.source) && entry.output.sessionId !== message.sessionId,
    )
  const state = (value: RunState) =>
    owns(value.current) &&
    receipts(value.receipts) &&
    value.receipts.every((entry) => entry.runId === value.runId)
  switch (message.method) {
    case 'inspect':
      return owns((reply.value as AgentContext).stamp)
    case 'setAccess':
      return (reply.value as RunState[]).every(state)
    case 'beginRun':
    case 'endRun':
    case 'queryRun': {
      const value = reply.value as RunState
      return value.runId === message.args.runId && state(value)
    }
    case 'execute': {
      const value = reply.value as CallResult
      return (
        owns(value.current) &&
        value.current.sourceGeneration === message.args.expected.sourceGeneration &&
        receipts(value.receipts) &&
        value.receipts.every(
          (entry) =>
            entry.runId === message.args.runId && entry.operationId === message.args.operationId,
        ) &&
        (value.execution.mutated === true ? value.receipts.length > 0 : value.receipts.length === 0)
      )
    }
    case 'undo':
      return owns((reply.value as UndoResult).current)
    case 'verifyResponse':
      return true
  }
}
function fingerprint(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) =>
    record(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  )
}
function invoke(surface: AgentSurface, message: AgentRpcRequest): Promise<Reply<unknown>> {
  switch (message.method) {
    case 'inspect':
      return surface.inspect(message.args)
    case 'setAccess':
      return surface.setAccess(message.args)
    case 'beginRun':
      return surface.beginRun(message.args)
    case 'execute':
      return surface.execute(message.args)
    case 'endRun':
      return surface.endRun(message.args)
    case 'queryRun':
      return surface.queryRun(message.args)
    case 'undo':
      return surface.undo(message.args)
    case 'verifyResponse':
      return (
        surface.verifyResponse?.(message.args) ??
        Promise.resolve(failure('unsupported', 'Response verification is unavailable'))
      )
  }
}

export interface AgentRpcClientOptions {
  sessionId: string
  send(message: AgentRpcRequest): void
  timeoutMs?: number
}
export interface AgentRpcClient {
  surface: AgentSurface
  receive(message: unknown): boolean
  /**
   * Restart the acknowledgement deadline of matching pending requests. Only the
   * trusted shell calls this, from its own liveness evidence (a Docs writer that
   * is still streaming for that run); it never settles or replays a request.
   */
  extend(match: (request: AgentRpcRequest) => boolean): number
  dispose(): void
}
export function createAgentRpcClient(options: AgentRpcClientOptions): AgentRpcClient {
  let disposed = false
  const pending = new Map<
    string,
    {
      method: AgentRpcMethod
      request: AgentRpcRequest
      fingerprint: string
      promise: Promise<Reply<unknown>>
      settle(reply: Reply<unknown>): void
      timer: ReturnType<typeof setTimeout>
      arm(): ReturnType<typeof setTimeout>
    }
  >()
  function call<M extends AgentRpcMethod>(
    method: M,
    args: AgentRpcMethods[M]['args'],
  ): Promise<Reply<AgentRpcMethods[M]['value']>> {
    if (disposed) return Promise.resolve(failure('disposed', 'The editor agent was disposed'))
    if (method !== 'setAccess' && (args as InspectRequest).sessionId !== options.sessionId)
      return Promise.resolve(failure('stale', 'The request belongs to another editor session'))
    const requestId =
      method === 'setAccess' ? crypto.randomUUID() : (args as InspectRequest).requestId
    const message = {
      type: 'agent-request',
      sessionId: options.sessionId,
      requestId,
      method,
      args,
    } as AgentRpcRequest
    if (!isAgentRpcRequest(message))
      return Promise.resolve(failure('invalid', 'Invalid agent request'))
    if ('expected' in message.args && message.args.expected.sessionId !== options.sessionId)
      return Promise.resolve(failure('invalid', 'Invalid expected editor session'))
    const signature = fingerprint(message)
    const existing = pending.get(requestId)
    if (existing)
      return (
        existing.fingerprint === signature
          ? existing.promise
          : Promise.resolve(failure('invalid', 'Request ID was reused'))
      ) as Promise<Reply<AgentRpcMethods[M]['value']>>
    let settle!: (reply: Reply<unknown>) => void
    const promise = new Promise<Reply<unknown>>((resolve) => {
      settle = resolve
    })
    const arm = () =>
      setTimeout(() => {
        pending.delete(requestId)
        settle(
          failure(
            'indeterminate',
            'Agent acknowledgement timed out; reconcile the run before retrying',
          ),
        )
      }, options.timeoutMs ?? 30000)
    const timer = arm()
    pending.set(requestId, {
      method,
      request: structuredClone(message),
      fingerprint: signature,
      promise,
      settle,
      timer,
      arm,
    })
    try {
      options.send(structuredClone(message))
    } catch {
      clearTimeout(timer)
      pending.delete(requestId)
      settle(failure('indeterminate', 'Agent delivery failed; reconcile the run before retrying'))
    }
    return promise as Promise<Reply<AgentRpcMethods[M]['value']>>
  }
  return {
    surface: {
      inspect: (request) => call('inspect', request),
      setAccess: (access) => call('setAccess', access),
      beginRun: (request) => call('beginRun', request),
      execute: (request) => call('execute', request),
      endRun: (request) => call('endRun', request),
      queryRun: (request) => call('queryRun', request),
      undo: (request) => call('undo', request),
      verifyResponse: (request) => call('verifyResponse', request),
    },
    extend(match) {
      let extended = 0
      if (disposed) return extended
      for (const entry of pending.values()) {
        let matched = false
        try {
          matched = match(structuredClone(entry.request))
        } catch {
          /* A failing predicate extends nothing. */
        }
        if (!matched) continue
        clearTimeout(entry.timer)
        entry.timer = entry.arm()
        extended++
      }
      return extended
    },
    receive(message) {
      if (!record(message) || message.type !== 'agent-response') return false
      if (disposed || message.sessionId !== options.sessionId || !id(message.requestId)) return true
      const entry = pending.get(message.requestId)
      if (!entry) return true
      clearTimeout(entry.timer)
      pending.delete(message.requestId)
      entry.settle(
        isAgentRpcResponse(message) &&
          message.method === entry.method &&
          replyBound(entry.request, message.reply)
          ? message.reply
          : failure(
              needsReconciliation(entry.method) ? 'indeterminate' : 'invalid',
              'Invalid agent acknowledgement',
            ),
      )
      return true
    },
    dispose() {
      disposed = true
      for (const entry of pending.values()) {
        clearTimeout(entry.timer)
        entry.settle(
          failure(
            needsReconciliation(entry.method) ? 'indeterminate' : 'disposed',
            'The editor agent channel was disposed',
          ),
        )
      }
      pending.clear()
    },
  }
}

export interface AgentRpcServerOptions {
  sessionId: string
  surface(): AgentSurface | undefined
  send(message: AgentRpcResponse): void
}
export interface AgentRpcServer {
  receive(message: unknown): boolean
  dispose(): void
}
export function createAgentRpcServer(options: AgentRpcServerOptions): AgentRpcServer {
  let disposed = false,
    access: AgentAccess = { generation: -1, available: false }
  let queue: Promise<unknown> = Promise.resolve()
  const runs = new Map<string, number>(),
    canceled = new Set<string>()
  const remembered = new Map<
    string,
    { fingerprint: string; result: Promise<Reply<unknown>>; settled?: Reply<unknown> }
  >()
  const mutationRequestIds = new Map<string, string>()
  const active = new Map<string, AgentRpcRequest>()
  function send(request: AgentRpcRequest, reply: Reply<unknown>) {
    try {
      options.send({
        type: 'agent-response',
        sessionId: options.sessionId,
        requestId: request.requestId,
        method: request.method,
        reply,
      } as AgentRpcResponse)
    } catch {
      /* The owning client reconciles a lost acknowledgement. */
    }
  }
  async function dispatch(
    message: AgentRpcRequest,
    reconcileUndo = false,
  ): Promise<Reply<unknown>> {
    if (disposed) return failure('disposed', 'The editor agent was disposed')
    let surface: AgentSurface | undefined
    try {
      surface = options.surface()
    } catch {
      return failure('invalid', 'The editor agent is unavailable')
    }
    if (!surface) return failure('unsupported', 'This editor has no agent surface')
    if (message.method === 'beginRun' || message.method === 'execute') {
      if (!access.available) return failure('forbidden', 'No provider is available for this run')
      if (canceled.has(message.args.runId)) return failure('aborted', 'The agent run was canceled')
      const generation =
        message.method === 'beginRun' ? message.args.accessGeneration : runs.get(message.args.runId)
      if (generation !== access.generation)
        return failure('stale', 'The agent run has a stale provider generation')
    }
    try {
      const reply =
        reconcileUndo && message.method === 'undo'
          ? surface.reconcileUndo
            ? await surface.reconcileUndo(message.args)
            : failure('indeterminate', 'This editor cannot safely reconcile the recorded undo')
          : await invoke(surface, message)
      if (!bounded(reply) || !replyValid(message.method, reply) || !replyBound(message, reply))
        return failure(
          needsReconciliation(message.method) ? 'indeterminate' : 'invalid',
          'The editor returned an invalid agent result',
        )
      if (message.method === 'beginRun' && reply.ok && !canceled.has(message.args.runId))
        runs.set(message.args.runId, message.args.accessGeneration)
      if (message.method === 'endRun' && reply.ok) {
        canceled.add(message.args.runId)
        runs.delete(message.args.runId)
      }
      return structuredClone(reply)
    } catch {
      return failure(
        needsReconciliation(message.method) ? 'indeterminate' : 'invalid',
        'The editor agent operation failed',
      )
    }
  }
  function start(message: AgentRpcRequest, reconcileUndo = false): Promise<Reply<unknown>> {
    if (message.method === 'setAccess') {
      if (
        message.args.generation < access.generation ||
        (message.args.generation === access.generation &&
          message.args.available !== access.available)
      )
        return Promise.resolve(failure('stale', 'The provider update is stale'))
      access = { ...message.args }
      return dispatch(message)
    }
    if (message.method === 'endRun' && message.args.outcome === 'canceled') {
      canceled.add(message.args.runId)
      return dispatch(message)
    }
    const serialized = ['beginRun', 'execute', 'undo', 'endRun'].includes(message.method)
    if (!serialized) return dispatch(message)
    const result = queue.then(() => dispatch(message, reconcileUndo))
    queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
  return {
    receive(raw) {
      if (!record(raw) || raw.type !== 'agent-request') return false
      if (raw.sessionId !== options.sessionId) return true
      if (!isAgentRpcRequest(raw)) {
        if (id(raw.requestId) && METHODS.includes(raw.method as AgentRpcMethod))
          send(raw as unknown as AgentRpcRequest, failure('invalid', 'Invalid agent request'))
        return true
      }
      const message = structuredClone(raw)
      if (
        message.method !== 'setAccess' &&
        (message.args.sessionId !== options.sessionId ||
          message.args.requestId !== message.requestId ||
          ('expected' in message.args && message.args.expected.sessionId !== options.sessionId))
      ) {
        send(message, failure('invalid', 'Invalid agent authority envelope'))
        return true
      }
      if (disposed) {
        send(message, failure('disposed', 'The editor agent was disposed'))
        return true
      }
      const wireFingerprint = fingerprint(message)
      const previousRequest = mutationRequestIds.get(message.requestId)
      const pendingRequest = active.get(message.requestId)
      if (
        (previousRequest && previousRequest !== wireFingerprint) ||
        (pendingRequest && fingerprint(pendingRequest) !== wireFingerprint)
      ) {
        send(
          message,
          failure(
            pendingRequest && needsReconciliation(pendingRequest.method)
              ? 'indeterminate'
              : 'invalid',
            'Request ID was reused with different arguments',
          ),
        )
        return true
      }
      if (isMutation(message.method) && !previousRequest) {
        if (mutationRequestIds.size >= MAX_REMEMBERED) {
          send(
            message,
            failure(
              'expired',
              'Agent request capacity reached; reconcile before starting a new session',
            ),
          )
          return true
        }
        mutationRequestIds.set(message.requestId, wireFingerprint)
      }
      const key =
        message.method === 'execute'
          ? `execute:${message.args.runId}:${message.args.operationId}`
          : message.method === 'undo'
            ? `undo:${message.requestId}`
            : undefined
      const signature = key
        ? fingerprint({ method: message.method, args: { ...message.args, requestId: undefined } })
        : ''
      const prior = key ? remembered.get(key) : undefined
      if (prior && prior.fingerprint !== signature) {
        send(message, failure('invalid', 'Operation ID was reused with different arguments'))
        return true
      }
      if (key && !prior && remembered.size >= MAX_REMEMBERED) {
        send(
          message,
          failure(
            'expired',
            'Agent operation capacity reached; reconcile before starting a new session',
          ),
        )
        return true
      }
      const uncertainUndo =
        prior?.settled &&
        message.method === 'undo' &&
        (!prior.settled.ok
          ? prior.settled.code === 'indeterminate'
          : record(prior.settled.value) && prior.settled.value.status === 'indeterminate')
      if (prior && uncertainUndo) {
        // Only the explicitly safe reconciliation capability may be invoked again.
        // Clear settled synchronously so concurrent exact retries share this promise.
        delete prior.settled
        prior.result = start(message, true).then((reply) => {
          prior.settled = reply
          return reply
        })
      }
      let result = prior ? prior.result : start(message)
      if (key && !prior) {
        const entry: {
          fingerprint: string
          result: Promise<Reply<unknown>>
          settled?: Reply<unknown>
        } = { fingerprint: signature, result }
        entry.result = result.then((reply) => {
          entry.settled = reply
          return reply
        })
        remembered.set(key, entry)
        result = entry.result
      }
      active.set(message.requestId, message)
      void result.then((reply) => {
        if (!active.has(message.requestId)) return
        active.delete(message.requestId)
        send(message, reply)
      })
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      try {
        const surface = options.surface()
        void surface
          ?.setAccess({ generation: access.generation + 1, available: false })
          .catch(() => {})
      } catch {
        /* The editor is already unavailable. */
      }
      for (const request of active.values())
        send(
          request,
          failure(
            needsReconciliation(request.method) ? 'indeterminate' : 'disposed',
            'The editor agent endpoint was disposed',
          ),
        )
      active.clear()
      remembered.clear()
      mutationRequestIds.clear()
      runs.clear()
      canceled.clear()
    },
  }
}

/** Direct mounts retain the same validation, queue and cancellation semantics. */
export function createDirectAgentSurface(
  options: Pick<AgentRpcServerOptions, 'sessionId' | 'surface'>,
): AgentRpcClient {
  const server = createAgentRpcServer({
    ...options,
    send: (message) => {
      client.receive(message)
    },
  })
  const client = createAgentRpcClient({
    sessionId: options.sessionId,
    send: (message) => {
      server.receive(message)
    },
  })
  return {
    surface: client.surface,
    receive: client.receive,
    extend: client.extend,
    dispose() {
      server.dispose()
      client.dispose()
    },
  }
}
