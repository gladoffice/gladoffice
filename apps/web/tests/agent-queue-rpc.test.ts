// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentEditQueuePort, AgentEditQueueSnapshot } from '@gladoffice/platform'
import {
  createEditQueueServer,
  createRemoteEditQueue,
  isQueueEvent,
  isQueueRequest,
  type AgentQueueEvent,
  type AgentQueueRequest,
} from '../src/agent-queue-rpc'

function editorQueue(items = [{ id: 'q1', summary: 'Intro', instruction: 'Shorten', live: true }]) {
  let snapshot: AgentEditQueueSnapshot = { items, maxItems: 10, maxInstructionLength: 500 }
  const listeners = new Set<(value: AgentEditQueueSnapshot) => void>()
  const port = {
    get snapshot() {
      return snapshot
    },
    subscribe: vi.fn((listener: (value: AgentEditQueueSnapshot) => void) => {
      listeners.add(listener)
      listener(snapshot)
      return () => listeners.delete(listener)
    }),
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    prepareBatch: vi.fn(async () => ({
      id: 'batch-1',
      selectionId: 'batch-1',
      instruction: 'Edit these passages bottom-up.',
      displayText: 'Queued edits: 1',
      itemIds: ['q1'],
    })),
    consume: vi.fn(),
    releaseBatch: vi.fn(),
  } satisfies AgentEditQueuePort
  return {
    port,
    set(next: Partial<AgentEditQueueSnapshot>) {
      snapshot = { ...snapshot, ...next }
      for (const listener of listeners) listener(snapshot)
    },
    listeners,
  }
}

/** Connect a remote port and an editor server through a synchronous fake channel. */
function connect(queue: AgentEditQueuePort | undefined, sessionId = 's1') {
  const toEditor: unknown[] = []
  const toShell: unknown[] = []
  // Each end posts to the other only after both exist.
  const server = createEditQueueServer({
    sessionId,
    queue: () => queue,
    send(message) {
      toShell.push(message)
      remote.receive(structuredClone(message))
    },
  })
  const remote = createRemoteEditQueue({
    sessionId,
    timeoutMs: 1000,
    send(message) {
      toEditor.push(message)
      server.receive(structuredClone(message))
    },
  })
  return { remote, server, toEditor, toShell }
}
afterEach(() => vi.useRealTimers())

describe('edit queue channel', () => {
  it('queue channel validates shapes and scopes requests by session', async () => {
    const editor = editorQueue()
    const { remote, server } = connect(editor.port)
    server.start()
    expect(remote.port.snapshot.items).toEqual(editor.port.snapshot.items)
    await remote.port.locate('q1')
    await remote.port.editInstruction('q1', 'Make it formal')
    await remote.port.remove('q1')
    await remote.port.clear()
    expect(editor.port.locate).toHaveBeenCalledWith('q1')
    expect(editor.port.editInstruction).toHaveBeenCalledWith('q1', 'Make it formal')
    expect(editor.port.remove).toHaveBeenCalledWith('q1')
    expect(editor.port.clear).toHaveBeenCalledOnce()
    const batch = await remote.port.prepareBatch()
    expect(batch).toEqual({
      id: 'batch-1',
      selectionId: 'batch-1',
      instruction: 'Edit these passages bottom-up.',
      displayText: 'Queued edits: 1',
      itemIds: ['q1'],
    })
    await remote.port.consume('batch-1')
    await remote.port.releaseBatch('batch-1')
    expect(editor.port.consume).toHaveBeenCalledWith('batch-1')
    expect(editor.port.releaseBatch).toHaveBeenCalledWith('batch-1')

    // A foreign session, unknown field or malformed action never reaches the editor.
    const valid: AgentQueueRequest = {
      type: 'agent-queue-request',
      sessionId: 's1',
      requestId: 'r1',
      action: 'locate',
      id: 'q1',
    }
    expect(isQueueRequest(valid)).toBe(true)
    expect(isQueueRequest({ ...valid, extra: true })).toBe(false)
    expect(isQueueRequest({ ...valid, action: 'eval' })).toBe(false)
    expect(isQueueRequest({ ...valid, id: 'x'.repeat(300) })).toBe(false)
    expect(
      isQueueRequest({ ...valid, action: 'edit', instruction: 'x'.repeat(5000) } as unknown),
    ).toBe(false)
    editor.port.locate.mockClear()
    expect(server.receive({ ...valid, sessionId: 'other' })).toBe(true)
    expect(server.receive({ ...valid, extra: 1 })).toBe(true)
    expect(editor.port.locate).not.toHaveBeenCalled()
    expect(server.receive({ type: 'something-else' })).toBe(false)
    // Snapshots are bounded and typed.
    const snapshot: AgentQueueEvent = {
      type: 'agent-queue-event',
      sessionId: 's1',
      kind: 'snapshot',
      snapshot: { items: [], maxItems: 10, maxInstructionLength: 500 },
    }
    expect(isQueueEvent(snapshot)).toBe(true)
    expect(
      isQueueEvent({
        ...snapshot,
        snapshot: {
          ...snapshot.snapshot,
          items: Array.from({ length: 65 }, (_, i) => ({
            id: `q${i}`,
            summary: 's',
            instruction: 'i',
            live: true,
          })),
        },
      }),
    ).toBe(false)
    expect(isQueueEvent({ ...snapshot, apiKey: 'x' })).toBe(false)
    remote.receive({ ...snapshot, sessionId: 'other', snapshot: { ...snapshot.snapshot } })
    expect(remote.port.snapshot.items).toHaveLength(1)
  })

  it('queue snapshots are pushed live and not repeated', () => {
    const editor = editorQueue()
    const { remote, server, toShell } = connect(editor.port)
    const seen = vi.fn()
    remote.port.subscribe(seen)
    expect(seen).toHaveBeenLastCalledWith({ items: [], maxItems: 0, maxInstructionLength: 0 })
    server.start()
    expect(seen).toHaveBeenCalledTimes(2)
    // An editor transaction that leaves the rows unchanged is not resent.
    editor.set({})
    editor.set({})
    expect(toShell).toHaveLength(1)
    editor.set({
      items: [
        { id: 'q1', summary: 'Intro', instruction: 'Shorten', live: true },
        { id: 'q2', summary: 'x'.repeat(9000), instruction: 'Expand', live: false },
      ],
    })
    expect(toShell).toHaveLength(2)
    const latest = seen.mock.lastCall![0] as AgentEditQueueSnapshot
    expect(latest.items.map((item) => item.id)).toEqual(['q1', 'q2'])
    // Long editor excerpts are shortened, never rejected.
    expect(latest.items[1]!.summary.length).toBeLessThanOrEqual(4096)
    server.dispose()
    expect(editor.listeners.size).toBe(0)
  })

  it('remote queue requests fail on timeout and disposal', async () => {
    vi.useFakeTimers()
    const sent: AgentQueueRequest[] = []
    const remote = createRemoteEditQueue({
      sessionId: 's1',
      timeoutMs: 1000,
      send: (message) => sent.push(message),
    })
    const locating = remote.port.locate('q1')
    const preparing = remote.port.prepareBatch()
    vi.advanceTimersByTime(1001)
    await expect(locating).rejects.toThrow()
    expect(await preparing).toBeNull()
    const removing = remote.port.remove('q1')
    const prepared = remote.port.prepareBatch()
    remote.dispose()
    await expect(removing).rejects.toThrow()
    expect(await prepared).toBeNull()
    await expect(remote.port.clear()).rejects.toThrow()
    expect(sent).toHaveLength(4)
    // A late reply after disposal is ignored.
    remote.receive({
      type: 'agent-queue-event',
      sessionId: 's1',
      kind: 'reply',
      requestId: sent[0]!.requestId,
      ok: true,
    })
    // A missing editor queue answers every request with a failure.
    vi.useRealTimers()
    const { remote: other } = connect(undefined)
    await expect(other.port.locate('q1')).rejects.toThrow()
    expect(await other.port.prepareBatch()).toBeNull()
  })
})
