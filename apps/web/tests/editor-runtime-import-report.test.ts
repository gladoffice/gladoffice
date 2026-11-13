// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A Visio or Publisher file opens as a design with the import report a deck gets
// (docs/spec/viewers.md, More formats; docs/spec/editors.md, Opening PowerPoint files).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

vi.mock('../../../packages/artboard/src/island.ts', () => ({
  mountEditor: (
    _root: HTMLElement,
    context: { onImportReport?(summary: Record<string, unknown>): void },
  ) => {
    context.onImportReport?.({ compat: [], items: [], source: 'Visio' })
    return Promise.resolve({ save: vi.fn(), dispose: vi.fn() })
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('a design converted from Visio sends its import report to the shell', async () => {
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
    expect(replies).toContainEqual({
      type: 'import-report',
      summary: { compat: [], items: [], source: 'Visio' },
    })
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
