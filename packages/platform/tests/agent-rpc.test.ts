// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createAgentRpcClient,
  createAgentRpcServer,
  type AgentRpcRequest,
  type AgentRpcResponse,
} from '../src/agent-rpc'
import type { AgentContext, AgentSurface, EditorControlPort, Reply } from '../src/agent'

const context: AgentContext = {
  manifest: { domain: 'text', tools: [], systemPrompt: 'Edit text.' },
  document: 'Hello',
  selection: { id: 'selection-1', summary: 'Hello' },
}
function backend(overrides: Partial<AgentSurface> = {}): AgentSurface {
  return {
    inspect: async () => ({ ok: true, value: context }),
    beginRun: async () => ({ ok: true, value: null }),
    execute: async ({ call }) => ({
      ok: true,
      value: { output: `ran ${call.name}`, mutated: true, summary: 'Edited' },
    }),
    endRun: async () => ({ ok: true, value: null }),
    undoRun: async () => ({ ok: true, value: 'undone' }),
    ...overrides,
  }
}
/** A client and server joined like the two ends of a tab's MessagePort. */
function pair(surface: AgentSurface | undefined, timeoutMs?: number) {
  const requests: AgentRpcRequest[] = []
  const server = createAgentRpcServer({
    sessionId: 'mount-a',
    surface: () => surface,
    send: (message) => queueMicrotask(() => client.receive(message)),
  })
  const client = createAgentRpcClient({
    sessionId: 'mount-a',
    ...(timeoutMs ? { timeoutMs } : {}),
    send: (message) => {
      requests.push(message)
      queueMicrotask(() => server.receive(message))
    },
  })
  return { client, server, requests }
}
afterEach(() => vi.useRealTimers())

describe('agent RPC', () => {
  it('agent RPC round-trips context, tool calls and run undo', async () => {
    const { client, requests } = pair(backend())
    expect(await client.surface.inspect({})).toEqual({ ok: true, value: context })
    expect(await client.surface.beginRun({ runId: 'run-1', attachmentIds: [] })).toEqual({
      ok: true,
      value: null,
    })
    const executed = await client.surface.execute({
      runId: 'run-1',
      call: { id: 'call-1', name: 'text_apply', input: { ops: [] } },
    })
    expect(executed).toEqual({
      ok: true,
      value: { output: 'ran text_apply', mutated: true, summary: 'Edited' },
    })
    expect(await client.surface.endRun({ runId: 'run-1' })).toEqual({ ok: true, value: null })
    expect(await client.surface.undoRun({ runId: 'run-1' })).toEqual({ ok: true, value: 'undone' })
    expect(requests.map((request) => request.method)).toEqual([
      'inspect',
      'beginRun',
      'execute',
      'endRun',
      'undoRun',
    ])
    expect(new Set(requests.map((request) => request.requestId)).size).toBe(5)
  })

  it('agent RPC ignores foreign sessions and rejects malformed requests', async () => {
    const replies: AgentRpcResponse[] = []
    const inspect = vi.fn(async () => ({ ok: true as const, value: context }))
    const server = createAgentRpcServer({
      sessionId: 'mount-a',
      surface: () => backend({ inspect }),
      send: (message) => replies.push(message),
    })
    expect(server.receive({ type: 'something-else' })).toBe(false)
    expect(
      server.receive({
        type: 'agent-request',
        sessionId: 'mount-b',
        requestId: 'r1',
        method: 'inspect',
        args: {},
      }),
    ).toBe(true)
    server.receive({
      type: 'agent-request',
      sessionId: 'mount-a',
      requestId: 'r2',
      method: 'saveFile',
      args: {},
    })
    server.receive({
      type: 'agent-request',
      sessionId: 'mount-a',
      requestId: 'r3',
      method: 'inspect',
      args: { big: 'x'.repeat(1024 * 1024 + 1) },
    })
    await new Promise((resolve) => setTimeout(resolve))
    expect(inspect).not.toHaveBeenCalled()
    expect(replies.map((reply) => [reply.requestId, reply.reply.ok])).toEqual([
      ['r2', false],
      ['r3', false],
    ])
    const client = createAgentRpcClient({ sessionId: 'mount-a', send: () => {} })
    expect(client.receive({ type: 'agent-response', sessionId: 'mount-b', requestId: 'x' })).toBe(
      true,
    )
    expect(await client.surface.inspect(new Map() as never)).toMatchObject({
      ok: false,
      code: 'invalid',
    })
  })

  it('agent RPC carries tool images and refuses a tool reply over the reply limit', async () => {
    const image = { base64: 'A'.repeat(2 * 1024 * 1024), mime: 'image/png' }
    const { client } = pair(
      backend({
        execute: async ({ call }) => ({
          ok: true,
          value: {
            output: 'rendered',
            summary: 'Rendered',
            images: call.name === 'render' ? [image] : Array.from({ length: 7 }, () => image),
          },
        }),
      }),
    )
    const call = (name: string) =>
      client.surface.execute({ runId: 'run-1', call: { id: 'c', name, input: {} } })
    expect(await call('render')).toEqual({
      ok: true,
      value: { output: 'rendered', summary: 'Rendered', images: [image] },
    })
    // 14 MiB of pictures: over MAX_REPLY_BYTES, refused before it crosses
    expect(await call('huge')).toEqual({
      ok: false,
      code: 'invalid',
      message: 'The editor reply is too large.',
    })
    // the bound is the tool call's: other replies (an export's bytes) keep their own
    const big = pair(
      backend({
        inspect: async () => ({
          ok: true,
          value: { ...context, document: 'x'.repeat(13 * 1024 * 1024) },
        }),
      }),
    )
    expect(await big.client.surface.inspect({})).toMatchObject({ ok: true })
  })

  it('agent RPC answers a thrown editor error with a generic message', async () => {
    const { client } = pair(
      backend({
        execute: async () => {
          throw new Error('secret stack detail sk-test-key')
        },
      }),
    )
    const reply = await client.surface.execute({
      runId: 'run-1',
      call: { id: 'c', name: 'x', input: {} },
    })
    expect(reply).toEqual({
      ok: false,
      code: 'invalid',
      message: 'The editor could not complete the request.',
    })
    const missing = pair(undefined)
    expect(await missing.client.surface.inspect({})).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
  })

  it('agent RPC times out a request the editor never answers', async () => {
    vi.useFakeTimers()
    const client = createAgentRpcClient({ sessionId: 'mount-a', send: () => {}, timeoutMs: 1000 })
    const reply = client.surface.inspect({})
    await vi.advanceTimersByTimeAsync(1000)
    expect(await reply).toEqual({
      ok: false,
      code: 'timeout',
      message: 'The editor did not respond.',
    })
  })

  it('agent RPC extend keeps a long tool call alive and still times out after activity stops', async () => {
    vi.useFakeTimers()
    const client = createAgentRpcClient({ sessionId: 'mount-a', send: () => {}, timeoutMs: 1000 })
    let settled: Reply<unknown> | undefined
    void client.surface
      .execute({ runId: 'r', call: { id: 'c', name: 'write_document', input: {} } })
      .then((reply) => (settled = reply))
    for (let step = 0; step < 5; step++) {
      await vi.advanceTimersByTimeAsync(800)
      client.extend()
    }
    expect(settled).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1000)
    expect(settled).toMatchObject({ ok: false, code: 'timeout' })
  })

  it('agent RPC disposal fails pending requests and ignores late replies', async () => {
    const sent: AgentRpcRequest[] = []
    const client = createAgentRpcClient({ sessionId: 'mount-a', send: (m) => sent.push(m) })
    const pending = client.surface.inspect({})
    client.dispose()
    expect(await pending).toMatchObject({ ok: false, code: 'disposed' })
    client.receive({
      type: 'agent-response',
      sessionId: 'mount-a',
      requestId: sent[0]!.requestId,
      reply: { ok: true, value: context },
    })
    expect(await client.surface.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  })

  it('agent RPC carries editor control methods and answers unsupported without a hook', async () => {
    const undo = vi.fn(async () => ({ ok: true as const, value: true }))
    const navigate = vi.fn(async () => ({ ok: true as const, value: false }))
    let control: Partial<EditorControlPort> | undefined = { undo, navigate }
    const server = createAgentRpcServer({
      sessionId: 'mount-a',
      surface: () => backend(),
      control: () => control as EditorControlPort | undefined,
      send: (message) => queueMicrotask(() => client.receive(message)),
    })
    const client = createAgentRpcClient({
      sessionId: 'mount-a',
      send: (message) => queueMicrotask(() => server.receive(message)),
    })
    expect(await client.control.undo({})).toEqual({ ok: true, value: true })
    expect(await client.control.navigate({ page: 3 })).toEqual({ ok: true, value: false })
    expect(navigate).toHaveBeenCalledWith({ page: 3 })
    expect(await client.control.redo({})).toMatchObject({ ok: false, code: 'unsupported' })
    control = undefined
    expect(await client.control.undo({})).toMatchObject({ ok: false, code: 'unsupported' })
    // the surface's own methods never reach the control object, nor the reverse
    expect(await client.surface.inspect({})).toEqual({ ok: true, value: context })
  })
})
