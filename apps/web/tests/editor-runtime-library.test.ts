// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An island editor opens the shell's libraries through EditorContext.openLibrary (an
// `open-library` message) and receives an insert-mode item as `library-insert`, handed to
// EditorHandle.insertLibraryItem (docs/spec/libraries.md, 5 and 7).
import { MessageChannel } from 'node:worker_threads'
import { afterAll, expect, it, vi } from 'vitest'
import type { EditorContext, LibraryInsertItem } from '@gladoffice/platform'

const state = vi.hoisted(() => ({
  insert: vi.fn(),
  context: undefined as EditorContext | undefined,
}))
vi.mock('../src/artboard-island.ts', () => ({
  mountEditor: async (_root: HTMLElement, context: EditorContext) => {
    state.context = context
    return { save: vi.fn(), insertLibraryItem: state.insert, dispose: vi.fn() }
  },
}))
const lexicon = vi.hoisted(() => ({ provided: vi.fn() }))
vi.mock('../src/library-search', () => ({ provideLibrarySearch: lexicon.provided }))
vi.mock('../src/focus-guard', () => ({
  installFocusGuard: () => ({ handOver: (run: () => void) => run() }),
}))

const channel = new MessageChannel()
const sent: unknown[] = []
channel.port1.on('message', (data: unknown) => sent.push(data))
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
    await vi.waitFor(() => expect(state.context).toBeDefined())
  })())
}
afterAll(() => {
  channel.port1.close()
  channel.port2.close()
  vi.unstubAllGlobals()
})

it('an island editor opens a library through an open-library message', async () => {
  await initialized()
  state.context!.openLibrary!('templates')
  state.context!.openLibrary!('pictures', { insert: true, into: 'background' })
  await vi.waitFor(() =>
    expect(sent.filter((m) => (m as { type: string }).type === 'open-library')).toHaveLength(2),
  )
  expect(sent.filter((m) => (m as { type: string }).type === 'open-library')).toEqual([
    { type: 'open-library', library: 'templates' },
    { type: 'open-library', library: 'pictures', insert: true, into: 'background' },
  ])
})

it("an editor frame provides the libraries' search lexicon to its agents", async () => {
  // review r6 P2: svg_asset_search for a Chinese word in Docs or PDF finds the assets
  // tagged with its English concept
  await initialized()
  await vi.waitFor(() => expect(lexicon.provided).toHaveBeenCalled())
})

it('a library-insert message reaches the editor handle', async () => {
  await initialized()
  const item: LibraryInsertItem = { library: 'sounds', sound: 'click', name: 'Click' }
  channel.port1.postMessage({ type: 'library-insert', item, id: 'i1' })
  await vi.waitFor(() => expect(state.insert).toHaveBeenCalledOnce())
  expect(state.insert.mock.calls[0]![0]).toEqual(item)
})

it("a frame runs a prepared item only on the shell's commit, decided on the shell's own lock", async () => {
  // review r5 P1: the frame's copy of the lock may lag; the shell's answer decides
  await initialized()
  const step = vi.fn(() => true)
  const prepared = (id: string) =>
    vi.waitFor(() => expect(sent).toContainEqual({ type: 'library-ready', id }))
  state.insert.mockImplementation(() => step)
  const item: LibraryInsertItem = { library: 'sounds', sound: 'pop', name: 'Pop' }
  sent.length = 0
  // the shell's lock moved while the item was prepared: the step never runs
  channel.port1.postMessage({ type: 'library-insert', item, id: 'i2' })
  await prepared('i2')
  expect(step).not.toHaveBeenCalled()
  channel.port1.postMessage({ type: 'library-commit', id: 'i2', run: false })
  await vi.waitFor(() => expect(sent).toContainEqual({ type: 'library-refused', id: 'i2' }))
  expect(step).not.toHaveBeenCalled()
  // still writable: it runs in the commit's handler, then the read-only message follows
  channel.port1.postMessage({ type: 'library-insert', item, id: 'i3' })
  await prepared('i3')
  channel.port1.postMessage({ type: 'library-commit', id: 'i3', run: true })
  channel.port1.postMessage({ type: 'read-only', readOnly: true })
  await vi.waitFor(() => expect(sent).toContainEqual({ type: 'library-taken', id: 'i3' }))
  expect(step).toHaveBeenCalledOnce()
  // a frame read-only already refuses at once
  channel.port1.postMessage({ type: 'library-insert', item, id: 'i4' })
  await vi.waitFor(() => expect(sent).toContainEqual({ type: 'library-refused', id: 'i4' }))
  channel.port1.postMessage({ type: 'read-only', readOnly: false })
  await vi.waitFor(() => expect(document.body.inert).toBe(false))
  state.insert.mockReset()
})
