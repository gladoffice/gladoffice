// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A file that must not be saved over (a newer GladOffice's .gladdoc or .gladsheet): the
// editor frame tells the shell, which makes the first Save a Save As (docs/spec/shell.md,
// A file that must not be saved over).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

vi.mock('../src/artboard-island.ts', () => ({
  mountEditor: (_root: HTMLElement, context: { onSaveAsFirst?(): void }) => {
    context.onSaveAsFirst?.()
    return Promise.resolve({ save: vi.fn(), dispose: vi.fn() })
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('an editor frame sends save-as-first to the shell', async () => {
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
    expect(replies).toContainEqual({ type: 'save-as-first' })
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
