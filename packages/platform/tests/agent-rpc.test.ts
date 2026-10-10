// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { MessageChannel } from 'node:worker_threads'
import {
  createAgentRpcClient,
  createAgentRpcServer,
  createDirectAgentSurface,
} from '../src/agent-rpc'
import type { AgentSurface, CallRequest, DocumentStamp, Reply, RunState } from '../src/agent'

const stamp: DocumentStamp = { sessionId: 'mount-a', sourceGeneration: 1, revision: 'r1' }
const run = (): RunState => ({ runId: 'run-a', status: 'active', current: stamp, receipts: [] })
function surface(): AgentSurface {
  return {
    inspect: vi.fn<AgentSurface['inspect']>(async () => ({
      ok: true,
      value: {
        contextId: 'context-a',
        stamp,
        manifest: {
          version: 1,
          domain: 'pdf',
          catalogRevision: 'v1',
          policyRevision: 1,
          tools: [],
          systemPrompt: 'Trusted prompt',
        },
        document: 'Untrusted document',
        selection: null,
      },
    })),
    setAccess: vi.fn<AgentSurface['setAccess']>(async () => ({ ok: true, value: [] })),
    beginRun: vi.fn<AgentSurface['beginRun']>(async () => ({ ok: true, value: run() })),
    execute: vi.fn<AgentSurface['execute']>(async (request) => ({
      ok: true,
      value: {
        execution: { output: 'Rotated', summary: 'Rotate', mutated: true },
        current: { ...stamp, revision: 'r2' },
        receipts: [
          {
            id: 'receipt-a',
            runId: request.runId,
            operationId: request.operationId,
            summary: 'Rotate',
            undo: 'tail-only',
            kind: 'source-edit',
            before: stamp,
            after: { ...stamp, revision: 'r2' },
          },
        ],
      },
    })),
    endRun: vi.fn<AgentSurface['endRun']>(async (request) => ({
      ok: true,
      value: { ...run(), status: request.outcome === 'canceled' ? 'canceled' : 'finished' },
    })),
    queryRun: vi.fn<AgentSurface['queryRun']>(async () => ({ ok: true, value: run() })),
    undo: vi.fn<AgentSurface['undo']>(async () => ({
      ok: true,
      value: { status: 'undone', undoneReceiptIds: ['receipt-a'], current: stamp },
    })),
  }
}
const call = (id = 'request-execute', operationId = 'operation-a'): CallRequest => ({
  requestId: id,
  sessionId: stamp.sessionId,
  runId: 'run-a',
  operationId,
  expected: stamp,
  call: { id: 'provider-call', name: 'pdf_pages_rotate', input: { pages: [1], quarterTurns: 1 } },
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
function pair(backend = surface(), timeoutMs = 1000) {
  const requests: unknown[] = [],
    replies: unknown[] = []
  const server = createAgentRpcServer({
    sessionId: stamp.sessionId,
    surface: () => backend,
    send: (message) => {
      replies.push(structuredClone(message))
      client.receive(structuredClone(message))
    },
  })
  const client = createAgentRpcClient({
    sessionId: stamp.sessionId,
    timeoutMs,
    send: (message) => {
      requests.push(structuredClone(message))
      server.receive(structuredClone(message))
    },
  })
  return { backend, client, server, requests, replies }
}
async function begin(client: ReturnType<typeof createAgentRpcClient>) {
  await client.surface.setAccess({ generation: 1, available: true })
  return client.surface.beginRun({
    requestId: 'begin-a',
    sessionId: stamp.sessionId,
    runId: 'run-a',
    contextId: 'context-a',
    expected: stamp,
    policyRevision: 1,
    accessGeneration: 1,
    attachmentIds: [],
  })
}
afterEach(() => vi.useRealTimers())

it('agent RPC roundtrips canonical context and authoritative mutation receipts', async () => {
  const { client, backend } = pair()
  expect(
    (await client.surface.inspect({ requestId: 'inspect-a', sessionId: stamp.sessionId })).ok,
  ).toBe(true)
  await begin(client)
  const result = await client.surface.execute(call())
  expect(result).toMatchObject({
    ok: true,
    value: { execution: { mutated: true }, receipts: [{ id: 'receipt-a' }] },
  })
  expect(backend.execute).toHaveBeenCalledTimes(1)
  expect(
    await client.surface.verifyResponse!({
      requestId: 'verify-a',
      sessionId: stamp.sessionId,
      runId: 'run-a',
      text: 'Done',
      executed: [],
    }),
  ).toMatchObject({ ok: false, code: 'unsupported' })
  client.dispose()
})

it('agent RPC rejects foreign and malformed authority arguments before invocation', async () => {
  const { client, backend, server, replies } = pair()
  await begin(client)
  expect(await client.surface.execute({ ...call(), sessionId: 'other-tab' })).toMatchObject({
    ok: false,
    code: 'stale',
  })
  expect(
    await client.surface.execute({ ...call(), expected: { ...stamp, sessionId: 'other-tab' } }),
  ).toMatchObject({ ok: false, code: 'invalid' })
  const before = replies.length
  server.receive({
    type: 'agent-request',
    sessionId: 'other-tab',
    requestId: 'foreign',
    method: 'execute',
    args: call(),
  })
  expect(replies).toHaveLength(before)
  server.receive({
    type: 'agent-request',
    sessionId: stamp.sessionId,
    requestId: 'bad',
    method: 'execute',
    args: { ...call('bad'), apiKey: 'private-sentinel' },
  })
  expect(replies.at(-1)).toMatchObject({ reply: { ok: false, code: 'invalid' } })
  expect(JSON.stringify(replies)).not.toContain('private-sentinel')
  expect(backend.execute).not.toHaveBeenCalled()
})

it('agent RPC replays an operation exactly once and rejects changed retry arguments', async () => {
  const { client, backend } = pair()
  await begin(client)
  const first = await client.surface.execute(call())
  expect(await client.surface.execute(call('retry-a'))).toEqual(first)
  const changed = call('retry-b')
  changed.call.input = { pages: [2], quarterTurns: 1 }
  expect(await client.surface.execute(changed)).toMatchObject({ ok: false, code: 'invalid' })
  expect(backend.execute).toHaveBeenCalledTimes(1)
})

it('agent RPC serializes mutations but canceled endRun bypasses the queue', async () => {
  const backend = surface(),
    held = deferred<Awaited<ReturnType<AgentSurface['execute']>>>()
  vi.mocked(backend.execute).mockImplementationOnce(() => held.promise)
  const { client } = pair(backend)
  await begin(client)
  const first = client.surface.execute(call())
  const second = client.surface.execute(call('second', 'operation-b'))
  await vi.waitFor(() => expect(backend.execute).toHaveBeenCalledTimes(1))
  const canceled = await client.surface.endRun({
    requestId: 'cancel',
    sessionId: stamp.sessionId,
    runId: 'run-a',
    outcome: 'canceled',
  })
  expect(canceled).toMatchObject({ ok: true, value: { status: 'canceled' } })
  expect(backend.endRun).toHaveBeenCalledTimes(1)
  held.resolve({ ok: false, code: 'aborted', message: 'Canceled before commit' })
  expect(await first).toMatchObject({ ok: false, code: 'aborted' })
  expect(await second).toMatchObject({ ok: false, code: 'aborted' })
  expect(backend.execute).toHaveBeenCalledTimes(1)
})

it('agent RPC rejects queued work after provider generation changes and ignores old access', async () => {
  const { client, backend } = pair()
  await begin(client)
  await client.surface.setAccess({ generation: 2, available: false })
  expect(await client.surface.setAccess({ generation: 2, available: true })).toMatchObject({
    ok: false,
    code: 'stale',
  })
  expect(await client.surface.setAccess({ generation: 1, available: true })).toMatchObject({
    ok: false,
    code: 'stale',
  })
  expect(await client.surface.execute(call())).toMatchObject({ ok: false, code: 'forbidden' })
  expect(backend.execute).not.toHaveBeenCalled()
  expect(
    (
      await client.surface.queryRun({
        requestId: 'query',
        sessionId: stamp.sessionId,
        runId: 'run-a',
      })
    ).ok,
  ).toBe(true)
  expect(
    (
      await client.surface.undo({
        requestId: 'undo',
        sessionId: stamp.sessionId,
        target: { runId: 'run-a' },
        expected: stamp,
      })
    ).ok,
  ).toBe(true)
})

it('agent RPC cancellation retains a receipt committed before acknowledgement', async () => {
  const backend = surface(),
    committed = await backend.execute(call())
  const held = deferred<Reply<RunState>>()
  vi.mocked(backend.endRun).mockImplementation(() => held.promise)
  const { client } = pair(backend)
  await begin(client)
  const result = await client.surface.execute(call())
  const cancel = client.surface.endRun({
    requestId: 'cancel',
    sessionId: stamp.sessionId,
    runId: 'run-a',
    outcome: 'canceled',
  })
  if (!committed.ok) throw new Error('Fixture commit failed')
  held.resolve({
    ok: true,
    value: { ...run(), status: 'canceled', receipts: committed.value.receipts },
  })
  expect(await cancel).toMatchObject({ ok: true, value: { receipts: [{ id: 'receipt-a' }] } })
  expect(result).toMatchObject({ ok: true, value: { execution: { mutated: true } } })
})

it('agent RPC marks an unacknowledged mutation indeterminate on timeout', async () => {
  vi.useFakeTimers()
  const client = createAgentRpcClient({ sessionId: stamp.sessionId, timeoutMs: 20, send: () => {} })
  const pending = client.surface.execute(call())
  await vi.advanceTimersByTimeAsync(21)
  expect(await pending).toMatchObject({ ok: false, code: 'indeterminate' })
  client.dispose()
})

it('agent RPC disposal settles pending work and ignores late replies', async () => {
  const sent: unknown[] = []
  const client = createAgentRpcClient({
    sessionId: stamp.sessionId,
    send: (message) => sent.push(message),
  })
  const pending = client.surface.execute(call())
  client.dispose()
  expect(await pending).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(
    await client.surface.inspect({ requestId: 'later', sessionId: stamp.sessionId }),
  ).toMatchObject({ ok: false, code: 'disposed' })
  expect(
    client.receive({
      type: 'agent-response',
      sessionId: stamp.sessionId,
      requestId: 'request-execute',
      method: 'execute',
      reply: { ok: true, value: {} },
    }),
  ).toBe(true)
  expect(sent).toHaveLength(1)
})

it('agent RPC sanitizes thrown errors and rejects oversized JSON arguments', async () => {
  const backend = surface()
  vi.mocked(backend.inspect).mockRejectedValue(new Error('private-sentinel'))
  const { client } = pair(backend)
  const error = await client.surface.inspect({ requestId: 'inspect', sessionId: stamp.sessionId })
  expect(error.ok).toBe(false)
  expect(JSON.stringify(error)).not.toContain('private-sentinel')
  await begin(client)
  const oversized = call()
  oversized.call.input = { text: 'a'.repeat(1024 * 1024 + 1) }
  expect(await client.surface.execute(oversized)).toMatchObject({ ok: false, code: 'invalid' })
  expect(backend.execute).not.toHaveBeenCalled()
})

it('direct agent surfaces use the same access guards and require no network', async () => {
  const backend = surface(),
    fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  try {
    const direct = createDirectAgentSurface({ sessionId: stamp.sessionId, surface: () => backend })
    expect(await direct.surface.execute(call())).toMatchObject({ ok: false, code: 'forbidden' })
    await begin(direct)
    expect(await direct.surface.execute(call())).toMatchObject({ ok: false, code: 'forbidden' })
    expect((await direct.surface.execute(call('authorized', 'operation-authorized'))).ok).toBe(true)
    direct.dispose()
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('agent RPC replays pending and completed undo acknowledgements after timeout', async () => {
  vi.useFakeTimers()
  const backend = surface()
  const held = deferred<Awaited<ReturnType<AgentSurface['undo']>>>()
  vi.mocked(backend.undo).mockImplementation(() => held.promise)
  const { client } = pair(backend, 20)
  const request = {
    requestId: 'undo-repeat',
    sessionId: stamp.sessionId,
    target: { receiptId: 'receipt-a' },
    expected: stamp,
  }
  const first = client.surface.undo(request)
  await vi.advanceTimersByTimeAsync(21)
  expect(await first).toMatchObject({ ok: false, code: 'indeterminate' })
  const pendingRetry = client.surface.undo(request)
  held.resolve({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: ['receipt-a'], current: stamp },
  })
  const result = await pendingRetry
  expect(result).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(await client.surface.undo(request)).toEqual(result)
  expect(backend.undo).toHaveBeenCalledTimes(1)
  expect(
    await client.surface.undo({ ...request, target: { receiptId: 'different' } }),
  ).toMatchObject({ ok: false, code: 'invalid' })
})

it('agent RPC rejects reused transport IDs even when the operation ID changes', async () => {
  const { client, backend } = pair()
  await begin(client)
  expect((await client.surface.execute(call())).ok).toBe(true)
  expect(
    await client.surface.execute(call('request-execute', 'different-operation')),
  ).toMatchObject({ ok: false, code: 'invalid' })
  expect(backend.execute).toHaveBeenCalledTimes(1)
})

it('agent RPC rejects replies bound to a foreign source session', async () => {
  const backend = surface()
  vi.mocked(backend.execute).mockResolvedValue({
    ok: true,
    value: {
      execution: { output: 'Wrong source', summary: 'Wrong', mutated: false },
      current: { ...stamp, sessionId: 'foreign-mount' },
      receipts: [],
    },
  })
  const { client } = pair(backend)
  await begin(client)
  expect(await client.surface.execute(call())).toMatchObject({ ok: false, code: 'indeterminate' })
})

it('agent RPC rejects excessive JSON nesting without invoking the editor', async () => {
  const { client, backend } = pair()
  await begin(client)
  let nested: Record<string, unknown> = {}
  for (let i = 0; i < 34; i++) nested = { value: nested }
  expect(
    await client.surface.execute({ ...call(), call: { ...call().call, input: nested } }),
  ).toMatchObject({ ok: false, code: 'invalid' })
  expect(backend.execute).not.toHaveBeenCalled()
})

it('agent RPC ignores foreign replies without settling the current request', async () => {
  vi.useFakeTimers()
  const client = createAgentRpcClient({ sessionId: stamp.sessionId, timeoutMs: 20, send: () => {} })
  const pending = client.surface.inspect({
    requestId: 'inspect-foreign',
    sessionId: stamp.sessionId,
  })
  client.receive({
    type: 'agent-response',
    sessionId: 'foreign',
    requestId: 'inspect-foreign',
    method: 'inspect',
    reply: { ok: false, code: 'invalid', message: 'Foreign' },
  })
  await vi.advanceTimersByTimeAsync(21)
  expect(await pending).toMatchObject({ ok: false, code: 'indeterminate' })
})

it('agent RPC roundtrips through a real structured-clone MessagePort', async () => {
  const { port1, port2 } = new MessageChannel()
  const server = createAgentRpcServer({
    sessionId: stamp.sessionId,
    surface,
    send: (message) => port2.postMessage(message),
  })
  const client = createAgentRpcClient({
    sessionId: stamp.sessionId,
    send: (message) => port1.postMessage(message),
  })
  port1.on('message', (message) => client.receive(message))
  port2.on('message', (message) => server.receive(message))
  try {
    expect(
      (await client.surface.inspect({ requestId: 'port-inspect', sessionId: stamp.sessionId })).ok,
    ).toBe(true)
    await begin(client)
    expect(await client.surface.execute(call())).toMatchObject({
      ok: true,
      value: { receipts: [{ id: 'receipt-a' }] },
    })
  } finally {
    server.dispose()
    client.dispose()
    port1.close()
    port2.close()
  }
})

it('agent RPC permits opaque revisions longer than authority IDs', async () => {
  const { client, backend } = pair()
  const longStamp = { ...stamp, revision: 'page:1,'.repeat(100) }
  vi.mocked(backend.inspect).mockResolvedValue({
    ok: true,
    value: {
      contextId: 'long-revision',
      stamp: longStamp,
      document: '',
      selection: null,
      manifest: {
        version: 1,
        domain: 'pdf',
        catalogRevision: 'v1',
        policyRevision: 0,
        tools: [],
        systemPrompt: '',
      },
    },
  })
  expect(
    await client.surface.inspect({ requestId: 'long-inspect', sessionId: stamp.sessionId }),
  ).toMatchObject({ ok: true, value: { stamp: longStamp } })
})

it('agent RPC cannot execute another operation after the run finishes', async () => {
  const { client, backend } = pair()
  await begin(client)
  expect(
    (
      await client.surface.endRun({
        requestId: 'finish',
        sessionId: stamp.sessionId,
        runId: 'run-a',
        outcome: 'finished',
      })
    ).ok,
  ).toBe(true)
  expect(await client.surface.execute(call())).toMatchObject({ ok: false, code: 'aborted' })
  expect(backend.execute).not.toHaveBeenCalled()
})

it('agent RPC rejects a mutation flag without an authoritative receipt', async () => {
  const backend = surface()
  vi.mocked(backend.execute).mockResolvedValue({
    ok: true,
    value: {
      execution: { output: 'Done', summary: 'Done', mutated: true },
      current: stamp,
      receipts: [],
    },
  })
  const { client } = pair(backend)
  await begin(client)
  expect(await client.surface.execute(call())).toMatchObject({ ok: false, code: 'indeterminate' })
})

it('agent RPC sanitizes failures while obtaining the editor surface', async () => {
  const responses: unknown[] = []
  const server = createAgentRpcServer({
    sessionId: stamp.sessionId,
    surface: () => {
      throw new Error('private-getter-sentinel')
    },
    send: (message) => responses.push(message),
  })
  server.receive({
    type: 'agent-request',
    sessionId: stamp.sessionId,
    requestId: 'inspect-getter',
    method: 'inspect',
    args: { requestId: 'inspect-getter', sessionId: stamp.sessionId },
  })
  await vi.waitFor(() => expect(responses).toHaveLength(1))
  expect(responses[0]).toMatchObject({ reply: { ok: false, code: 'invalid' } })
  expect(JSON.stringify(responses)).not.toContain('private-getter-sentinel')
})

it('agent RPC endpoint disposal revokes access and settles pending effects before ignoring late results', async () => {
  const backend = surface(),
    held = deferred<Awaited<ReturnType<AgentSurface['execute']>>>()
  vi.mocked(backend.execute).mockImplementation(() => held.promise)
  const { client, server, replies } = pair(backend)
  await begin(client)
  const pending = client.surface.execute(call())
  await vi.waitFor(() => expect(backend.execute).toHaveBeenCalledTimes(1))
  server.dispose()
  expect(backend.setAccess).toHaveBeenLastCalledWith({ generation: 2, available: false })
  expect(await pending).toMatchObject({ ok: false, code: 'indeterminate' })
  const count = replies.length
  held.resolve({ ok: false, code: 'aborted', message: 'Canceled' })
  await Promise.resolve()
  await Promise.resolve()
  expect(replies).toHaveLength(count)
  expect(
    await client.surface.queryRun({
      requestId: 'after-dispose',
      sessionId: stamp.sessionId,
      runId: 'run-a',
    }),
  ).toMatchObject({ ok: false, code: 'disposed' })
})

it.each(['beginRun', 'endRun', 'setAccess'] as const)(
  'agent RPC treats uncertain %s acknowledgement as indeterminate',
  async (method) => {
    const backend = surface()
    const { client } = pair(backend)
    await begin(client)
    vi.mocked(backend[method]).mockRejectedValue(new Error('private-control-sentinel'))
    const result =
      method === 'beginRun'
        ? await client.surface.beginRun({
            requestId: 'uncertain-begin',
            sessionId: stamp.sessionId,
            runId: 'run-b',
            contextId: 'context-a',
            expected: stamp,
            policyRevision: 1,
            accessGeneration: 1,
            attachmentIds: [],
          })
        : method === 'endRun'
          ? await client.surface.endRun({
              requestId: 'uncertain-end',
              sessionId: stamp.sessionId,
              runId: 'run-a',
              outcome: 'canceled',
            })
          : await client.surface.setAccess({ generation: 2, available: false })
    expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(JSON.stringify(result)).not.toContain('private-control-sentinel')
  },
)

it('agent RPC reconciles a settled inner undo uncertainty only through the explicit safe capability', async () => {
  const backend = surface()
  vi.mocked(backend.undo).mockResolvedValue({
    ok: false,
    code: 'indeterminate',
    message: 'Pending host acknowledgement',
  })
  const reconcileUndo = vi.fn(async () => ({
    ok: true as const,
    value: { status: 'undone' as const, undoneReceiptIds: ['receipt-a'], current: stamp },
  }))
  Object.assign(backend, { reconcileUndo })
  const { client } = pair(backend)
  const request = {
    requestId: 'inner-undo',
    sessionId: stamp.sessionId,
    expected: stamp,
    target: { receiptId: 'receipt-a' },
  }
  expect(await client.surface.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(await client.surface.undo(request)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(await client.surface.undo(request)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(backend.undo).toHaveBeenCalledTimes(1)
  expect(reconcileUndo).toHaveBeenCalledTimes(1)
  expect(reconcileUndo).toHaveBeenCalledWith(request)
  client.dispose()
})

it('agent RPC never re-executes ordinary undo when an adapter cannot safely reconcile', async () => {
  const backend = surface()
  vi.mocked(backend.undo).mockResolvedValue({
    ok: false,
    code: 'indeterminate',
    message: 'Pending host acknowledgement',
  })
  const { client } = pair(backend)
  const request = {
    requestId: 'unsafe-undo',
    sessionId: stamp.sessionId,
    expected: stamp,
    target: { receiptId: 'receipt-a' },
  }
  expect(await client.surface.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(await client.surface.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(backend.undo).toHaveBeenCalledTimes(1)
  client.dispose()
})

it('agent RPC coalesces pending safe undo reconciliation and validates the final receipt stamp', async () => {
  const backend = surface()
  vi.mocked(backend.undo).mockResolvedValue({
    ok: true,
    value: { status: 'indeterminate', undoneReceiptIds: [], current: stamp },
  })
  const pending =
    deferred<Reply<{ status: 'undone'; undoneReceiptIds: string[]; current: DocumentStamp }>>()
  const reconcileUndo = vi.fn(() => pending.promise)
  Object.assign(backend, { reconcileUndo })
  const { client, server, requests } = pair(backend)
  const request = {
    requestId: 'coalesced-undo',
    sessionId: stamp.sessionId,
    expected: stamp,
    target: { receiptId: 'receipt-a' },
  }
  await client.surface.undo(request)
  const result = client.surface.undo(request)
  await vi.waitFor(() => expect(reconcileUndo).toHaveBeenCalledTimes(1))
  server.receive(structuredClone(requests.at(-1)))
  pending.resolve({
    ok: true,
    value: {
      status: 'undone',
      undoneReceiptIds: ['receipt-a'],
      current: { ...stamp, sessionId: 'foreign' },
    },
  })
  expect(await result).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(reconcileUndo).toHaveBeenCalledTimes(1)
  expect(backend.undo).toHaveBeenCalledTimes(1)
  client.dispose()
})

it('agent RPC sanitizes a failed safe undo reconciliation without retrying the inverse', async () => {
  const backend = surface()
  vi.mocked(backend.undo).mockResolvedValue({
    ok: false,
    code: 'indeterminate',
    message: 'Pending acknowledgement',
  })
  const reconcileUndo = vi.fn(async () => {
    throw new Error('private-inner-undo-secret')
  })
  Object.assign(backend, { reconcileUndo })
  const { client } = pair(backend)
  const request = {
    requestId: 'failed-reconcile',
    sessionId: stamp.sessionId,
    expected: stamp,
    target: { receiptId: 'receipt-a' },
  }
  await client.surface.undo(request)
  const result = await client.surface.undo(request)
  expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(JSON.stringify(result)).not.toContain('private-inner-undo-secret')
  expect(backend.undo).toHaveBeenCalledTimes(1)
  client.dispose()
})

it('agent RPC extends only matching pending acknowledgements and still times out after liveness stops', async () => {
  vi.useFakeTimers()
  try {
    const sent: unknown[] = []
    const client = createAgentRpcClient({
      sessionId: 'mount-a',
      send: (message) => sent.push(message),
      timeoutMs: 1000,
    })
    const call = (operationId: string, name: string): CallRequest => ({
      sessionId: 'mount-a',
      requestId: `request-${operationId}`,
      runId: 'run-a',
      operationId,
      expected: stamp,
      call: { id: operationId, name, input: {} },
    })
    const writing = client.surface.execute(call('write', 'write_document'))
    const other = client.surface.execute(call('other', 'rotate'))
    const settled: string[] = []
    void writing.then(() => settled.push('write'))
    void other.then(() => settled.push('other'))
    const isWrite = (request: { method: string; args: unknown }) =>
      request.method === 'execute' && (request.args as CallRequest).call.name === 'write_document'
    await vi.advanceTimersByTimeAsync(900)
    expect(client.extend(isWrite)).toBe(1)
    await vi.advanceTimersByTimeAsync(900)
    expect(settled).toEqual(['other'])
    expect(
      client.extend(() => {
        throw new Error('broken predicate')
      }),
    ).toBe(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(await writing).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(sent).toHaveLength(2)
    client.dispose()
    expect(client.extend(() => true)).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
