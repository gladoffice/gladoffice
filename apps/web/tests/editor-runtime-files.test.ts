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

it('actual iframe runtime retires pending exports before editor disposal and ignores retained file callbacks', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
  const messages: { type: string }[] = []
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
          ai: false,
          agentSessionId: 's',
        },
      }),
    )
    await vi.waitFor(() => expect(state.context).toBeDefined())
    const file = {
      id: 'export',
      name: 'result.txt',
      bytes: new Uint8Array([65]),
      mimeType: 'text/plain',
      lastModified: 1,
    }
    const context = state.context!
    const pending = context.exportFile!(file)
    await vi.waitFor(() =>
      expect(messages.filter((message) => message.type === 'export')).toHaveLength(1),
    )
    state.disposed.mockImplementation(() => {
      context.openNew!(file)
    })
    channel.port1.postMessage({ type: 'dispose' })
    expect(await pending).toBe(false)
    expect(await context.exportFile!(file)).toBe(false)
    context.openNew!(file)
    await vi.waitFor(() => expect(state.disposed).toHaveBeenCalledOnce())
    expect(messages.filter((message) => message.type === 'export')).toHaveLength(1)
    expect(messages.some((message) => message.type === 'new-document')).toBe(false)
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
