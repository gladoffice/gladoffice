// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentHostPort, AgentOutputRequest } from '@gladoffice/platform'
import {
  createAgentHostClient,
  createAgentHostServer,
  type AgentHostRequest,
  type AgentHostResponse,
} from '../src/agent-host-rpc'
const request: AgentOutputRequest = {
  requestId: 'request',
  sessionId: 'source',
  runId: 'run',
  operationId: 'operation',
  expected: { sessionId: 'source', sourceGeneration: 1, revision: 'r1' },
  accessGeneration: 2,
  file: {
    id: 'file',
    name: 'output.txt',
    bytes: new Uint8Array([1, 2]),
    mimeType: 'text/plain',
    lastModified: 1,
  },
}
function fixture(drop = false) {
  const replies: AgentHostResponse[] = []
  const host: AgentHostPort = {
    requestAgent: vi.fn(),
    publishOutput: vi.fn<AgentHostPort['publishOutput']>(async (input) => ({
      ok: true,
      value: {
        id: 'receipt',
        runId: input.runId,
        operationId: input.operationId,
        kind: 'new-document',
        undo: 'selective',
        summary: 'Output',
        source: input.expected,
        output: { sessionId: 'output', sourceGeneration: 0, revision: 'adopted:0' },
      },
    })),
    prepareOutputUndo: vi.fn<AgentHostPort['prepareOutputUndo']>(async (input) => ({
      ok: true,
      value: { reservationId: 'reservation', receiptIds: input.receiptIds },
    })),
    undoOutputs: vi.fn<AgentHostPort['undoOutputs']>(async () => ({
      ok: true,
      value: { status: 'undone', undoneReceiptIds: ['receipt'] },
    })),
  }
  const server = createAgentHostServer({
    sessionId: 'source',
    host,
    send: (message) => {
      replies.push(message)
      if (!drop) client.receive(message)
    },
  })
  const client = createAgentHostClient({
    sessionId: 'source',
    timeoutMs: 10,
    send: (message) => {
      server.receive(message)
    },
  })
  return { host, server, client, replies }
}
afterEach(() => vi.useRealTimers())
it('iframe host transport roundtrips copied output bytes and acknowledged undo', async () => {
  const f = fixture()
  const result = await f.client.host.publishOutput(request)
  expect(result).toMatchObject({
    ok: true,
    value: { id: 'receipt', output: { sessionId: 'output' } },
  })
  expect(request.file.bytes.byteLength).toBe(2)
  expect((f.host.publishOutput as ReturnType<typeof vi.fn>).mock.calls[0][0].file.bytes).not.toBe(
    request.file.bytes,
  )
  const prepare = await f.client.host.prepareOutputUndo({
    sessionId: 'source',
    requestId: 'prepare',
    receiptIds: ['receipt'],
  })
  expect(prepare).toMatchObject({ ok: true, value: { reservationId: 'reservation' } })
  expect(
    await f.client.host.undoOutputs({
      sessionId: 'source',
      requestId: 'undo',
      reservationId: 'reservation',
    }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } })
})
it('iframe host transport rejects foreign sessions malformed authority and secret fields', async () => {
  const f = fixture()
  const message: AgentHostRequest = {
    type: 'agent-host-request',
    sessionId: 'source',
    requestId: request.requestId,
    method: 'publishOutput',
    args: request,
  }
  f.server.receive({ ...message, sessionId: 'foreign' })
  f.server.receive({ ...message, args: { ...request, apiKey: 'never-wire-a-key' } })
  f.server.receive({
    ...message,
    args: { ...request, expected: { ...request.expected, sessionId: 'foreign' } },
  })
  expect(f.host.publishOutput).not.toHaveBeenCalled()
  expect(f.replies).toHaveLength(2)
  expect(f.replies.every((entry) => !entry.reply.ok)).toBe(true)
  f.client.host.requestAgent({
    sessionId: 'source',
    requestId: 'launch',
    intent: 'compose',
    selectionId: 'selection',
  })
  expect(f.host.requestAgent).toHaveBeenCalledOnce()
})
it('iframe host transport keeps a lost mutation acknowledgement indeterminate and ignores late foreign replies', async () => {
  vi.useFakeTimers()
  const f = fixture(true)
  const pending = f.client.host.publishOutput(request)
  await vi.advanceTimersByTimeAsync(11)
  expect(await pending).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(f.client.receive(f.replies[0])).toBe(true)
  const next = f.client.host.publishOutput({ ...request, requestId: 'retry' })
  await Promise.resolve()
  await Promise.resolve()
  f.client.receive({ ...f.replies.at(-1)!, sessionId: 'foreign' })
  f.client.dispose()
  expect(await next).toMatchObject({ ok: false, code: 'indeterminate' })
})

it('iframe host transport coalesces an exact pending replay and rejects changed retry data', async () => {
  const f = fixture(true)
  const first = f.client.host.publishOutput(request)
  const replay = f.client.host.publishOutput(structuredClone(request))
  expect(
    await f.client.host.publishOutput({
      ...request,
      file: { ...request.file, name: 'different.txt' },
    }),
  ).toMatchObject({ ok: false, code: 'invalid' })
  await Promise.resolve()
  await Promise.resolve()
  f.client.receive(f.replies[0])
  expect(await first).toMatchObject({ ok: true })
  expect(await replay).toEqual(await first)
  expect(f.host.publishOutput).toHaveBeenCalledOnce()
})
it('host RPC accepts instruction launches and rejects unknown fields', () => {
  const f = fixture()
  const send = {
    sessionId: 'source',
    requestId: 'send-now',
    intent: 'send' as const,
    selectionId: 'selection',
    instruction: 'Make it formal',
  }
  f.client.host.requestAgent(send)
  expect(f.host.requestAgent).toHaveBeenCalledWith(send)
  for (const bad of [
    { ...send, requestId: 'extra', extra: true },
    { ...send, requestId: 'long', instruction: 'x'.repeat(4097) },
    { ...send, requestId: 'blank', instruction: ' ' },
    { ...send, requestId: 'number', instruction: 4 },
    { ...send, requestId: 'intent', intent: 'run' },
  ])
    f.server.receive({ type: 'agent-host-launch', sessionId: 'source', request: bad })
  expect(f.host.requestAgent).toHaveBeenCalledOnce()
})
