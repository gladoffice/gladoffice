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
