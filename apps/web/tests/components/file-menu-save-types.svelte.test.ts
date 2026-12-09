// SPDX-License-Identifier: Apache-2.0
// docs/spec/command-search.md, Save as and export types: an editor mounted in the page (Image,
// Audio, Music, Code) hands its Save As types to the File menu offer the shell keeps for the
// active tab, as an island's frame gets them, so its search lists "Save as <type>".
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorHandle, OfficeFile, SaveFormat } from '@gladoffice/platform'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    autosave: {
      put: async () => {},
      remove: async () => {},
      get: async () => {},
      list: async () => [],
    },
    files: { recent: async () => [], get: async () => undefined },
  },
}))
vi.mock('../../src/lib/theme.svelte', () => ({
  theme: { choice: 'light', effective: 'light' },
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const workspace = await import('../../src/lib/workspace.svelte')

const picture: OfficeFile = {
  id: 'photo',
  name: 'photo.png',
  bytes: new Uint8Array([137]),
  mimeType: 'image/png',
  lastModified: 1,
}
const formats: SaveFormat[] = [
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'webp', extensions: ['webp'], mimeType: 'image/webp' },
]

afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) await workspace.closeTab(tab)
})

it("a page editor's Save As types reach the File menu offer once it has mounted", async () => {
  const tab = workspace.createTab('image', picture)
  let offered: unknown
  const stop = $effect.root(() => {
    $effect(() => {
      offered = workspace.fileMenuState(tab).saveTypes?.map((type) => type.id)
    })
  })
  flushSync()
  expect(offered).toBeUndefined()
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: async () => picture,
      saveFormats: () => formats,
      dispose: vi.fn(),
    }),
  }))
  flushSync()
  expect(offered).toEqual(['png', 'webp'])
  stop()
})
