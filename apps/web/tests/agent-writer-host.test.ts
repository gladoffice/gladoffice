// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentStreamCallbacks,
  AgentStreamRequest,
  AgentTransport,
} from '@gladoffice/agent-core'
import type { AgentWriterUpdate } from '@gladoffice/platform'
import type { AgentAccess } from '@gladoffice/ai-web/settings'
import type { Lang } from '@gladoffice/i18n'
import type { AgentSession, AgentSessionSnapshot } from '@gladoffice/ai-web/agent-session'
import { aiLangDirectiveFor } from '@gladoffice/docs-core/ai/lang-directive'
import { createAgentWriterHost } from '../src/agent-writer-host'
import {
  createAgentWriterClient,
  type AgentWriterEvent,
  type AgentWriterRequest,
} from '../src/agent-writer-rpc'

const SESSION = 'writer-session'
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function fixture() {
  let snapshot = { status: 'running', runId: 'run-1' } as AgentSessionSnapshot
  const sessionListeners = new Set<(value: AgentSessionSnapshot) => void>()
  const session = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      sessionListeners.add(listener)
      listener(snapshot)
      return () => sessionListeners.delete(listener)
    },
  } as unknown as AgentSession
  let access: AgentAccess = { generation: 4, available: true }
  const accessListeners = new Set<(value: AgentAccess) => void>()
  let lang: Lang = 'fr'
  const streams: Array<{ request: AgentStreamRequest; callbacks: AgentStreamCallbacks }> = []
  const cancel = vi.fn()
  const generations: number[] = []
  const transport = (generation: number): AgentTransport => {
    generations.push(generation)
    return {
      stream(request, callbacks) {
        streams.push({ request, callbacks })
        return { cancel }
      },
    }
  }
  const activity: string[] = []
  const toShell: AgentWriterRequest[] = []
  const toEditor: AgentWriterEvent[] = []
  const editor: { receive?(message: unknown): boolean } = {}
  const host = createAgentWriterHost({
    sessionId: SESSION,
    send(message) {
      toEditor.push(structuredClone(message))
      editor.receive?.(structuredClone(message))
    },
    session: () => session,
    getLang: () => lang,
    access: () => access,
    onAccessChange(listener) {
      accessListeners.add(listener)
      return () => accessListeners.delete(listener)
    },
    createTransport: transport,
    onActivity: (runId) => activity.push(runId),
  })
  const client = createAgentWriterClient({
    sessionId: SESSION,
    send(message) {
      toShell.push(structuredClone(message))
      host.receive(structuredClone(message))
    },
  })
  editor.receive = client.receive
  const updates: AgentWriterUpdate[] = []
  const start = (runId = 'run-1', signal = new AbortController().signal) =>
    client.port.write(
      { runId, spec: { plan: 'Two sections', title: 'Report' } },
      (update) => updates.push(update),
      signal,
    )
  return {
    host,
    client,
    activity,
    start,
    updates,
    toShell,
    toEditor,
    streams,
    cancel,
    generations,
    setLang(value: Lang) {
      lang = value
    },
    setSession(value: Partial<AgentSessionSnapshot>) {
      snapshot = { ...snapshot, ...value }
      for (const listener of [...sessionListeners]) listener(snapshot)
    },
    setAccess(value: AgentAccess) {
      access = value
      for (const listener of [...accessListeners]) listener(value)
    },
    get stream() {
      return streams.at(-1)!.callbacks
    },
  }
}

describe('Docs writer host and channel', () => {
  it('writer host streams one authorized write with captured language and coalesced progress', async () => {
    const f = fixture()
    const write = f.start()
    await flush()
    expect(f.streams).toHaveLength(1)
    expect(f.generations).toEqual([4])
    expect(f.streams[0]!.request.system.endsWith(aiLangDirectiveFor('fr'))).toBe(true)
    expect(JSON.stringify(f.streams[0]!.request)).toContain('Title: Report')
    f.setLang('de')
    f.stream.onDelta('<h1>Title</h1>')
    f.stream.onDelta('<p>One</p>')
    f.stream.onDelta('<p>Two</p>')
    expect(f.updates).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(100)
    expect(f.updates).toEqual([
      { status: 'writing', writeId: 1, html: '<h1>Title</h1><p>One</p><p>Two</p>', blocks: 3 },
    ])
    f.stream.onDelta('<p>Three</p>')
    f.stream.onDone()
    expect(await write.result).toEqual({
      ok: true,
      html: '<h1>Title</h1><p>One</p><p>Two</p><p>Three</p>',
    })
    await vi.advanceTimersByTimeAsync(500)
    // The trailing progress tick is superseded by the result.
    expect(f.updates).toHaveLength(1)
    expect(f.toEditor.at(-1)).toMatchObject({ kind: 'result' })
    // A second write captures the new language.
    const next = f.start()
    await flush()
    expect(f.streams[1]!.request.system.endsWith(aiLangDirectiveFor('de'))).toBe(true)
    f.stream.onDelta('<p>Again</p>')
    f.stream.onDone()
    expect((await next.result).ok).toBe(true)
  })

  it('writer host rejects writes outside the running session run', async () => {
    const f = fixture()
    expect(await f.start('other-run').result).toEqual({
      ok: false,
      error: 'Document writing is unavailable.',
    })
    f.setSession({ status: 'idle' })
    expect((await f.start().result).ok).toBe(false)
    f.setSession({ status: 'running' })
    f.setAccess({ generation: 5, available: false })
    expect((await f.start().result).ok).toBe(false)
    expect(f.streams).toHaveLength(0)
    f.setAccess({ generation: 6, available: true })
    const first = f.start()
    await flush()
    const second = f.start()
    expect(await second.result).toEqual({
      ok: false,
      error: 'A document write is already active.',
    })
    f.stream.onDelta('<p>Still first</p>')
    f.stream.onDone()
    expect(await first.result).toEqual({ ok: true, html: '<p>Still first</p>' })
    expect(f.generations).toEqual([6])
  })

  it('Stop offers the partial and Keep returns it as truncated', async () => {
    const f = fixture()
    const write = f.start()
    await flush()
    f.stream.onDelta('<p>Partial</p>')
    write.stop()
    await flush()
    expect(f.cancel).toHaveBeenCalledTimes(1)
    expect(f.updates.at(-1)).toEqual({
      status: 'partial',
      writeId: 1,
      html: '<p>Partial</p>',
      blocks: 1,
      reason: 'stopped',
    })
    expect(await write.decide(1, true)).toBe(true)
    expect(await write.result).toEqual({ ok: true, html: '<p>Partial</p>', truncated: true })
  })

  it.each(['run stop', 'run replaced', 'access change', 'Forget', 'abandon', 'dispose'] as const)(
    'writer host hard-cancels on %s',
    async (kind) => {
      const f = fixture()
      const write = f.start()
      await flush()
      f.stream.onDelta('<p>Uncommitted</p>')
      f.stream.onError('interrupted')
      await flush()
      expect(f.updates.at(-1)).toMatchObject({ status: 'partial', reason: 'error' })
      const sent = f.toEditor.length
      if (kind === 'run stop') f.setSession({ status: 'stopping' })
      else if (kind === 'run replaced') f.setSession({ runId: 'run-2' })
      else if (kind === 'access change') f.setAccess({ generation: 5, available: true })
      else if (kind === 'Forget') f.setAccess({ generation: 5, available: false })
      else if (kind === 'abandon') f.host.abandon()
      else f.host.dispose()
      await flush()
      const decision = write.decide(1, true)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(await decision).toBe(false)
      if (kind === 'dispose') expect(f.toEditor).toHaveLength(sent)
      else expect(await write.result).toEqual({ ok: false, error: 'The writer was canceled.' })
      f.stream.onDelta('<p>Late</p>')
      f.stream.onDone()
      await vi.advanceTimersByTimeAsync(500)
      expect(f.updates.filter((update) => update.html.includes('Late'))).toHaveLength(0)
    },
  )

  it('writer host rejects stale and duplicate decisions', async () => {
    const f = fixture()
    const write = f.start()
    await flush()
    f.stream.onDelta('<p>Part</p>')
    f.stream.onError('interrupted')
    await flush()
    const requestId = f.toShell[0]!.requestId
    const decide = (writeId: number, id = requestId) =>
      f.host.receive({
        type: 'agent-writer-request',
        sessionId: SESSION,
        requestId: id,
        action: 'decide',
        writeId,
        keep: true,
      })
    decide(2)
    decide(1, 'stale-request')
    expect(f.toEditor.filter((event) => event.kind === 'decided')).toEqual([
      expect.objectContaining({ writeId: 2, accepted: false }),
      expect.objectContaining({ writeId: 1, accepted: false, requestId: 'stale-request' }),
    ])
    expect(await write.decide(1, false)).toBe(true)
    decide(1)
    expect(f.toEditor.filter((event) => event.kind === 'decided').at(-1)).toMatchObject({
      accepted: false,
    })
    expect(await write.result).toEqual({
      ok: false,
      error: 'The user discarded the partial content.',
    })
    // A stale decision for the finished request cannot touch the next write.
    const next = f.start()
    await flush()
    f.stream.onDelta('<p>New</p>')
    f.stream.onError('interrupted')
    await flush()
    decide(2)
    expect(f.toEditor.filter((event) => event.kind === 'decided').at(-1)).toMatchObject({
      accepted: false,
    })
    expect(await next.decide(2, true)).toBe(true)
    expect(await next.result).toMatchObject({ ok: true, truncated: true })
  })

  it('writer channel messages never carry provider configuration or raw diagnostics', async () => {
    const f = fixture()
    const failed = f.start()
    await flush()
    f.stream.onError('401 invalid x-api-key sk-secret-provider-key')
    await flush()
    f.stream.onError('401 invalid x-api-key sk-secret-provider-key')
    expect(await failed.result).toEqual({ ok: false, error: 'The writer produced no content.' })
    const partial = f.start()
    await flush()
    f.stream.onDelta('<p>Some</p>')
    f.stream.onError('upstream said sk-secret-provider-key')
    await flush()
    await partial.decide(f.updates.at(-1)!.writeId, false)
    await partial.result
    const wire = JSON.stringify([...f.toShell, ...f.toEditor])
    expect(wire).not.toContain('sk-secret')
    for (const field of ['apiKey', 'baseUrl', 'provider', 'model', 'system'])
      expect(wire).not.toContain(`"${field}"`)
    expect(f.toShell.find((message) => message.action === 'write')).toEqual({
      type: 'agent-writer-request',
      sessionId: SESSION,
      requestId: expect.any(String),
      action: 'write',
      runId: 'run-1',
      spec: { plan: 'Two sections', title: 'Report' },
    })
  })

  it('writer client settles locally on abort and ignores late shell events', async () => {
    const sent: AgentWriterRequest[] = []
    const client = createAgentWriterClient({ sessionId: SESSION, send: (m) => sent.push(m) })
    const abort = new AbortController()
    const onUpdate = vi.fn()
    const write = client.port.write({ runId: 'run', spec: { plan: 'p' } }, onUpdate, abort.signal)
    const requestId = sent[0]!.requestId
    const event = (body: object) => ({
      type: 'agent-writer-event',
      sessionId: SESSION,
      requestId,
      ...body,
    })
    expect(
      client.receive(
        event({
          kind: 'update',
          update: { status: 'writing', writeId: 1, html: 'x', blocks: 0, extra: 1 },
        }),
      ),
    ).toBe(true)
    expect(
      client.receive({
        ...event({
          kind: 'update',
          update: { status: 'writing', writeId: 1, html: 'x', blocks: 0 },
        }),
        sessionId: 'foreign',
      }),
    ).toBe(true)
    expect(
      client.receive(
        event({
          kind: 'update',
          update: { status: 'writing', writeId: 1, html: 'x'.repeat(200_001), blocks: 0 },
        }),
      ),
    ).toBe(true)
    expect(onUpdate).not.toHaveBeenCalled()
    client.receive(
      event({
        kind: 'update',
        update: { status: 'writing', writeId: 1, html: '<p>a</p>', blocks: 1 },
      }),
    )
    expect(onUpdate).toHaveBeenCalledTimes(1)
    abort.abort()
    expect(await write.result).toEqual({ ok: false, error: 'The writer was canceled.' })
    expect(sent.at(-1)).toMatchObject({ action: 'cancel', requestId })
    client.receive(
      event({
        kind: 'update',
        update: { status: 'writing', writeId: 1, html: '<p>b</p>', blocks: 1 },
      }),
    )
    client.receive(event({ kind: 'result', result: { ok: true, html: '<p>late</p>' } }))
    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(await write.decide(1, true)).toBe(false)
    const pending = client.port.write(
      { runId: 'run', spec: { plan: 'p' } },
      () => {},
      new AbortController().signal,
    )
    const decision = pending.decide(1, true)
    client.dispose()
    expect(await pending.result).toEqual({ ok: false, error: 'The writer was canceled.' })
    expect(await decision).toBe(false)
    expect(sent.at(-1)).toMatchObject({ action: 'cancel' })
  })

  it('writer host keeps the pending write call alive only while a write is active', async () => {
    const f = fixture()
    const write = f.start()
    await flush()
    expect(f.activity).toEqual(['run-1'])
    await vi.advanceTimersByTimeAsync(25_000)
    expect(f.activity).toHaveLength(3)
    f.stream.onDelta('<p>Part</p>')
    f.stream.onError('interrupted')
    await flush()
    // An open Keep/Discard choice is still an active write.
    await vi.advanceTimersByTimeAsync(20_000)
    expect(f.activity).toHaveLength(5)
    expect(await write.decide(1, false)).toBe(true)
    await write.result
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.activity).toHaveLength(5)
  })
})
