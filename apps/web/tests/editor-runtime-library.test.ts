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

it('a library-insert message reaches the editor handle', async () => {
  await initialized()
  const item: LibraryInsertItem = { library: 'sounds', sound: 'click', name: 'Click' }
  channel.port1.postMessage({ type: 'library-insert', item, id: 'i1' })
  await vi.waitFor(() => expect(state.insert).toHaveBeenCalledOnce())
  expect(state.insert.mock.calls[0]![0]).toEqual(item)
})

it('a read-only message during the preparation refuses the item', async () => {
  await initialized()
  const step = vi.fn(() => true)
  let release: (() => void) | undefined
  state.insert.mockImplementationOnce(
    () => new Promise<() => boolean>((done) => (release = () => done(step))),
  )
  const item: LibraryInsertItem = { library: 'sounds', sound: 'pop', name: 'Pop' }
  sent.length = 0
  channel.port1.postMessage({ type: 'library-insert', item, id: 'i2' })
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  // another window takes the file while the editor prepares the item
  channel.port1.postMessage({ type: 'read-only', readOnly: true })
  await vi.waitFor(() => expect(document.body.inert).toBe(true))
  release!()
  await vi.waitFor(() => expect(sent).toContainEqual({ type: 'library-refused', id: 'i2' }))
  expect(step).not.toHaveBeenCalled()
  channel.port1.postMessage({ type: 'read-only', readOnly: false })
  await vi.waitFor(() => expect(document.body.inert).toBe(false))
})
