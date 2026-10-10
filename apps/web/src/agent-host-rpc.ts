// SPDX-License-Identifier: Apache-2.0
import type {
  AgentAttachmentFile,
  AgentAttachmentRequest,
  AgentHostPort,
  AgentLaunchRequest,
  AgentOutputReceipt,
  AgentOutputRequest,
  AgentOutputUndoCommit,
  AgentOutputUndoRequest,
  AgentOutputUndoReservation,
  AgentOutputUndoResult,
  Reply,
} from '@gladoffice/platform'

type Methods = {
  publishOutput: { request: AgentOutputRequest; value: AgentOutputReceipt }
  prepareOutputUndo: { request: AgentOutputUndoRequest; value: AgentOutputUndoReservation }
  undoOutputs: { request: AgentOutputUndoCommit; value: AgentOutputUndoResult }
  reserveOutputUndo: { request: AgentOutputUndoRequest; value: AgentOutputUndoReservation }
  releaseOutputUndo: { request: AgentOutputUndoCommit; value: boolean }
  readAttachment: { request: AgentAttachmentRequest; value: AgentAttachmentFile }
}
type Method = keyof Methods
export type AgentHostRequest = {
  [M in Method]: {
    type: 'agent-host-request'
    sessionId: string
    requestId: string
    method: M
    args: Methods[M]['request']
  }
}[Method]
export type AgentHostResponse = {
  [M in Method]: {
    type: 'agent-host-response'
    sessionId: string
    requestId: string
    method: M
    reply: Reply<Methods[M]['value']>
  }
}[Method]
export type AgentHostLaunch = {
  type: 'agent-host-launch'
  sessionId: string
  request: AgentLaunchRequest
}
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256
const keys = (value: Record<string, unknown>, allowed: string[]) =>
  Object.keys(value).every((key) => allowed.includes(key))
const stamp = (value: unknown) =>
  record(value) &&
  keys(value, ['sessionId', 'sourceGeneration', 'revision']) &&
  id(value.sessionId) &&
  Number.isSafeInteger(value.sourceGeneration) &&
  (value.sourceGeneration as number) >= 0 &&
  id(value.revision)
const failure = (
  code: 'invalid' | 'disposed' | 'indeterminate' | 'unsupported',
  message: string,
): Reply<never> => ({ ok: false, code, message })
const methods = [
  'publishOutput',
  'prepareOutputUndo',
  'undoOutputs',
  'reserveOutputUndo',
  'releaseOutputUndo',
  'readAttachment',
]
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
function request(value: unknown): value is AgentHostRequest {
  if (
    !record(value) ||
    !keys(value, ['type', 'sessionId', 'requestId', 'method', 'args']) ||
    value.type !== 'agent-host-request' ||
    !id(value.sessionId) ||
    !id(value.requestId) ||
    !methods.includes(value.method as string)
  )
    return false
  const args = value.args
  if (!record(args) || args.sessionId !== value.sessionId || args.requestId !== value.requestId)
    return false
  const base = ['sessionId', 'requestId']
  if (value.method === 'undoOutputs' || value.method === 'releaseOutputUndo')
    return keys(args, [...base, 'reservationId']) && id(args.reservationId)
  if (value.method === 'prepareOutputUndo' || value.method === 'reserveOutputUndo')
    return (
      keys(args, [...base, 'receiptIds']) &&
      Array.isArray(args.receiptIds) &&
      args.receiptIds.length > 0 &&
      args.receiptIds.length <= 128 &&
      args.receiptIds.every(id)
    )
  if (value.method === 'readAttachment')
    return (
      keys(args, [...base, 'runId', 'operationId', 'attachmentId', 'accept']) &&
      id(args.runId) &&
      id(args.operationId) &&
      id(args.attachmentId) &&
      Array.isArray(args.accept) &&
      args.accept.length > 0 &&
      args.accept.length <= 16 &&
      args.accept.every((entry) => typeof entry === 'string' && /^[a-z0-9]{1,8}$/.test(entry))
    )
  const file = args.file
  return (
    keys(args, [...base, 'runId', 'operationId', 'expected', 'accessGeneration', 'file']) &&
    id(args.runId) &&
    id(args.operationId) &&
    stamp(args.expected) &&
    (args.expected as Record<string, unknown>).sessionId === value.sessionId &&
    Number.isSafeInteger(args.accessGeneration) &&
    (args.accessGeneration as number) >= 0 &&
    record(file) &&
    keys(file, ['id', 'name', 'bytes', 'mimeType', 'lastModified']) &&
    id(file.id) &&
    typeof file.name === 'string' &&
    file.name.length > 0 &&
    file.name.length <= 1024 &&
    typeof file.mimeType === 'string' &&
    file.mimeType.length <= 256 &&
    typeof file.lastModified === 'number' &&
    Number.isFinite(file.lastModified) &&
    ArrayBuffer.isView(file.bytes) &&
    Object.prototype.toString.call(file.bytes) === '[object Uint8Array]' &&
    file.bytes.byteLength <= 64 * 1024 * 1024
  )
}
function replyValid(message: AgentHostRequest, reply: unknown): boolean {
  if (!record(reply)) return false
  if (reply.ok === false)
    return (
      keys(reply, ['ok', 'code', 'message']) &&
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
      typeof reply.message === 'string' &&
      reply.message.length <= 4096
    )
  if (message.method === 'releaseOutputUndo')
    return reply.ok === true && keys(reply, ['ok', 'value']) && typeof reply.value === 'boolean'
  if (reply.ok !== true || !keys(reply, ['ok', 'value']) || !record(reply.value)) return false
  const value = reply.value
  if (message.method === 'prepareOutputUndo' || message.method === 'reserveOutputUndo')
    return (
      keys(value, ['reservationId', 'receiptIds', 'locked']) &&
      (message.method === 'reserveOutputUndo'
        ? value.locked === true
        : value.locked === undefined) &&
      id(value.reservationId) &&
      JSON.stringify(value.receiptIds) === JSON.stringify(message.args.receiptIds)
    )
  if (message.method === 'readAttachment')
    return (
      keys(value, ['name', 'bytes']) &&
      typeof value.name === 'string' &&
      value.name.length > 0 &&
      value.name.length <= 1024 &&
      ArrayBuffer.isView(value.bytes) &&
      Object.prototype.toString.call(value.bytes) === '[object Uint8Array]' &&
      value.bytes.byteLength <= 64 * 1024 * 1024
    )
  if (message.method === 'undoOutputs')
    return (
      keys(value, ['status', 'undoneReceiptIds']) &&
      ['undone', 'already-undone', 'conflict', 'expired'].includes(value.status as string) &&
      Array.isArray(value.undoneReceiptIds) &&
      value.undoneReceiptIds.length <= 128 &&
      value.undoneReceiptIds.every(id)
    )
  return (
    keys(value, ['id', 'runId', 'operationId', 'summary', 'undo', 'kind', 'source', 'output']) &&
    id(value.id) &&
    value.runId === message.args.runId &&
    value.operationId === message.args.operationId &&
    value.kind === 'new-document' &&
    ['selective', 'tail-only'].includes(value.undo as string) &&
    typeof value.summary === 'string' &&
    value.summary.length <= 4096 &&
    stamp(value.source) &&
    stamp(value.output) &&
    JSON.stringify(value.source) === JSON.stringify(message.args.expected) &&
    (value.output as Record<string, unknown>).sessionId !== message.sessionId
  )
}
function sameRequest(a: AgentHostRequest, b: AgentHostRequest): boolean {
  if (a.method !== b.method || a.sessionId !== b.sessionId || a.requestId !== b.requestId)
    return false
  if (
    (a.method === 'prepareOutputUndo' || a.method === 'reserveOutputUndo') &&
    b.method === a.method
  )
    return JSON.stringify(a.args.receiptIds) === JSON.stringify(b.args.receiptIds)
  if ((a.method === 'undoOutputs' || a.method === 'releaseOutputUndo') && b.method === a.method)
    return a.args.reservationId === b.args.reservationId
  if (a.method === 'readAttachment' && b.method === 'readAttachment')
    return JSON.stringify(a.args) === JSON.stringify(b.args)
  if (a.method !== 'publishOutput' || b.method !== 'publishOutput') return false
  const metadata = ({ args }: Extract<AgentHostRequest, { method: 'publishOutput' }>) => [
    args.runId,
    args.operationId,
    args.accessGeneration,
    args.expected.sessionId,
    args.expected.sourceGeneration,
    args.expected.revision,
    args.file.id,
    args.file.name,
    args.file.mimeType,
    args.file.lastModified,
  ]
  return (
    JSON.stringify(metadata(a)) === JSON.stringify(metadata(b)) &&
    a.args.file.bytes.length === b.args.file.bytes.length &&
    a.args.file.bytes.every((byte, index) => byte === b.args.file.bytes[index])
  )
}

export function createAgentHostClient(options: {
  sessionId: string
  send(message: AgentHostRequest | AgentHostLaunch): void
  timeoutMs?: number
}) {
  let disposed = false
  const pending = new Map<
    string,
    {
      request: AgentHostRequest
      promise: Promise<Reply<unknown>>
      finish(reply: Reply<unknown>): void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  function call<M extends Method>(
    method: M,
    args: Methods[M]['request'],
  ): Promise<Reply<Methods[M]['value']>> {
    if (disposed) return Promise.resolve(failure('disposed', 'The agent host was disposed'))
    const message = {
      type: 'agent-host-request',
      sessionId: options.sessionId,
      requestId: args.requestId,
      method,
      args,
    } as AgentHostRequest
    if (!request(message)) return Promise.resolve(failure('invalid', 'Invalid host request'))
    const prior = pending.get(args.requestId)
    if (prior)
      return (
        sameRequest(prior.request, message)
          ? prior.promise.then((reply) => structuredClone(reply))
          : Promise.resolve(failure('invalid', 'Host request ID was reused with different data'))
      ) as Promise<Reply<Methods[M]['value']>>
    let finish!: (reply: Reply<unknown>) => void
    const promise = new Promise<Reply<unknown>>((resolve) => {
      finish = resolve
    })
    const timer = setTimeout(() => {
      pending.delete(args.requestId)
      finish(failure('indeterminate', 'Host acknowledgement was lost; reconcile before retrying'))
    }, options.timeoutMs ?? 30000)
    pending.set(args.requestId, { request: structuredClone(message), promise, finish, timer })
    try {
      options.send(structuredClone(message))
    } catch {
      clearTimeout(timer)
      pending.delete(args.requestId)
      finish(failure('indeterminate', 'Host delivery could not be established'))
    }
    return promise as Promise<Reply<Methods[M]['value']>>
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
    publishOutput: (args) => call('publishOutput', args),
    prepareOutputUndo: (args) => call('prepareOutputUndo', args),
    undoOutputs: (args) => call('undoOutputs', args),
    reserveOutputUndo: (args) => call('reserveOutputUndo', args),
    releaseOutputUndo: (args) => call('releaseOutputUndo', args),
    readAttachment: (args) => call('readAttachment', args),
  }
  return {
    host,
    receive(value: unknown): boolean {
      if (!record(value) || value.type !== 'agent-host-response') return false
      if (disposed || value.sessionId !== options.sessionId || !id(value.requestId)) return true
      const entry = pending.get(value.requestId)
      if (!entry) return true
      clearTimeout(entry.timer)
      pending.delete(value.requestId)
      entry.finish(
        value.method === entry.request.method &&
          keys(value, ['type', 'sessionId', 'requestId', 'method', 'reply']) &&
          replyValid(entry.request, value.reply)
          ? (value.reply as Reply<unknown>)
          : failure('indeterminate', 'Invalid host acknowledgement'),
      )
      return true
    },
    dispose() {
      disposed = true
      for (const entry of pending.values()) {
        clearTimeout(entry.timer)
        entry.finish(
          failure(
            entry.request.method === 'prepareOutputUndo' ? 'disposed' : 'indeterminate',
            'The host channel was disposed',
          ),
        )
      }
      pending.clear()
    },
  }
}
export function createAgentHostServer(options: {
  sessionId: string
  host: AgentHostPort
  send(message: AgentHostResponse): void
}) {
  let disposed = false
  return {
    receive(value: unknown): boolean {
      if (
        !record(value) ||
        !['agent-host-request', 'agent-host-launch'].includes(value.type as string)
      )
        return false
      if (disposed || value.sessionId !== options.sessionId) return true
      if (value.type === 'agent-host-launch') {
        if (
          keys(value, ['type', 'sessionId', 'request']) &&
          launch(value.request) &&
          value.request.sessionId === options.sessionId
        )
          options.host.requestAgent(value.request)
        return true
      }
      if (!request(value)) {
        if (id(value.requestId) && methods.includes(value.method as string))
          options.send({
            type: 'agent-host-response',
            sessionId: options.sessionId,
            requestId: value.requestId,
            method: value.method,
            reply: failure('invalid', 'Invalid host request'),
          } as AgentHostResponse)
        return true
      }
      const message = structuredClone(value)
      void (async () => {
        let reply: Reply<unknown>
        try {
          const operation = options.host[message.method] as
            ((args: unknown) => Promise<Reply<unknown>>) | undefined
          reply = operation
            ? await operation(message.args)
            : failure('unsupported', 'The host does not support this reservation method')
          if (!replyValid(message, reply)) reply = failure('indeterminate', 'Invalid host result')
        } catch {
          reply = failure('indeterminate', 'Host operation could not be acknowledged')
        }
        if (!disposed) {
          try {
            options.send({
              type: 'agent-host-response',
              sessionId: options.sessionId,
              requestId: message.requestId,
              method: message.method,
              reply,
            } as AgentHostResponse)
          } catch {
            /* The client preserves uncertainty. */
          }
        }
      })()
      return true
    },
    dispose() {
      disposed = true
    },
  }
}
