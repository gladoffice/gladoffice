// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An island editor learns about a finished save through EditorHandle.saved, as an
// editor in the shell page does (Design and Slides keep the saved name and id), and
// about a long save through the `gladoffice-saving` event (docs/spec/shell.md, Tabs ›
// Saving shows on the tab).
import { MessageChannel } from 'node:worker_threads'
import { afterAll, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'

const state = vi.hoisted(() => ({ saved: vi.fn(), save: vi.fn(), mounted: false }))
vi.mock('../src/artboard-island.ts', () => ({
  mountEditor: async () => {
    state.mounted = true
    return { save: state.save, saved: state.saved, dispose: vi.fn() }
  },
}))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

const channel = new MessageChannel()
let started: Promise<void> | undefined
/** the island runtime, initialized once for this file's tests */
function initialized(): Promise<void> {
  return (started ??= (async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }))
    document.body.innerHTML = '<div id="editor-root"></div>'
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
    await vi.waitFor(() => expect(state.mounted).toBe(true))
  })())
}
afterAll(() => {
  channel.port1.close()
  channel.port2.close()
  vi.unstubAllGlobals()
})

it('an island editor hears about the saved file through its handle and the save event', async () => {
  const events: unknown[] = []
  window.addEventListener('gladoffice-save-complete', (event) =>
    events.push((event as CustomEvent).detail),
  )
  await initialized()
  const file: OfficeFile = {
    id: 'poster',
    name: 'Poster v2.glad',
    bytes: new Uint8Array([123, 125]),
    mimeType: 'application/json',
    lastModified: 1,
  }
  channel.port1.postMessage({ type: 'saved', file, clean: true })
  await vi.waitFor(() => expect(state.saved).toHaveBeenCalledOnce())
  expect(state.saved.mock.calls[0]![0]).toMatchObject({ id: 'poster', name: 'Poster v2.glad' })
  // editors that listen for the event (Docs, Sheets, PDF) still get it, with `clean`
  expect(events).toEqual([expect.objectContaining({ clean: true })])
})

it('the saving message reaches the editor frame as an event', async () => {
  const events: unknown[] = []
  window.addEventListener('gladoffice-saving', (event) =>
    events.push((event as CustomEvent).detail),
  )
  await initialized()
  channel.port1.postMessage({ type: 'saving', status: 'Saving…' })
  channel.port1.postMessage({ type: 'saving' })
  await vi.waitFor(() => expect(events).toHaveLength(2))
  expect(events).toEqual([{ status: 'Saving…' }, {}])
})

/** the shell's end of the channel: the editor's answer to `serialize` */
function serialized(requestId: string): Promise<unknown> {
  return new Promise((resolve) => {
    // a Node port hands its listeners the message itself
    const listen = (data: { type: string; requestId?: string }) => {
      if (data.type !== 'serialized' || data.requestId !== requestId) return
      channel.port1.off('message', listen)
      resolve(data)
    }
    channel.port1.on('message', listen)
  })
}

it('the island gives the editor its own captured bytes with the saved file', async () => {
  // docs/spec/quality.md, Saves and opens off the page: `saved` names the capture
  await initialized()
  state.saved.mockClear()
  const events: { file: OfficeFile }[] = []
  window.addEventListener('gladoffice-save-complete', (event) =>
    events.push((event as CustomEvent).detail),
  )
  const bytes = new Uint8Array([1, 2, 3])
  state.save.mockResolvedValueOnce({
    id: 'poster',
    name: 'Poster.glad',
    bytes,
    mimeType: 'application/json',
    lastModified: 1,
  })
  const answer = serialized('save-1')
  channel.port1.postMessage({ type: 'serialize', requestId: 'save-1' })
  await answer
  const file = {
    id: 'poster',
    name: 'Poster v3.glad',
    mimeType: 'application/json',
    lastModified: 2,
  }
  channel.port1.postMessage({ type: 'saved', file, capture: 'save-1', clean: true })
  await vi.waitFor(() => expect(state.saved).toHaveBeenCalledOnce())
  expect(state.saved.mock.calls[0]![0]).toEqual({ ...file, bytes })
  expect(state.saved.mock.calls[0]![0].bytes).toBe(bytes)
  expect(events.at(-1)?.file.bytes).toBe(bytes)
})

it('a saved message for a capture the island no longer keeps reaches no editor', async () => {
  await initialized()
  state.saved.mockClear()
  const events: unknown[] = []
  window.addEventListener('gladoffice-saving', (event) => events.push(event))
  const file = { id: 'poster', name: 'Poster.glad', mimeType: 'application/json', lastModified: 2 }
  channel.port1.postMessage({ type: 'saved', file, capture: 'gone', clean: true })
  channel.port1.postMessage({ type: 'saving' })
  // the message after it arrives, so this one has been handled
  await vi.waitFor(() => expect(events).toHaveLength(1))
  expect(state.saved).not.toHaveBeenCalled()
})
