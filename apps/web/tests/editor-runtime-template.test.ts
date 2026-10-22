// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A design started from a template preview opens in the language the preview chose
// (docs/spec/shell.md, Home › Templates › Preview language).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  context: undefined as { lang: string; template?: string; templateLang?: string } | undefined,
}))
vi.mock('../../../packages/artboard/src/island.ts', () => ({
  mountEditor: async (_root: HTMLElement, context: NonNullable<typeof state.context>) => {
    state.context = context
    return { save: vi.fn(), dispose: vi.fn() }
  },
}))
vi.mock('../src/style-service', () => ({
  designService: () => ({}),
  stylePickerService: async () => ({}),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('a template tab passes its chosen language to the editor', async () => {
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
          template: 'poster-kites',
          templateLang: 'zh-TW',
          ai: false,
          agentSessionId: 's',
        },
      }),
    )
    await vi.waitFor(() => expect(state.context).toBeDefined())
    // the interface stays English; the template opens in Traditional Chinese
    expect(state.context).toMatchObject({
      lang: 'en',
      template: 'poster-kites',
      templateLang: 'zh-TW',
    })
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
}, 30_000)
