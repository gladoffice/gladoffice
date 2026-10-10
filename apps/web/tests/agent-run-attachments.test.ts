// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import type { AgentSurface, DocumentStamp, Reply, RunState } from '@gladoffice/platform'
import { createAgentOutputHost } from '../src/agent-output-host'
import { createAgentHostClient, createAgentHostServer } from '../src/agent-host-rpc'

const stamp: DocumentStamp = { sessionId: 'source', sourceGeneration: 1, revision: 'r1' }
const accept = ['xlsx', 'csv']
function fixture() {
  const access = { generation: 1, available: true }
  const ledger = (): RunState => ({ runId: 'run', status: 'active', current: stamp, receipts: [] })
  let finish!: (reply: Reply<never>) => void
  const surface = {
    inspect: vi.fn(),
    setAccess: vi.fn(async () => ({ ok: true, value: [] })),
    beginRun: vi.fn(async () => ({ ok: true, value: ledger() })),
    execute: vi.fn(() => new Promise((resolve) => (finish = resolve))),
    endRun: vi.fn(async () => ({ ok: true, value: { ...ledger(), status: 'finished' } })),
    queryRun: vi.fn(async () => ({ ok: true, value: ledger() })),
    undo: vi.fn(),
  } as unknown as AgentSurface
  const readAttachment = vi.fn(async (runId: string, id: string) => ({
    ok: true as const,
    value: { name: `${id}.csv`, bytes: new Uint8Array([1, 2, 3]) },
  }))
  const created = createAgentOutputHost({
    sessionId: 'source',
    surface,
    access: () => access,
    sourceEpoch: () => 0,
    alive: () => true,
    launch: vi.fn(),
    adopt: vi.fn(),
    readAttachment,
  })
  const request = (attachmentId = 'sheet-1', operationId = 'operation') => ({
    sessionId: 'source',
    requestId: `read-${attachmentId}-${operationId}`,
    runId: 'run',
    operationId,
    attachmentId,
    accept,
  })
  async function start() {
    await created.surface.beginRun({
      sessionId: 'source',
      requestId: 'begin',
      runId: 'run',
      contextId: 'context',
      expected: stamp,
      policyRevision: 1,
      accessGeneration: 1,
      attachmentIds: ['sheet-1', 'notes'],
    })
    void created.surface.execute({
      sessionId: 'source',
      requestId: 'execute',
      runId: 'run',
      operationId: 'operation',
      expected: stamp,
      call: { id: 'call', name: 'merge_attached_workbooks', input: {} },
    })
  }
  return { ...created, readAttachment, request, start, access, finish: () => finish }
}

it('the host reads a run attachment only during an executing operation of that run', async () => {
  const f = fixture()
  expect(await f.host.readAttachment!(f.request())).toMatchObject({ ok: false, code: 'forbidden' })
  await f.start()
  expect(await f.host.readAttachment!(f.request())).toEqual({
    ok: true,
    value: { name: 'sheet-1.csv', bytes: new Uint8Array([1, 2, 3]) },
  })
  expect(f.readAttachment).toHaveBeenCalledExactlyOnceWith('run', 'sheet-1', accept)
  // An attachment outside the run, another operation, or bad input is refused unread.
  expect(await f.host.readAttachment!(f.request('other'))).toMatchObject({ ok: false })
  expect(await f.host.readAttachment!(f.request('sheet-1', 'idle'))).toMatchObject({ ok: false })
  expect(
    await f.host.readAttachment!({ ...f.request(), accept: ['../x'] as string[] }),
  ).toMatchObject({ ok: false, code: 'invalid' })
  f.access.available = false
  expect(await f.host.readAttachment!(f.request())).toMatchObject({ ok: false })
  expect(f.readAttachment).toHaveBeenCalledOnce()
})

it('host RPC carries run attachment reads and copies the bytes', async () => {
  const f = fixture()
  await f.start()
  const server = createAgentHostServer({
    sessionId: 'source',
    host: f.host,
    send: (message) => client.receive(structuredClone(message)),
  })
  const client = createAgentHostClient({
    sessionId: 'source',
    send: (message) => server.receive(structuredClone(message)),
  })
  const reply = await client.host.readAttachment!(f.request())
  expect(reply).toEqual({
    ok: true,
    value: { name: 'sheet-1.csv', bytes: new Uint8Array([1, 2, 3]) },
  })
  expect(await client.host.readAttachment!({ ...f.request(), attachmentId: '' })).toMatchObject({
    ok: false,
    code: 'invalid',
  })
})
