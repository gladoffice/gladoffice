// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The file is edited in another window: the shell tells the editor frame, which passes it to
// its editor's own read-only mode (docs/spec/shell.md, Same file in several windows).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

const setReadOnly = vi.hoisted(() => vi.fn())
vi.mock('../src/artboard-island.ts', () => ({
  mountEditor: () => Promise.resolve({ save: vi.fn(), dispose: vi.fn(), setReadOnly }),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('an editor frame passes read-only to its editor', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
  const replies: unknown[] = []
  channel.port1.on('message', (data) => replies.push(data))
  try {
    await import('../src/editor-runtime')
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: location.origin,
        source: window.parent,
        ports: [channel.port2 as unknown as MessagePort],
        data: {
          type: 'initialize',
          kind: 'design',
          theme: 'light',
          lang: 'en',
          ai: false,
          agentSessionId: 's',
        },
      }),
    )
    await vi.waitFor(() => expect(replies).toContainEqual({ type: 'mounted' }))
    channel.port1.postMessage({ type: 'read-only', readOnly: true })
    await vi.waitFor(() => expect(setReadOnly).toHaveBeenCalledWith(true))
    channel.port1.postMessage({ type: 'read-only', readOnly: false })
    await vi.waitFor(() => expect(setReadOnly).toHaveBeenLastCalledWith(false))
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
