// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A language switch that arrives while an island editor is still mounting reaches it
// once the mount finishes: switching is live (AGENTS.md, UI rules).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  setLang: vi.fn(),
  contextLang: undefined as string | undefined,
  finish: undefined as (() => void) | undefined,
}))
vi.mock('../../../packages/artboard/src/island.ts', () => ({
  mountEditor: (_root: HTMLElement, context: { lang: string }) => {
    state.contextLang = context.lang
    // the deck is still opening
    return new Promise((resolve) => {
      state.finish = () => resolve({ save: vi.fn(), setLang: state.setLang, dispose: vi.fn() })
    })
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('a language switch during mounting reaches the editor once it has mounted', async () => {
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
          kind: 'slides',
          theme: 'light',
          lang: 'en',
          ai: false,
          agentSessionId: 's',
        },
      }),
    )
    await vi.waitFor(() => expect(state.finish).toBeDefined())
    expect(state.contextLang).toBe('en')
    channel.port1.postMessage({ type: 'lang', lang: 'fr' })
    await vi.waitFor(() => expect(document.documentElement.lang).toBe('fr-FR'))
    // Docs and Sheets register their language listener partway through mounting
    const heard: unknown[] = []
    window.addEventListener('gladoffice-lang-changed', (event) =>
      heard.push((event as CustomEvent<{ lang: string }>).detail.lang),
    )
    state.finish!()
    await vi.waitFor(() => expect(replies).toContainEqual({ type: 'mounted' }))
    expect(state.setLang).toHaveBeenCalledWith('fr')
    expect(heard).toEqual(['fr'])
    expect(document.documentElement.lang).toBe('fr-FR')
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
}, 30_000)
