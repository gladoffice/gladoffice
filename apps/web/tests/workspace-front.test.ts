// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Background tabs rest (docs/spec/shell.md, Tabs): the shell tells each editor whether its
// tab is in front, through `EditorContext.front` in the page and the `front` message in a frame.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(async (): Promise<unknown> => undefined),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  notify: vi.fn(),
  downloadEditor: vi.fn(async (_kind: string, _onProgress: (share: number) => void) => {}),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: f.downloadEditor,
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const file: OfficeFile = {
  id: 'song',
  name: 'Song.gladmusic',
  bytes: new Uint8Array([123]),
  mimeType: 'application/vnd.gladoffice.music+json',
  lastModified: 1,
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) await workspace.closeTab(tab)
  vi.unstubAllGlobals()
})

it('the shell tells each editor whether its tab is in front', async () => {
  const contexts: EditorContext[] = []
  const load = async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      contexts.push(ctx)
      return { save: vi.fn(), dispose: vi.fn() }
    },
  })
  const first = workspace.createTab('music', file)
  await workspace.mountInPage(first, document.createElement('div'), load)
  const a = contexts[0]!.front!
  expect(a.front).toBe(true)
  const seen: boolean[] = []
  a.watch((front) => seen.push(front))

  // a second tab comes to the front and the first goes behind
  const second = workspace.createTab('code')
  await workspace.mountInPage(second, document.createElement('div'), load)
  const b = contexts[1]!.front!
  expect([a.front, b.front]).toEqual([false, true])

  // Home in front puts every tab behind
  workspace.activate('home')
  expect([a.front, b.front]).toEqual([false, false])
  workspace.activate(first.id)
  expect([a.front, b.front]).toEqual([true, false])
  expect(seen).toEqual([false, true])

  // a tab opened in the background starts behind
  const third = workspace.createTab('code', undefined, undefined, false)
  await workspace.mountInPage(third, document.createElement('div'), load)
  expect(contexts[2]!.front!.front).toBe(false)

  // a framed editor hears it as the `front` message
  const sent: unknown[] = []
  third.channel = {
    postMessage: (message: unknown) => void sent.push(message),
  } as unknown as MessagePort
  workspace.activate(third.id)
  expect(sent).toContainEqual({ type: 'front', front: true })
  workspace.activate(first.id)
  expect(sent).toContainEqual({ type: 'front', front: false })
})

it("a tab opened behind loads its editor's likely parts only when it comes to the front", async () => {
  const { prefetchEditor } = await import('../src/prefetch')
  const load = async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({ save: vi.fn(), dispose: vi.fn() }),
  })
  const shown = workspace.createTab('code')
  await workspace.mountInPage(shown, document.createElement('div'), load)
  expect(prefetchEditor).toHaveBeenCalledWith('code')
  vi.mocked(prefetchEditor).mockClear()

  const behind = workspace.createTab('sheets', undefined, undefined, false)
  await workspace.mountInPage(behind, document.createElement('div'), load)
  expect(prefetchEditor).not.toHaveBeenCalled()
  workspace.activate(behind.id)
  expect(prefetchEditor).toHaveBeenCalledWith('sheets')
})
