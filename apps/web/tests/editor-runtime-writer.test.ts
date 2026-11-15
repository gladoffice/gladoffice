// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'

const state = vi.hoisted(() => ({
  context: undefined as EditorContext | undefined,
  disposed: vi.fn(),
}))
vi.mock('@gladoffice/docs/src/web/index.ts', () => ({
  mountEditor: async (_root: HTMLElement, context: EditorContext) => {
    state.context = context
    return { save: vi.fn(), dispose: state.disposed }
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('editor runtime injects the writer port, routes its events and settles it on disposal', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
  const messages: Record<string, unknown>[] = []
  channel.port1.on('message', (value) => messages.push(value))
  try {
    await import('../src/editor-runtime')
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: location.origin,
        source: window.parent,
        ports: [channel.port2 as unknown as MessagePort],
        data: {
          type: 'initialize',
          kind: 'docs',
          theme: 'light',
          lang: 'en',
          ai: true,
          agentSessionId: 'runtime-writer',
        },
      }),
    )
    await vi.waitFor(() => expect(state.context?.agentWriter).toBeDefined())
    const updates: unknown[] = []
    const write = state.context!.agentWriter!.write(
      { runId: 'run', spec: { plan: 'Plan' } },
      (update) => updates.push(update),
      new AbortController().signal,
    )
    await vi.waitFor(() =>
      expect(messages.some((message) => message.type === 'agent-writer-request')).toBe(true),
    )
    const request = messages.find((message) => message.type === 'agent-writer-request')!
    expect(request).toEqual({
      type: 'agent-writer-request',
      sessionId: 'runtime-writer',
      requestId: expect.any(String),
      action: 'write',
      runId: 'run',
      spec: { plan: 'Plan' },
    })
    const update = { status: 'writing', writeId: 1, html: '<p>x</p>', blocks: 1 }
    channel.port1.postMessage({
      type: 'agent-writer-event',
      sessionId: 'runtime-writer',
      requestId: request.requestId,
      kind: 'update',
      update,
    })
    await vi.waitFor(() => expect(updates).toEqual([update]))
    channel.port1.postMessage({ type: 'dispose' })
    expect(await write.result).toEqual({ ok: false, error: 'The writer was canceled.' })
    await vi.waitFor(() =>
      expect(messages.at(-1)).toMatchObject({ action: 'cancel', requestId: request.requestId }),
    )
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
