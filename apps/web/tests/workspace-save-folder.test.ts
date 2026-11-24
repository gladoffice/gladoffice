// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A design's folder form in the shell (docs/spec/shell.md, Files › Folders): Save As offers
// the .glad ZIP and the folder for git where folders can be written, and the File menu offers
// Open folder… to a design tab there.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorCapture,
  EditorHandle,
  EditorKind,
  EditorSaveOptions,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  folders: true,
  isFolder: false,
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown, _options?: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
    folders: () => f.folders,
    isFolder: vi.fn(async () => f.isFolder),
  },
  askSaveFormat: vi.fn(),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const poster: OfficeFile = {
  id: 'poster',
  name: 'Poster.glad',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/vnd.gladoffice.design+zip',
  lastModified: 1,
}
let save: ReturnType<typeof vi.fn<(options?: EditorSaveOptions) => Promise<EditorCapture>>>

async function mounted(kind: EditorKind = 'design') {
  const tab = workspace.createTab(kind, poster)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({ save, dispose: vi.fn() }),
  }))
  expect(tab.mounted).toBe(true)
  return tab
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  f.folders = true
  f.isFolder = false
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  save = vi.fn(async () => ({ ...poster }))
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it("a design tab's Save As offers the folder type only where folders can be written", async () => {
  const tab = await mounted()
  f.askSaveFormat.mockImplementation(async (_name: string, formats: SaveFormat[]) => formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  const [, offered, current] = f.askSaveFormat.mock.calls[0]!
  expect((offered as SaveFormat[]).map((format) => format.id)).toEqual(['glad', 'glad-folder'])
  expect((current as SaveFormat).id).toBe('glad')
  // the editor captures its usual ZIP; the platform writes the folder
  expect(save.mock.calls[0]![0]?.format).toBeUndefined()
  expect(f.files.save).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Poster.glad' }),
    expect.objectContaining({ saveAs: true, folder: true }),
  )
  // one document in two forms: the tab is not reopened
  expect(workspace.workspace.tabs).toContain(tab)
  expect(tab.dirty).toBe(false)

  // where folders cannot be written, Save As asks no type
  f.folders = false
  f.askSaveFormat.mockClear()
  f.files.save.mockClear()
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  expect(f.files.save.mock.calls[0]![1]).not.toHaveProperty('folder')
})

it('Save As preselects the folder type for a design kept as a folder', async () => {
  f.isFolder = true
  const tab = await mounted()
  f.askSaveFormat.mockImplementation(
    async (_n: string, _f: SaveFormat[], current: SaveFormat) => current,
  )
  await workspace.saveTab(tab, true)
  expect((f.askSaveFormat.mock.calls[0]![2] as SaveFormat).id).toBe('glad-folder')
})

it('the File menu offers Open folder only to a design tab where folders can be opened', async () => {
  const design = await mounted('design')
  expect(workspace.fileMenuState(design).openFolder).toBe('openFolderMenu')
  f.folders = false
  expect(workspace.fileMenuState(design).openFolder).toBeUndefined()
  f.folders = true
  const docs = workspace.createTab('docs')
  expect(workspace.fileMenuState(docs).openFolder).toBeUndefined()
  // a deck is a design too
  const deck = workspace.createTab('slides')
  expect(workspace.fileMenuState(deck).openFolder).toBe('openFolderMenu')
})
