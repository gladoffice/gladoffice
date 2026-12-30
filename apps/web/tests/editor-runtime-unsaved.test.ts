// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A tab restored from its recovery copy tells its editor frame so: the PDF editor asks before
// it saves an XFA form it had rewritten (docs/spec/pdf-xfa-warning.md).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ context: undefined as { unsaved?: boolean } | undefined }))
vi.mock('../src/artboard-island.ts', () => ({
  mountEditor: (_root: HTMLElement, context: { unsaved?: boolean }) => {
    state.context = context
    return Promise.resolve({ save: vi.fn(), dispose: vi.fn() })
  },
}))
vi.mock('../src/style-service', () => ({
  designService: () => ({}),
  stylePickerService: async () => ({}),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('an editor frame is told that its file opened unsaved, or only to be converted', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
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
          unsaved: true,
          conversion: true,
          ai: false,
          agentSessionId: 's',
        },
      }),
    )
    await vi.waitFor(() => expect(state.context).toBeDefined())
    expect(state.context).toMatchObject({ unsaved: true, conversion: true })
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
}, 30_000)
