// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An island that cannot start sends its error's stack with the message, so the failure
// panel's Copy error details can include it (docs/spec/quality.md, Bug reports).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

vi.mock('@gladoffice/docs/src/web/index.ts', () => ({
  mountEditor: async () => {
    const error = new Error('The engine could not start')
    error.stack = 'Error: The engine could not start\n    at mountEditor (docs.js:1:1)'
    throw error
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('an editor that fails to start sends its stack to the shell', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
  const messages: { type: string; message?: string; stack?: string }[] = []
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
    await vi.waitFor(() =>
      expect(messages.find((message) => message.type === 'failed')).toMatchObject({
        message: 'The engine could not start',
        stack: expect.stringContaining('at mountEditor (docs.js:1:1)'),
      }),
    )
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
