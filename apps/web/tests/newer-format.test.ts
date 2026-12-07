// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A file of a newer version (docs/spec/shell.md): every reader's one error for a higher
// major reaches the tab as data, so the shell words it once; a file an editor opens
// read-only from what it reads of it is never saved over.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { NewerFormatError } from '@gladoffice/platform/newer-format'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: vi.fn(async (_key: string, fallback: unknown) => fallback), set: vi.fn() },
    autosave: { put: vi.fn(), remove: vi.fn(), get: vi.fn(), list: vi.fn(async () => []) },
    files: { save: vi.fn(), recent: vi.fn(async () => []), get: vi.fn(async () => undefined) },
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const newer = { format: 'glad', fileSchema: 7, appSchema: 6 }
const file: OfficeFile = {
  id: 'future',
  name: 'Future.glad',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/vnd.gladoffice.design+zip',
  lastModified: 1,
}
let workspace: typeof import('../src/lib/workspace.svelte')

beforeEach(async () => {
  vi.resetModules()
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

const loader = (mount: (context: EditorContext) => Promise<EditorHandle>) => async () => ({
  mountEditor: (_container: HTMLElement, context: EditorContext) => mount(context),
})

it("a newer file's failure shows the translated newer-file panel with a link to get the latest version", async () => {
  const tab = workspace.createTab('design', file)
  await workspace.mountInPage(
    tab,
    document.createElement('div'),
    loader(async () => {
      throw new NewerFormatError(newer)
    }),
  )
  // the panel says the shell's own sentences from `newerFormat`, never this English one
  expect(tab.failure).toMatch(/^This design was made with a newer GladOffice/)
  expect(tab.newerFormat).toEqual(newer)
  expect(tab.mounted).toBe(false)
})

it('a failure the editor wrapped is still a newer file', async () => {
  const tab = workspace.createTab('music', { ...file, name: 'Song.gladmusic' })
  await workspace.mountInPage(
    tab,
    document.createElement('div'),
    loader(async () => {
      const cause = new NewerFormatError({ format: 'gladmusic', fileSchema: 3, appSchema: 2 })
      throw new Error('Song.gladmusic could not be opened as a music score', { cause })
    }),
  )
  expect(typeof tab.failure).toBe('string')
  expect(tab.newerFormat).toEqual({ format: 'gladmusic', fileSchema: 3, appSchema: 2 })
})

it('a newer file opened read-only shows the strip and its first save asks where', async () => {
  const tab = workspace.createTab('svg', { ...file, name: 'Future.svg' })
  await workspace.mountInPage(
    tab,
    document.createElement('div'),
    loader(async (context) => {
      context.onNewerFormat?.({ format: 'glad-svg', fileSchema: 2, appSchema: 1 })
      return { save: vi.fn(), dispose: vi.fn() } as unknown as EditorHandle
    }),
  )
  expect(tab.mounted).toBe(true)
  expect(tab.failure).toBeUndefined()
  expect(tab.newerFormat).toEqual({ format: 'glad-svg', fileSchema: 2, appSchema: 1 })
  // its file becomes its seed: never saved over, the first Save asks where
  expect(tab.file).toBeUndefined()
  expect(tab.seed).toBeDefined()
})

it('any other failure keeps its own words and no newer-file panel', async () => {
  const tab = workspace.createTab('design', file)
  await workspace.mountInPage(
    tab,
    document.createElement('div'),
    loader(async () => {
      throw new Error('Not a valid .glad design file: no pages')
    }),
  )
  expect(tab.failure).toBe('Not a valid .glad design file: no pages')
  expect(tab.newerFormat).toBeUndefined()
})
