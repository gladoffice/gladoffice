// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Background tabs rest (docs/spec/shell.md, Tabs): a framed editor hears whether its tab is in
// front as the `front` message, which its runtime turns into `EditorContext.front`.
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'

const contexts = vi.hoisted(() => [] as EditorContext[])
vi.mock('../src/artboard-island.ts', () => ({
  mountEditor: (_root: HTMLElement, context: EditorContext) => {
    contexts.push(context)
    return Promise.resolve({ save: vi.fn(), dispose: vi.fn() })
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it("a framed editor's front message reaches its context signal", async () => {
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
    // opened in the background: the editor starts behind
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
          front: false,
        },
      }),
    )
    await vi.waitFor(() => expect(replies).toContainEqual({ type: 'mounted' }))
    const front = contexts[0]!.front!
    expect(front.front).toBe(false)
    channel.port1.postMessage({ type: 'front', front: true })
    await vi.waitFor(() => expect(front.front).toBe(true))
    channel.port1.postMessage({ type: 'front', front: false })
    await vi.waitFor(() => expect(front.front).toBe(false))
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
