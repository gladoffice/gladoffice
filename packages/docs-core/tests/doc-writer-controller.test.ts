// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { AgentStreamCallbacks, AgentStreamRequest, AgentTransport } from '@gladoffice/agent-core'
import { DOC_MAX_CHARS } from '../src/ai/doc-writer'
import { createDocWriterController, type DocWriterSnapshot } from '../src/ai/doc-writer-controller'

const spec = {
  plan: 'Introduction and conclusion',
  instruction: 'Write a report.',
  context: 'Founded in 1999.',
}
function transportFixture() {
  const requests: Array<{
    request: AgentStreamRequest
    callbacks: AgentStreamCallbacks
    cancel: ReturnType<typeof vi.fn>
  }> = []
  const transport: AgentTransport = {
    stream(request, callbacks) {
      const cancel = vi.fn()
      requests.push({ request, callbacks, cancel })
      return { cancel }
    },
  }
  const getTransport = vi.fn(() => transport)
  const writer = createDocWriterController({ getTransport })
  return { writer, requests, transport, getTransport }
}
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
function partialId(snapshot: DocWriterSnapshot): number {
  expect(snapshot.status).toBe('partial')
  if (snapshot.status !== 'partial') throw new Error('Expected a partial writer')
  return snapshot.writeId
}

describe('Docs writer controller', () => {
  it('construction and inspection never request a provider', () => {
    const f = transportFixture()
    const listener = vi.fn()
    const unsubscribe = f.writer.subscribe(listener)
    expect(f.writer.snapshot).toEqual({ status: 'idle' })
    expect(f.writer.stop()).toBe(false)
    f.writer.abandon()
    unsubscribe()
    f.writer.dispose()
    expect(f.getTransport).not.toHaveBeenCalled()
    expect(f.requests).toHaveLength(0)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('writes one tool-less request with cumulative extracted progress and captured language', async () => {
    const f = transportFixture()
    const directive = vi.fn(() => '\nAnswer in French.')
    const writer = createDocWriterController({
      getTransport: f.getTransport,
      getLanguageDirective: directive,
    })
    const onProgress = vi.fn()
    const result = writer.write(spec, onProgress)
    expect(f.requests).toHaveLength(1)
    expect(f.requests[0].request).toMatchObject({
      tools: [],
      messages: [{ role: 'user', text: expect.stringContaining('Founded in 1999.') }],
    })
    expect(f.requests[0].request.system).toContain('Only these tags are allowed')
    expect(f.requests[0].request.system).toContain('Answer in French.')
    f.requests[0].callbacks.onDelta('Here it is:\n```html\n<h1>Report</h1>')
    f.requests[0].callbacks.onDelta('<p>Body</p>\n```')
    expect(onProgress.mock.calls.map(([html]) => html)).toEqual([
      '<h1>Report</h1>',
      '<h1>Report</h1><p>Body</p>',
    ])
    expect(writer.snapshot).toMatchObject({
      status: 'writing',
      blocks: 2,
      html: '<h1>Report</h1><p>Body</p>',
    })
    f.requests[0].callbacks.onDone()
    expect(await result).toEqual({ ok: true, html: '<h1>Report</h1><p>Body</p>' })
    expect(writer.snapshot).toEqual({ status: 'idle' })
    expect(directive).toHaveBeenCalledTimes(1)
  })

  it('empty output retries once with the same captured transport and prompt', async () => {
    const f = transportFixture()
    const pending = f.writer.write(spec, vi.fn())
    f.requests[0].callbacks.onError('provider failed')
    await flush()
    expect(f.requests).toHaveLength(2)
    expect(f.requests[1].request).toEqual(f.requests[0].request)
    expect(f.getTransport).toHaveBeenCalledTimes(1)
    f.requests[1].callbacks.onDone()
    expect(await pending).toEqual({ ok: false, error: 'The writer produced no content.' })
    expect(f.requests).toHaveLength(2)
  })

  it.each([true, false])(
    'partial output waits for a matching keep or discard decision without retry: %s',
    async (keep) => {
      const f = transportFixture()
      const settled = vi.fn()
      const pending = f.writer.write(spec, vi.fn()).then(settled)
      f.requests[0].callbacks.onDelta('<p>Partial')
      f.requests[0].callbacks.onStopReason?.('max_tokens')
      f.requests[0].callbacks.onDone()
      await flush()
      const id = partialId(f.writer.snapshot)
      expect(settled).not.toHaveBeenCalled()
      expect(f.writer.snapshot).toMatchObject({
        reason: 'max_tokens',
        blocks: 1,
        html: '<p>Partial',
      })
      expect(f.writer.decidePartial(id + 1, keep)).toBe(false)
      expect(f.writer.decidePartial(id, keep)).toBe(true)
      expect(f.writer.decidePartial(id, keep)).toBe(false)
      await pending
      expect(settled).toHaveBeenCalledWith(
        keep
          ? { ok: true, html: '<p>Partial', truncated: true }
          : { ok: false, error: 'The user discarded the partial content.' },
      )
      expect(f.requests).toHaveLength(1)
    },
  )

  it('Stop retains partial output but external cancellation discards it', async () => {
    const f = transportFixture()
    const pending = f.writer.write(spec, vi.fn())
    f.requests[0].callbacks.onDelta('<p>Partial</p>')
    expect(f.writer.stop()).toBe(true)
    await flush()
    expect(f.requests[0].cancel).toHaveBeenCalledTimes(1)
    expect(f.writer.snapshot).toMatchObject({ status: 'partial', reason: 'stopped' })
    f.writer.decidePartial(partialId(f.writer.snapshot), true)
    expect(await pending).toEqual({ ok: true, html: '<p>Partial</p>', truncated: true })
    const abort = new AbortController()
    const onProgress = vi.fn()
    const canceled = f.writer.write(spec, onProgress, abort.signal)
    f.requests[1].callbacks.onDelta('<p>Discard</p>')
    abort.abort()
    f.requests[1].callbacks.onDelta('<p>Late</p>')
    f.requests[1].callbacks.onDone()
    expect(await canceled).toEqual({ ok: false, error: 'The writer was canceled.' })
    expect(onProgress).toHaveBeenCalledTimes(1)
    expect(f.writer.snapshot).toEqual({ status: 'idle' })
  })

  it('Stop before any content never retries and an already-aborted write never requests', async () => {
    const f = transportFixture()
    const pending = f.writer.write(spec, vi.fn())
    f.writer.stop()
    expect(await pending).toEqual({
      ok: false,
      error: 'The writer was stopped before producing content.',
    })
    const abort = new AbortController()
    abort.abort()
    expect(await f.writer.write(spec, vi.fn(), abort.signal)).toEqual({
      ok: false,
      error: 'The writer was canceled.',
    })
    expect(f.requests).toHaveLength(1)
    expect(f.getTransport).toHaveBeenCalledTimes(1)
  })

  it.each(['abort', 'abandon', 'dispose'] as const)(
    'hard cancellation settles an open partial decision: %s',
    async (kind) => {
      const f = transportFixture()
      const abort = new AbortController()
      const pending = f.writer.write(spec, vi.fn(), abort.signal)
      f.requests[0].callbacks.onDelta('<p>Draft</p>')
      f.requests[0].callbacks.onError('connection failed')
      await flush()
      const id = partialId(f.writer.snapshot)
      if (kind === 'abort') abort.abort()
      else f.writer[kind]()
      expect((await pending).ok).toBe(false)
      expect(f.writer.decidePartial(id, true)).toBe(false)
      expect(f.writer.snapshot.status).toBe(kind === 'dispose' ? 'disposed' : 'idle')
    },
  )

  it('abandon and disposal reject late results and stale decisions', async () => {
    const f = transportFixture()
    const first = f.writer.write(spec, vi.fn())
    f.requests[0].callbacks.onDelta('<p>First</p>')
    f.requests[0].callbacks.onDone()
    f.writer.abandon()
    const second = f.writer.write(spec, vi.fn())
    f.requests[1].callbacks.onDelta('<p>Second</p>')
    f.requests[1].callbacks.onError('interrupted')
    await flush()
    expect((await first).ok).toBe(false)
    expect(f.writer.decidePartial(1, true)).toBe(false)
    const secondId = partialId(f.writer.snapshot)
    f.writer.dispose()
    f.requests[1].callbacks.onDone()
    expect((await second).ok).toBe(false)
    expect(f.writer.decidePartial(secondId, true)).toBe(false)
    expect(await f.writer.write(spec, vi.fn())).toEqual({
      ok: false,
      error: 'The writer was disposed.',
    })
    f.writer.dispose()
    f.writer.abandon()
    expect(f.writer.snapshot).toEqual({ status: 'disposed' })
    expect(f.requests).toHaveLength(2)
  })

  it('overlapping writes are rejected and separate controllers stay isolated', async () => {
    const f = transportFixture()
    const g = transportFixture()
    const first = f.writer.write(spec, vi.fn())
    expect(await f.writer.write(spec, vi.fn())).toEqual({
      ok: false,
      error: 'A document write is already active.',
    })
    const other = g.writer.write(spec, vi.fn())
    f.writer.abandon()
    expect((await first).ok).toBe(false)
    g.requests[0].callbacks.onDelta('<p>Other tab</p>')
    g.requests[0].callbacks.onDone()
    expect(await other).toEqual({ ok: true, html: '<p>Other tab</p>' })
    expect(f.writer.snapshot.status).toBe('idle')
  })

  it('raw provider diagnostics never enter writer snapshots or results', async () => {
    const f = transportFixture()
    const snapshots: DocWriterSnapshot[] = []
    f.writer.subscribe((value) => snapshots.push(value))
    const pending = f.writer.write(spec, vi.fn())
    f.requests[0].callbacks.onDelta('<p>Content</p>')
    f.requests[0].callbacks.onError('secret-provider-key and private endpoint')
    await flush()
    expect(f.writer.snapshot).toMatchObject({ status: 'partial', reason: 'error' })
    f.writer.decidePartial(partialId(f.writer.snapshot), false)
    expect(JSON.stringify([snapshots, await pending])).not.toMatch(
      /secret-provider-key|private endpoint/,
    )
  })

  it('the output cap cancels the provider and offers bounded partial output', async () => {
    const f = transportFixture()
    const pending = f.writer.write(spec, vi.fn())
    f.requests[0].callbacks.onDelta('<p>' + 'a'.repeat(DOC_MAX_CHARS))
    await flush()
    expect(f.requests[0].cancel).toHaveBeenCalledTimes(1)
    expect(f.writer.snapshot).toMatchObject({ status: 'partial', reason: 'max_tokens' })
    const snapshot = f.writer.snapshot
    if (snapshot.status !== 'partial') throw new Error('Expected partial')
    expect(snapshot.html.length).toBeLessThanOrEqual(DOC_MAX_CHARS)
    f.writer.decidePartial(snapshot.writeId, false)
    await pending
  })

  it('listener failures and transport startup failures still settle safely', async () => {
    const f = transportFixture()
    f.writer.subscribe(() => {
      throw new Error('view failed')
    })
    const listener = vi.fn()
    f.writer.subscribe(listener)
    const pending = f.writer.write(spec, () => {
      throw new Error('preview failed')
    })
    f.requests[0].callbacks.onDelta('<p>Body</p>')
    f.requests[0].callbacks.onDone()
    expect((await pending).ok).toBe(true)
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ html: '<p>Body</p>' }))
    const stream = vi.fn(() => {
      throw new Error('secret-provider-key')
    })
    const writer = createDocWriterController({ getTransport: () => ({ stream }) })
    expect(await writer.write(spec, vi.fn())).toEqual({
      ok: false,
      error: 'The writer produced no content.',
    })
    expect(stream).toHaveBeenCalledTimes(2)
  })

  it('signal listeners are removed after settlement and unavailable transport fails closed', async () => {
    const f = transportFixture()
    const abort = new AbortController()
    const remove = vi.spyOn(abort.signal, 'removeEventListener')
    const pending = f.writer.write(spec, vi.fn(), abort.signal)
    f.requests[0].callbacks.onDelta('<p>Complete</p>')
    f.requests[0].callbacks.onDone()
    await pending
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
    abort.abort()
    expect(f.requests[0].cancel).not.toHaveBeenCalled()
    const writer = createDocWriterController({ getTransport: () => undefined })
    expect(await writer.write(spec, vi.fn())).toEqual({
      ok: false,
      error: 'Document writing is unavailable.',
    })
  })

  it('synchronous lifecycle changes from a subscriber prevent starting a provider request', async () => {
    const f = transportFixture()
    f.writer.subscribe((snapshot) => {
      if (snapshot.status === 'writing') f.writer.abandon()
    })
    expect((await f.writer.write(spec, vi.fn())).ok).toBe(false)
    expect(f.requests).toHaveLength(0)
    expect(f.writer.snapshot.status).toBe('idle')
  })

  it('dispose closes authority before notifying subscribers or canceling a transport', async () => {
    const f = transportFixture()
    const pending = f.writer.write(spec, vi.fn())
    const restarted: Array<Promise<unknown>> = []
    f.requests[0].cancel.mockImplementation(() => {
      restarted.push(f.writer.write(spec, vi.fn()))
    })
    f.writer.subscribe((state) => {
      if (state.status === 'idle') restarted.push(f.writer.write(spec, vi.fn()))
    })
    f.writer.dispose()
    expect((await pending).ok).toBe(false)
    expect(f.requests).toHaveLength(1)
    expect(await Promise.all(restarted)).toEqual([{ ok: false, error: 'The writer was disposed.' }])
    expect(f.writer.snapshot).toEqual({ status: 'disposed' })
  })

  it('abandon never overwrites a new write started by transport cancellation', async () => {
    const f = transportFixture()
    const first = f.writer.write(spec, vi.fn())
    let second!: ReturnType<typeof f.writer.write>
    f.requests[0].cancel.mockImplementation(() => {
      second = f.writer.write(spec, vi.fn())
    })
    f.writer.abandon()
    expect(f.writer.snapshot).toMatchObject({ status: 'writing', writeId: 2 })
    expect((await first).ok).toBe(false)
    expect(f.writer.stop()).toBe(true)
    expect((await second).ok).toBe(false)
    expect(f.requests[1].cancel).toHaveBeenCalledTimes(1)
  })

  it('a synchronous Keep followed by revocation cannot return adopted content', async () => {
    const f = transportFixture()
    const abort = new AbortController()
    f.writer.subscribe((state) => {
      if (state.status === 'partial') {
        f.writer.decidePartial(state.writeId, true)
        abort.abort()
      }
    })
    const pending = f.writer.write(spec, vi.fn(), abort.signal)
    f.requests[0].callbacks.onDelta('<p>Partial</p>')
    f.requests[0].callbacks.onError('dropped')
    expect(await pending).toEqual({ ok: false, error: 'The writer was canceled.' })
    expect(f.writer.snapshot).toEqual({ status: 'idle' })
  })

  it('a throwing transport cancellation cannot strand a partial decision', async () => {
    const f = transportFixture()
    const pending = f.writer.write(spec, vi.fn())
    f.requests[0].cancel.mockImplementation(() => {
      throw new Error('cancel failed')
    })
    f.requests[0].callbacks.onDelta('<p>Partial</p>')
    expect(f.writer.stop()).toBe(true)
    await flush()
    f.writer.decidePartial(partialId(f.writer.snapshot), false)
    expect((await pending).ok).toBe(false)
  })

  it.each(['abort', 'abandon', 'dispose'] as const)(
    'terminal %s during completion notification rejects the unsettled result',
    async (kind) => {
      const f = transportFixture()
      const abort = new AbortController()
      const pending = f.writer.write(spec, vi.fn(), abort.signal)
      f.writer.subscribe((state) => {
        if (state.status !== 'idle') return
        if (kind === 'abort') abort.abort()
        else f.writer[kind]()
      })
      f.requests[0].callbacks.onDelta('<p>Complete</p>')
      f.requests[0].callbacks.onDone()
      expect(await pending).toEqual({ ok: false, error: 'The writer was canceled.' })
    },
  )
})
