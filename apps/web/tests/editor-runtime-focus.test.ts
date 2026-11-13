// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's focus request that reaches an island while its editor loads is kept: the
// editor takes the focus as it mounts, before it reports mounted (docs/spec/video.md, 2,
// First key).
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'

const events: string[] = []
let mounted: (handle: unknown) => void = () => {}

vi.mock('../../../packages/artboard/src/island.ts', () => ({
  mountEditor: () => new Promise((resolve) => (mounted = resolve)),
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it('a focus asked while the editor loads is taken as it mounts, before mounted', async () => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  document.body.innerHTML = '<div id="editor-root"></div>'
  const channel = new MessageChannel()
  channel.port1.on('message', (data: { type: string }) => {
    if (data.type === 'mounted') events.push('mounted')
  })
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
    channel.port1.postMessage({ type: 'focus' })
    // the request has reached the loading editor: nothing to focus yet
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(events).toEqual([])
    mounted({ focus: () => events.push('focus'), dispose() {} })
    await vi.waitFor(() => expect(events).toEqual(['focus', 'mounted']))
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
}, 30_000)
