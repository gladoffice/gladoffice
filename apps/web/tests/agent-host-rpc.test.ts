// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentAttachmentRequest, AgentHostPort } from '@gladoffice/platform'
import {
  createAgentHostClient,
  createAgentHostServer,
  type AgentHostResponse,
} from '../src/agent-host-rpc'
function fixture(drop = false) {
  const replies: AgentHostResponse[] = []
  const bytes = new Uint8Array([1, 2, 3])
  const host: AgentHostPort = {
    requestAgent: vi.fn(),
    readAttachment: vi.fn(async (request: AgentAttachmentRequest) =>
      request.attachmentId === 'sheet'
        ? { ok: true as const, value: { name: 'sheet.csv', bytes } }
        : { ok: false as const, code: 'unsupported' as const, message: 'not accepted' },
    ),
  }
  const server = createAgentHostServer({
    sessionId: 'source',
    host,
    send: (message) => {
      replies.push(message)
      if (!drop) client.receive(structuredClone(message))
    },
  })
  const client = createAgentHostClient({
    sessionId: 'source',
    timeoutMs: 50,
    send: (message) => {
      server.receive(structuredClone(message))
    },
  })
  return { host, server, client, replies, bytes }
}
afterEach(() => vi.useRealTimers())

it('host RPC carries run attachment reads and copies the bytes', async () => {
  const f = fixture()
  const reply = await f.client.host.readAttachment!({
    runId: 'run',
    attachmentId: 'sheet',
    accept: ['csv'],
  })
  expect(reply).toEqual({
    ok: true,
    value: { name: 'sheet.csv', bytes: new Uint8Array([1, 2, 3]) },
  })
  if (reply.ok) expect(reply.value.bytes).not.toBe(f.bytes)
  expect(
    await f.client.host.readAttachment!({ runId: 'run', attachmentId: 'notes', accept: ['csv'] }),
  ).toMatchObject({ ok: false, code: 'unsupported' })
  // Malformed requests are refused before reaching the shell.
  expect(
    await f.client.host.readAttachment!({ runId: 'run', attachmentId: 'sheet', accept: ['../x'] }),
  ).toMatchObject({ ok: false, code: 'invalid' })
  expect(f.host.readAttachment).toHaveBeenCalledTimes(2)
})

it('host RPC ignores foreign sessions and times out a lost reply', async () => {
  const f = fixture(true)
  expect(f.server.receive({ type: 'agent-host-request', sessionId: 'other', requestId: 'x' })).toBe(
    true,
  )
  expect(f.host.readAttachment).not.toHaveBeenCalled()
  const reply = await f.client.host.readAttachment!({
    runId: 'run',
    attachmentId: 'sheet',
    accept: ['csv'],
  })
  expect(reply).toMatchObject({ ok: false, code: 'timeout' })
  f.client.dispose()
  expect(
    await f.client.host.readAttachment!({ runId: 'run', attachmentId: 'sheet', accept: ['csv'] }),
  ).toMatchObject({ ok: false, code: 'disposed' })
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
