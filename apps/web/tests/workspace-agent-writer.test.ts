// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import type { AgentWriterRequest } from '../src/agent-writer-rpc'
import type { ShellToEditor } from '../src/protocol'

const f = vi.hoisted(() => ({
  order: [] as string[],
  received: [] as unknown[],
  hostOptions: undefined as
    undefined | { getLang(): string; session(): unknown; onActivity(runId: string): void },
}))
vi.mock('@gladoffice/ai-web/agent-session', () => ({
  createAgentSession: () => ({
    snapshot: { status: 'idle', runId: null },
    subscribe: () => () => {},
    deactivate: vi.fn(async () => {
      f.order.push('session.deactivate')
    }),
    dispose: vi.fn(async () => {
      f.order.push('session.dispose')
    }),
  }),
}))
vi.mock('../src/agent-writer-host', () => ({
  createAgentWriterHost: (options: NonNullable<typeof f.hostOptions>) => {
    f.hostOptions = options
    return {
      receive: (message: unknown) => {
        f.received.push(message)
        return true
      },
      abandon: () => f.order.push('writer.abandon'),
      dispose: () => f.order.push('writer.dispose'),
    }
  },
}))
const { createWorkspaceAgentMount } = await import('../src/workspace-agent')

const write: AgentWriterRequest = {
  type: 'agent-writer-request',
  sessionId: 'tab-session',
  requestId: 'write-1',
  action: 'write',
  runId: 'run',
  spec: { plan: 'Plan' },
}

it('workspace routes writer messages and disposes the host before the channel', async () => {
  const sent: ShellToEditor[] = []
  let session: unknown
  const mount = createWorkspaceAgentMount({
    sessionId: 'tab-session',
    send: (message) => sent.push(structuredClone(message)),
    alive: () => true,
    sourceEpoch: () => 1,
    adopt: () => {
      throw new Error('unused')
    },
    changed: (value) => {
      session = value
      f.order.push(value ? 'changed' : 'changed:none')
    },
    launch: () => {},
    getLang: () => 'ja',
  })
  // Before the lazy session/writer load, a write fails closed without a provider.
  expect(mount.receive(write)).toBe(true)
  expect(sent).toEqual([
    {
      type: 'agent-writer-event',
      sessionId: 'tab-session',
      requestId: 'write-1',
      kind: 'result',
      result: { ok: false, error: 'Document writing is unavailable.' },
    },
  ])
  expect(mount.receive({ ...write, sessionId: 'foreign' })).toBe(true)
  expect(sent).toHaveLength(1)
  mount.receive({ type: 'agent-ready', sessionId: 'tab-session', available: true })
  await vi.waitFor(() => expect(session).toBeDefined())
  expect(f.hostOptions!.getLang()).toBe('ja')
  expect(f.hostOptions!.session()).toBe(session)
  expect(mount.receive({ ...write, requestId: 'write-2' })).toBe(true)
  expect(f.received).toEqual([{ ...write, requestId: 'write-2' }])
  mount.abandonWriter()
  await mount.deactivate()
  await mount.dispose()
  expect(f.order).toEqual([
    'changed',
    'writer.abandon',
    'writer.abandon',
    'session.deactivate',
    'writer.dispose',
    'session.dispose',
    'changed:none',
  ])
})

it('writer liveness extends only the pending write_document acknowledgement', async () => {
  const sent: ShellToEditor[] = []
  let session: unknown
  const mount = createWorkspaceAgentMount({
    sessionId: 'live-session',
    send: (message) => sent.push(structuredClone(message)),
    alive: () => true,
    sourceEpoch: () => 1,
    adopt: () => {
      throw new Error('unused')
    },
    changed: (value) => {
      session = value
    },
    launch: () => {},
  })
  mount.receive({ type: 'agent-ready', sessionId: 'live-session', available: true })
  await vi.waitFor(() => expect(session).toBeDefined())
  vi.useFakeTimers()
  try {
    const call = (operationId: string, name: string) =>
      mount.surface.execute({
        sessionId: 'live-session',
        requestId: `request-${operationId}`,
        runId: 'run',
        operationId,
        expected: { sessionId: 'live-session', sourceGeneration: 1, revision: 'r' },
        call: { id: operationId, name, input: {} },
      })
    const settled: string[] = []
    const write = call('write', 'write_document')
    void write.then(() => settled.push('write'))
    void call('edit', 'replace_blocks').then(() => settled.push('edit'))
    await vi.advanceTimersByTimeAsync(25_000)
    f.hostOptions!.onActivity('other-run')
    f.hostOptions!.onActivity('run')
    await vi.advanceTimersByTimeAsync(25_000)
    expect(settled).toEqual(['edit'])
    await vi.advanceTimersByTimeAsync(6_000)
    expect(await write).toMatchObject({ ok: false, code: 'indeterminate' })
  } finally {
    vi.useRealTimers()
    await mount.dispose()
  }
})

it('workspace mount exposes a remote edit queue only when the editor announces one', async () => {
  const sent: ShellToEditor[] = []
  const queues: unknown[] = []
  const options = (sessionId: string) => ({
    sessionId,
    send: (message: ShellToEditor) => sent.push(structuredClone(message)),
    alive: () => true,
    sourceEpoch: () => 1,
    adopt: () => {
      throw new Error('unused')
    },
    changed: () => {},
    launch: () => {},
  })
  const plain = createWorkspaceAgentMount(options('plain'))
  plain.receive({ type: 'agent-ready', sessionId: 'plain', available: true })
  expect(plain.editQueue).toBeUndefined()
  const mount = createWorkspaceAgentMount({
    ...options('docs'),
    changed: () => queues.push(mount.editQueue),
  })
  mount.receive({ type: 'agent-ready', sessionId: 'docs', available: true, queue: true })
  // The port exists before the session so the dock's model is created with it.
  expect(mount.editQueue).toBeDefined()
  await vi.waitFor(() => expect(queues).toHaveLength(1))
  expect(queues[0]).toBe(mount.editQueue)
  expect(
    mount.receive({
      type: 'agent-queue-event',
      sessionId: 'docs',
      kind: 'snapshot',
      snapshot: {
        items: [{ id: 'q1', summary: 'Intro', instruction: 'Shorten', live: true }],
        maxItems: 10,
        maxInstructionLength: 500,
      },
    }),
  ).toBe(true)
  expect(mount.editQueue!.snapshot.items).toHaveLength(1)
  const locating = mount.editQueue!.locate('q1')
  const request = sent.at(-1) as Extract<ShellToEditor, { type: 'agent-queue-request' }>
  expect(request).toMatchObject({
    type: 'agent-queue-request',
    sessionId: 'docs',
    action: 'locate',
  })
  mount.receive({
    type: 'agent-queue-event',
    sessionId: 'docs',
    kind: 'reply',
    requestId: request.requestId,
    ok: true,
  })
  await locating
  mount.releaseSelection('sel-1')
  expect(sent.at(-1)).toEqual({
    type: 'agent-selection-release',
    sessionId: 'docs',
    selectionId: 'sel-1',
  })
  // Disposal fails pending queue work instead of leaving it open.
  const clearing = mount.editQueue!.clear()
  await mount.dispose()
  await expect(clearing).rejects.toThrow()
  const count = sent.length
  mount.releaseSelection('sel-2')
  expect(sent).toHaveLength(count)
  await plain.dispose()
})

it('the dock track toggle follows the document and overrides it per tab; citations reach the editor', async () => {
  const sent: ShellToEditor[] = []
  const mount = createWorkspaceAgentMount({
    sessionId: 'docs',
    send: (message: ShellToEditor) => sent.push(structuredClone(message)),
    alive: () => true,
    sourceEpoch: () => 1,
    adopt: () => {
      throw new Error('unused')
    },
    changed: () => {},
    launch: () => {},
  })
  mount.receive({ type: 'agent-ready', sessionId: 'docs', available: true })
  expect(mount.track).toBeUndefined()
  // The editor reports its document mode; the port exists before the session.
  mount.receive({ type: 'agent-track', sessionId: 'docs', track: true, forced: false })
  const states: unknown[] = []
  mount.track!.subscribe((state) => states.push(state))
  mount.receive({ type: 'agent-track', sessionId: 'other', track: false, forced: false })
  mount.receive({
    type: 'agent-track',
    sessionId: 'docs',
    track: false,
    forced: true,
    x: 1,
  } as never)
  expect(states).toEqual([{ track: true, forced: false }])
  mount.track!.set(false)
  mount.track!.set(null)
  mount.navigate('docnav://block/2')
  expect(
    sent.filter(
      (message) => message.type.startsWith('agent-track') || message.type === 'agent-navigate',
    ),
  ).toEqual([
    { type: 'agent-track-set', sessionId: 'docs', track: false },
    { type: 'agent-track-set', sessionId: 'docs', track: null },
    { type: 'agent-navigate', sessionId: 'docs', href: 'docnav://block/2' },
  ])
  expect(sent.at(-1)).toEqual({ type: 'focus' })
  await mount.dispose()
  mount.navigate('docnav://block/3')
  mount.track!.set(true)
  expect(sent.at(-1)).toEqual({ type: 'focus' })
  expect(sent.filter((message) => message.type === 'agent-navigate')).toHaveLength(1)
})
