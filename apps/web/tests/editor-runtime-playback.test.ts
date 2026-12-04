// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The tab's playback control across the editor frame (docs/spec/shell.md, Playback control
// on the tab): the frame sends the editor's report with its detail and passes the tab's
// commands to the editor.
import { MessageChannel } from 'node:worker_threads'
import { expect, it, vi } from 'vitest'
import type { EditorContext } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  playback: vi.fn(),
  context: undefined as EditorContext | undefined,
}))
vi.mock('../src/artboard-island.ts', () => ({
  mountEditor: (_root: HTMLElement, context: EditorContext) => {
    f.context = context
    return Promise.resolve({ save: vi.fn(), dispose: vi.fn(), playback: f.playback })
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

it("an editor frame sends the playback detail and passes the tab's commands", async () => {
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
    const detail = { paused: false, position: 2, length: 9, seekable: true }
    f.context!.onPlaying!(true, detail)
    await vi.waitFor(() =>
      expect(replies).toContainEqual({ type: 'playing', playing: true, detail }),
    )
    f.context!.onPlaying!(true)
    await vi.waitFor(() => expect(replies).toContainEqual({ type: 'playing', playing: true }))
    channel.port1.postMessage({ type: 'playback', command: { action: 'seek', position: 4 } })
    await vi.waitFor(() => expect(f.playback).toHaveBeenCalledWith({ action: 'seek', position: 4 }))
    channel.port1.postMessage({ type: 'playback', command: { action: 'pause' } })
    await vi.waitFor(() => expect(f.playback).toHaveBeenLastCalledWith({ action: 'pause' }))
    // an Escape in the editor reaches the shell (its popover closes); the editor keeps it
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    window.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(false)
    await vi.waitFor(() => expect(replies).toContainEqual({ type: 'escape' }))
  } finally {
    channel.port1.close()
    channel.port2.close()
    vi.unstubAllGlobals()
  }
})
