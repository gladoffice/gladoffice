// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Closing never cancels silently (docs/spec/shell.md, Long actions): an editor reports a
// running action through `EditorContext.onBusy`; closing its tab asks first.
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
  askSaveFormat: vi.fn(),
  notify: vi.fn(),
  askConfirm: vi.fn(async (_text: { title: string; message: string; confirm: string }) => false),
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
  askConfirm: f.askConfirm,
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { error?: string }) =>
    params?.error ? `${key}: ${params.error}` : key,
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

it('closing a tab whose editor reports a running action asks first, and Cancel keeps it', async () => {
  const tab = workspace.createTab('music', file)
  const contexts: EditorContext[] = []
  const load = async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      contexts.push(ctx)
      return { save: vi.fn(), dispose: vi.fn() }
    },
  })
  await workspace.mountInPage(tab, document.createElement('div'), load)
  contexts[0]!.onBusy!('The MP3 export is still running.')
  expect(tab.busy).toBe('The MP3 export is still running.')

  // Cancel keeps the tab
  await workspace.closeTab(tab)
  expect(f.askConfirm).toHaveBeenCalledOnce()
  expect(f.askConfirm.mock.calls[0]![0]).toEqual({
    title: 'closeTab',
    message: 'The MP3 export is still running.',
    confirm: 'linkedCloseAnyway',
  })
  expect(workspace.workspace.tabs).toContain(tab)

  // the action ended: no question
  contexts[0]!.onBusy!(null)
  expect(tab.busy).toBeNull()
  contexts[0]!.onBusy!('The MP3 export is still running.')
  // a reloaded editor starts with nothing running, and the old one is no longer heard
  await workspace.mountInPage(tab, document.createElement('div'), load)
  expect(tab.busy).toBeNull()
  contexts[0]!.onBusy!('stale')
  expect(tab.busy).toBeNull()

  // Close anyway closes
  contexts[1]!.onBusy!('The WAV export is still running.')
  f.askConfirm.mockResolvedValueOnce(true)
  await workspace.closeTab(tab)
  expect(f.askConfirm).toHaveBeenCalledTimes(2)
  expect(workspace.workspace.tabs).not.toContain(tab)
})

it('an AI close with discard does not ask about a running action', async () => {
  const tab = workspace.createTab('music', file)
  let context: EditorContext | undefined
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      return { save: vi.fn(), dispose: vi.fn() }
    },
  }))
  context!.onBusy!('The MP3 export is still running.')
  await workspace.closeTab(tab, { discard: true })
  expect(f.askConfirm).not.toHaveBeenCalled()
  expect(workspace.workspace.tabs).not.toContain(tab)
})

it('an in-page editor hears that its file exists nowhere yet', async () => {
  const contexts: EditorContext[] = []
  const load = async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      contexts.push(ctx)
      return { save: vi.fn(), dispose: vi.fn() }
    },
  })
  const saved = workspace.createTab('music', file)
  await workspace.mountInPage(saved, document.createElement('div'), load)
  expect(contexts[0]!.unsaved).toBeFalsy()
  const copy = workspace.createTab('music', { ...file, id: 'copy' })
  copy.seedFromFile()
  await workspace.mountInPage(copy, document.createElement('div'), load)
  expect(contexts[1]!.unsaved).toBe(true)
})
