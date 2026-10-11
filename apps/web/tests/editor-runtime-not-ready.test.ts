// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A capture that reaches an island before its editor has loaded fails with a flag, so
// the shell words the reason in the user's language (docs/spec/shell.md, Saving).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

vi.mock('../../../packages/artboard/src/island.ts', () => ({
  // the editor never finishes loading
  mountEditor: () => new Promise(() => {}),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('a capture before the editor has loaded fails as not ready, without English text', async () => {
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
    // the island runtime's first import is slow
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
    channel.port1.postMessage({ type: 'serialize', requestId: 'r1', background: false })
    await vi.waitFor(() =>
      expect(replies).toContainEqual({
        type: 'failed',
        requestId: 'r1',
        message: '',
        notReady: true,
      }),
    )
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
}, 30_000)
