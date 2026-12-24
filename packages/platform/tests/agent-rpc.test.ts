// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createAgentRpcClient,
  createAgentRpcServer,
  type AgentRpcProgress,
  type AgentRpcRequest,
  type AgentRpcResponse,
} from '../src/agent-rpc'
import type {
  AgentContext,
  AgentProgress,
  AgentSurface,
  EditorControlPort,
  Reply,
} from '../src/agent'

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
function pair(surface: AgentSurface | undefined, timeoutMs?: number, maxMs?: number) {
  const requests: AgentRpcRequest[] = []
  const server = createAgentRpcServer({
    sessionId: 'mount-a',
    surface: () => surface,
    send: (message) => queueMicrotask(() => client.receive(message)),
  })
  const client = createAgentRpcClient({
    sessionId: 'mount-a',
    ...(timeoutMs ? { timeoutMs } : {}),
    ...(maxMs ? { maxMs } : {}),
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

  it('agent RPC carries assess and answers unsupported for an editor without it', async () => {
    const assess = vi.fn(async () => ({
      ok: true as const,
      value: { kind: 'delete-pages' as const, count: 2 },
    }))
    const call = { id: 'call-1', name: 'pdf_pages_delete', input: { pages: [1, 2] } }
    const { client } = pair(backend({ assess }))
    expect(await client.surface.assess!({ runId: 'run-1', call })).toEqual({
      ok: true,
      value: { kind: 'delete-pages', count: 2 },
    })
    expect(assess).toHaveBeenCalledWith({ runId: 'run-1', call })
    const without = pair(backend())
    expect(await without.client.surface.assess!({ runId: 'run-1', call })).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
  })

  it('agent RPC carries listen and answers unsupported for an editor without it', async () => {
    const listen = vi.fn(async () => ({
      ok: true as const,
      value: { runId: 'run-1', shown: 'before' as const },
    }))
    const { client } = pair(backend({ listen }))
    expect(await client.surface.listen!({ show: 'before' })).toEqual({
      ok: true,
      value: { runId: 'run-1', shown: 'before' },
    })
    expect(listen).toHaveBeenCalledWith({ show: 'before' })
    const without = pair(backend())
    expect(await without.client.surface.listen!({})).toMatchObject({
      ok: false,
      code: 'unsupported',
    })
  })

  it('agent RPC ignores foreign sessions and rejects malformed requests', async () => {
    const replies: AgentRpcResponse[] = []
    const inspect = vi.fn(async () => ({ ok: true as const, value: context }))
    const server = createAgentRpcServer({
      sessionId: 'mount-a',
      surface: () => backend({ inspect }),
      send: (message) => {
        if (message.type === 'agent-response') replies.push(message)
      },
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

  /** A tool that reports progress every `everyMs` for `reports` times, then answers. */
  function slowTool(everyMs: number, reports: number): AgentSurface {
    return backend({
      async execute(_request, options) {
        for (let done = 1; done <= reports; done++) {
          await new Promise((resolve) => setTimeout(resolve, everyMs))
          options?.onProgress?.({ done, total: reports })
        }
        await new Promise((resolve) => setTimeout(resolve, everyMs))
        return { ok: true, value: { output: 'finished', summary: 'Done' } }
      },
    })
  }
  const run = (client: { surface: AgentSurface }, onProgress?: (p: AgentProgress) => void) => {
    let settled: Reply<unknown> | undefined
    void client.surface
      .execute(
        { runId: 'r', call: { id: 'c', name: 'pdf_ocr', input: {} } },
        onProgress ? { onProgress } : {},
      )
      .then((reply) => (settled = reply))
    return () => settled
  }

  it('agent RPC progress keeps a slow tool alive past the deadline', async () => {
    vi.useFakeTimers()
    const seen: AgentProgress[] = []
    const { client } = pair(slowTool(20_000, 9))
    const settled = run(client, (progress) => seen.push(progress))
    await vi.advanceTimersByTimeAsync(20_000 * 9 + 19_000)
    expect(settled()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(settled()).toMatchObject({ ok: true, value: { output: 'finished' } })
    expect(seen).toHaveLength(9)
    expect(seen.at(-1)).toEqual({ done: 9, total: 9 })
  })

  it('agent RPC times out a tool that goes silent after reporting progress', async () => {
    vi.useFakeTimers()
    const { client } = pair(
      backend({
        async execute(_request, options) {
          options?.onProgress?.({ done: 1, total: 2 })
          return new Promise(() => {})
        },
      }),
    )
    const settled = run(client)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(settled()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled()).toEqual({
      ok: false,
      code: 'timeout',
      message: 'The editor did not respond.',
    })
  })

  it('agent RPC ends a request at its hard cap however often it reports progress', async () => {
    vi.useFakeTimers()
    const { client } = pair(slowTool(10_000, 1_000), undefined, 120_000)
    const settled = run(client)
    await vi.advanceTimersByTimeAsync(119_999)
    expect(settled()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled()).toEqual({
      ok: false,
      code: 'timeout',
      message: 'The editor did not finish in time.',
    })
    // the default cap is ten minutes
    const defaults = pair(slowTool(10_000, 1_000))
    const capped = run(defaults.client)
    await vi.advanceTimersByTimeAsync(10 * 60_000 - 1)
    expect(capped()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(capped()).toMatchObject({ ok: false, code: 'timeout' })
  })

  /** A Docs writer: streams for `writeMs`, then waits on Keep/Discard for `choiceMs`. */
  function writer(writeMs: number, choiceMs: number, afterMs = 0): AgentSurface {
    return backend({
      async execute(_request, options) {
        const report = async (ms: number, waiting: boolean) => {
          for (let spent = 0; spent < ms; spent += 10_000) {
            await new Promise((resolve) => setTimeout(resolve, 10_000))
            options?.onProgress?.(waiting ? { done: 5, waiting: true } : { done: 5 })
          }
        }
        await report(writeMs, false)
        await report(choiceMs, true)
        await report(afterMs, false)
        return { ok: true, value: { output: 'kept', summary: 'Wrote', mutated: true } }
      },
    })
  }
  const write = (client: { surface: AgentSurface }) => {
    let settled: Reply<unknown> | undefined
    void client.surface
      .execute({ runId: 'r', call: { id: 'c', name: 'write_document', input: {} } })
      .then((reply) => (settled = reply))
    return () => settled
  }

  it('agent RPC gives write_document a 30-minute cap', async () => {
    vi.useFakeTimers()
    const { client } = pair(writer(60 * 60_000, 0))
    const settled = write(client)
    await vi.advanceTimersByTimeAsync(30 * 60_000 - 1)
    expect(settled()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled()).toMatchObject({ ok: false, code: 'timeout' })
  })

  it("agent RPC does not count the user's Keep or Discard wait toward the cap", async () => {
    vi.useFakeTimers()
    // 29 minutes of writing, then the choice stays open for an hour: the text is kept
    const kept = pair(writer(29 * 60_000, 60 * 60_000))
    const settled = write(kept.client)
    await vi.advanceTimersByTimeAsync(89 * 60_000 + 1_000)
    expect(settled()).toMatchObject({ ok: true, value: { output: 'kept' } })
    // the cap's clock runs again once the wait ends: one more minute of work is the limit
    const resumed = pair(writer(29 * 60_000, 60 * 60_000, 5 * 60_000))
    const capped = write(resumed.client)
    await vi.advanceTimersByTimeAsync(90 * 60_000 - 1)
    expect(capped()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(capped()).toEqual({
      ok: false,
      code: 'timeout',
      message: 'The editor did not finish in time.',
    })
    // a wait the editor stops reporting still times out after 30 seconds
    const silent = pair(
      backend({
        async execute(_request, options) {
          options?.onProgress?.({ done: 1, waiting: true })
          return new Promise(() => {})
        },
      }),
    )
    const gone = write(silent.client)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(gone()).toEqual({ ok: false, code: 'timeout', message: 'The editor did not respond.' })
  })

  it('agent RPC ignores progress of another session or request and keeps only counts', async () => {
    vi.useFakeTimers()
    const sent: AgentRpcRequest[] = []
    const seen: AgentProgress[] = []
    const client = createAgentRpcClient({
      sessionId: 'mount-a',
      send: (message) => sent.push(message),
      timeoutMs: 1000,
    })
    const settled = run(client, (progress) => seen.push(progress))
    const requestId = sent[0]!.requestId
    await vi.advanceTimersByTimeAsync(900)
    const progress = (extra: Record<string, unknown>) => ({
      type: 'agent-progress',
      sessionId: 'mount-a',
      requestId,
      progress: { done: 1 },
      ...extra,
    })
    expect(client.receive(progress({ sessionId: 'mount-b' }))).toBe(true)
    expect(client.receive(progress({ requestId: 'unknown' }))).toBe(true)
    expect(client.receive(progress({ progress: 'half' }))).toBe(true)
    expect(seen).toEqual([])
    expect(client.receive(progress({ progress: { done: 2, total: -1, note: 'x' } }))).toBe(true)
    expect(seen).toEqual([{ done: 2 }])
    await vi.advanceTimersByTimeAsync(999)
    expect(settled()).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled()).toMatchObject({ ok: false, code: 'timeout' })
  })

  it('agent RPC sends a burst of progress at most four times a second, the latest last', async () => {
    vi.useFakeTimers()
    const sent: (AgentRpcResponse | AgentRpcProgress)[] = []
    const server = createAgentRpcServer({
      sessionId: 'mount-a',
      surface: () =>
        backend({
          async execute(_request, options) {
            for (let done = 1; done <= 100; done++) options?.onProgress?.({ done, total: 100 })
            await new Promise((resolve) => setTimeout(resolve, 1000))
            return { ok: true, value: { output: 'ok', summary: 'ok' } }
          },
        }),
      send: (message) => sent.push(message),
    })
    server.receive({
      type: 'agent-request',
      sessionId: 'mount-a',
      requestId: 'r1',
      method: 'execute',
      args: { runId: 'r', call: { id: 'c', name: 'x', input: {} } },
    })
    await vi.advanceTimersByTimeAsync(1000)
    const progress = sent.filter((message) => message.type === 'agent-progress')
    expect(progress.map((message) => message.progress)).toEqual([
      { done: 1, total: 100 },
      { done: 100, total: 100 },
    ])
    expect(sent.at(-1)).toMatchObject({ type: 'agent-response', reply: { ok: true } })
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
