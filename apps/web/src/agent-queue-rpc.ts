// SPDX-License-Identifier: Apache-2.0
// The editor-owned batch edit queue across the tab channel
// (docs/spec/workspace-agent-host.md, Edit queue channel). Credential-free:
// only bounded rows, opaque editor handles and the batch's model instruction cross.
import type {
  AgentEditQueueBatch,
  AgentEditQueuePort,
  AgentEditQueueSnapshot,
} from '@gladoffice/platform'

export const QUEUE_MAX_ITEMS = 64
const ID_MAX = 256
const TEXT_MAX = 4096
const BATCH_TEXT_MAX = 100_000

type Envelope = { type: 'agent-queue-request'; sessionId: string; requestId: string }
/** Shell to editor. */
export type AgentQueueRequest =
  | (Envelope & { action: 'locate' | 'remove'; id: string })
  | (Envelope & { action: 'edit'; id: string; instruction: string })
  | (Envelope & { action: 'clear' | 'prepare' })
  | (Envelope & { action: 'consume' | 'release'; batchId: string })
/** Editor to shell. */
export type AgentQueueEvent =
  | {
      type: 'agent-queue-event'
      sessionId: string
      kind: 'snapshot'
      snapshot: AgentEditQueueSnapshot
    }
  | {
      type: 'agent-queue-event'
      sessionId: string
      kind: 'reply'
      requestId: string
      ok: boolean
      batch?: AgentEditQueueBatch | null
    }
/** Shell to editor: drop one captured selection the shell no longer holds. */
export type AgentSelectionRelease = {
  type: 'agent-selection-release'
  sessionId: string
  selectionId: string
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= ID_MAX
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max
const keys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key))
const count = (value: unknown, max: number) =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max
const ENVELOPE = ['type', 'sessionId', 'requestId', 'action']

export function isQueueRequest(value: unknown): value is AgentQueueRequest {
  if (
    !record(value) ||
    value.type !== 'agent-queue-request' ||
    !id(value.sessionId) ||
    !id(value.requestId)
  )
    return false
  switch (value.action) {
    case 'locate':
    case 'remove':
      return keys(value, [...ENVELOPE, 'id']) && id(value.id)
    case 'edit':
      return (
        keys(value, [...ENVELOPE, 'id', 'instruction']) &&
        id(value.id) &&
        text(value.instruction, TEXT_MAX) &&
        !!value.instruction.trim()
      )
    case 'clear':
    case 'prepare':
      return keys(value, ENVELOPE)
    case 'consume':
    case 'release':
      return keys(value, [...ENVELOPE, 'batchId']) && id(value.batchId)
    default:
      return false
  }
}
function validSnapshot(value: unknown): value is AgentEditQueueSnapshot {
  return (
    record(value) &&
    keys(value, ['items', 'maxItems', 'maxInstructionLength']) &&
    count(value.maxItems, QUEUE_MAX_ITEMS) &&
    count(value.maxInstructionLength, TEXT_MAX) &&
    Array.isArray(value.items) &&
    value.items.length <= QUEUE_MAX_ITEMS &&
    value.items.every(
      (item: unknown) =>
        record(item) &&
        keys(item, ['id', 'summary', 'instruction', 'live']) &&
        id(item.id) &&
        text(item.summary, TEXT_MAX) &&
        text(item.instruction, TEXT_MAX) &&
        typeof item.live === 'boolean',
    )
  )
}
function validBatch(value: unknown): value is AgentEditQueueBatch {
  return (
    record(value) &&
    keys(value, ['id', 'selectionId', 'instruction', 'displayText', 'itemIds']) &&
    id(value.id) &&
    id(value.selectionId) &&
    text(value.instruction, BATCH_TEXT_MAX) &&
    !!value.instruction.trim() &&
    text(value.displayText, BATCH_TEXT_MAX) &&
    Array.isArray(value.itemIds) &&
    value.itemIds.length <= QUEUE_MAX_ITEMS &&
    value.itemIds.every(id)
  )
}
export function isQueueEvent(value: unknown): value is AgentQueueEvent {
  if (!record(value) || value.type !== 'agent-queue-event' || !id(value.sessionId)) return false
  if (value.kind === 'snapshot')
    return keys(value, ['type', 'sessionId', 'kind', 'snapshot']) && validSnapshot(value.snapshot)
  return (
    value.kind === 'reply' &&
    keys(value, ['type', 'sessionId', 'kind', 'requestId', 'ok', 'batch']) &&
    id(value.requestId) &&
    typeof value.ok === 'boolean' &&
    (value.batch === undefined || value.batch === null || validBatch(value.batch))
  )
}
export function isSelectionRelease(value: unknown): value is AgentSelectionRelease {
  return (
    record(value) &&
    value.type === 'agent-selection-release' &&
    keys(value, ['type', 'sessionId', 'selectionId']) &&
    id(value.sessionId) &&
    id(value.selectionId)
  )
}

const EMPTY: AgentEditQueueSnapshot = { items: [], maxItems: 0, maxInstructionLength: 0 }
type Body =
  | { action: 'locate' | 'remove'; id: string }
  | { action: 'edit'; id: string; instruction: string }
  | { action: 'clear' | 'prepare' }
  | { action: 'consume' | 'release'; batchId: string }

/** Shell end: a panel queue port backed by the editor's queue in its frame. */
export function createRemoteEditQueue(options: {
  sessionId: string
  send(message: AgentQueueRequest): void
  timeoutMs?: number
}) {
  let snapshot = EMPTY
  let disposed = false
  const listeners = new Set<(snapshot: AgentEditQueueSnapshot) => void>()
  const pending = new Map<
    string,
    { settle(reply: { ok: boolean; batch?: AgentEditQueueBatch | null }): void }
  >()
  function call(body: Body): Promise<{ ok: boolean; batch?: AgentEditQueueBatch | null }> {
    if (disposed) return Promise.resolve({ ok: false })
    const requestId = globalThis.crypto.randomUUID()
    return new Promise((resolve) => {
      const timer = setTimeout(() => entry.settle({ ok: false }), options.timeoutMs ?? 30_000)
      const entry = {
        settle(reply: { ok: boolean; batch?: AgentEditQueueBatch | null }) {
          if (pending.get(requestId) !== entry) return
          pending.delete(requestId)
          clearTimeout(timer)
          resolve(reply)
        },
      }
      pending.set(requestId, entry)
      try {
        options.send({
          type: 'agent-queue-request',
          sessionId: options.sessionId,
          requestId,
          ...body,
        } as AgentQueueRequest)
      } catch {
        entry.settle({ ok: false })
      }
    })
  }
  const act = async (body: Body) => {
    if (!(await call(body)).ok) throw new Error('The queued edits could not be updated.')
  }
  const port: AgentEditQueuePort = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener) {
      if (disposed) return () => {}
      listeners.add(listener)
      listener(snapshot)
      return () => {
        listeners.delete(listener)
      }
    },
    locate: (id) => act({ action: 'locate', id }),
    editInstruction: (id, instruction) => act({ action: 'edit', id, instruction }),
    remove: (id) => act({ action: 'remove', id }),
    clear: () => act({ action: 'clear' }),
    async prepareBatch() {
      const reply = await call({ action: 'prepare' })
      return reply.ok && reply.batch ? reply.batch : null
    },
    consume: (batchId) => act({ action: 'consume', batchId }),
    releaseBatch: (batchId) => act({ action: 'release', batchId }),
  }
  return {
    port,
    receive(value: unknown): boolean {
      if (!record(value) || value.type !== 'agent-queue-event') return false
      if (disposed || value.sessionId !== options.sessionId || !isQueueEvent(value)) return true
      if (value.kind === 'reply') {
        pending
          .get(value.requestId)
          ?.settle({ ok: value.ok, ...(value.batch ? { batch: value.batch } : {}) })
        return true
      }
      snapshot = value.snapshot
      for (const listener of [...listeners]) {
        try {
          listener(snapshot)
        } catch {
          /* A failing view cannot block the channel. */
        }
      }
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      listeners.clear()
      for (const entry of [...pending.values()]) entry.settle({ ok: false })
    },
  }
}
export type RemoteEditQueue = ReturnType<typeof createRemoteEditQueue>

/** Editor end: serve shell requests and push the queue's rows when they change. */
export function createEditQueueServer(options: {
  sessionId: string
  queue(): AgentEditQueuePort | undefined
  send(message: AgentQueueEvent): void
}) {
  let disposed = false
  let unsubscribe: (() => void) | undefined
  let last = ''
  const post = (message: AgentQueueEvent) => {
    if (disposed) return
    try {
      options.send(message)
    } catch {
      /* The shell keeps its last rows; a later change resends. */
    }
  }
  const push = (value: AgentEditQueueSnapshot) => {
    const bounded: AgentEditQueueSnapshot = {
      items: value.items.slice(0, QUEUE_MAX_ITEMS).map((item) => ({
        id: item.id,
        summary: item.summary.slice(0, TEXT_MAX),
        instruction: item.instruction.slice(0, TEXT_MAX),
        live: item.live,
      })),
      maxItems: Math.min(value.maxItems, QUEUE_MAX_ITEMS),
      maxInstructionLength: Math.min(value.maxInstructionLength, TEXT_MAX),
    }
    if (!validSnapshot(bounded)) return
    const serialized = JSON.stringify(bounded)
    if (serialized === last) return
    last = serialized
    post({
      type: 'agent-queue-event',
      sessionId: options.sessionId,
      kind: 'snapshot',
      snapshot: bounded,
    })
  }
  async function run(port: AgentEditQueuePort, request: AgentQueueRequest) {
    switch (request.action) {
      case 'locate':
        return void (await port.locate(request.id))
      case 'edit':
        return void (await port.editInstruction(request.id, request.instruction))
      case 'remove':
        return void (await port.remove(request.id))
      case 'clear':
        return void (await port.clear())
      case 'consume':
        return void (await port.consume(request.batchId))
      case 'release':
        return void (await port.releaseBatch(request.batchId))
      case 'prepare': {
        const batch = await port.prepareBatch()
        if (!batch) return null
        const copy: AgentEditQueueBatch = {
          id: batch.id,
          selectionId: batch.selectionId,
          instruction: batch.instruction,
          displayText: batch.displayText,
          itemIds: [...batch.itemIds],
        }
        if (validBatch(copy)) return copy
        await port.releaseBatch(batch.id)
        throw new Error('The prepared batch exceeds the channel bounds.')
      }
    }
  }
  return {
    /** Subscribe once the editor is mounted; a no-op without a queue. */
    start() {
      if (disposed || unsubscribe) return
      const port = options.queue()
      if (port) unsubscribe = port.subscribe(push)
    },
    receive(value: unknown): boolean {
      if (!record(value) || value.type !== 'agent-queue-request') return false
      if (disposed || value.sessionId !== options.sessionId || !isQueueRequest(value)) return true
      const request = value
      const reply = (ok: boolean, batch?: AgentEditQueueBatch | null) =>
        post({
          type: 'agent-queue-event',
          sessionId: options.sessionId,
          kind: 'reply',
          requestId: request.requestId,
          ok,
          ...(batch !== undefined ? { batch } : {}),
        })
      const port = options.queue()
      if (!port) {
        reply(false)
        return true
      }
      void Promise.resolve()
        .then(() => run(port, request))
        .then(
          (batch) => reply(true, batch === undefined ? undefined : batch),
          () => reply(false),
        )
      return true
    },
    dispose() {
      if (disposed) return
      disposed = true
      unsubscribe?.()
      unsubscribe = undefined
    },
  }
}
