// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An outside agent's `live save` through the shell control into a git folder: the tab turns
// clean only while closing the window already waits for its version (docs/spec/git-folder.md,
// Saving).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorHandle, GitFolderHost, OfficeFile } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
    fromFile: vi.fn(async (file: File) => ({
      id: `stored-${file.name}`,
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      mimeType: file.type,
      lastModified: 2,
    })),
    forget: vi.fn(async () => {}),
    path: vi.fn((): string | undefined => undefined),
  },
  git: {
    folders: vi.fn(async () => ['/work']),
    folderOf: vi.fn(async (path: string): Promise<string | null> =>
      path.startsWith('/work/') ? '/work' : null,
    ),
    changes: vi.fn(async () => ['']),
    commit: vi.fn(
      async (_path: string, _message: string, _files?: ReadonlyMap<string, Uint8Array>) => 'c1',
    ),
  },
  notify: vi.fn(),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    app: 'desktop',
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
    files: f.files,
    gitFolder: f.git as unknown as GitFolderHost,
  },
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
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
let host: typeof import('../src/lib/control-host.svelte')
let shell: typeof import('../src/git-folder/shell')
const source: OfficeFile = {
  id: 'report',
  name: 'Report.svg',
  bytes: new Uint8Array([1]),
  mimeType: 'image/svg+xml',
  lastModified: 1,
}
const written = new Uint8Array([9])

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
  host = await import('../src/lib/control-host.svelte')
  shell = await import('../src/git-folder/shell')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it("an outside agent's save marks the tab saved only inside the close hold", async () => {
  const tab = workspace.createTab('svg', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async () =>
      ({
        save: vi.fn(async () => ({ ...source, bytes: written })),
        dispose: vi.fn(),
      }) as unknown as EditorHandle,
  }))
  tab.dirty = true
  const control = host.createShellControl({ caller: 'bridge' })
  const delivered = (await control.call('document_save', { tabId: tab.id, deliver: 'bytes' })) as {
    ok: true
    value: { revision: string }
  }

  // the destination's folder is still being looked up when the window is asked to close
  const waiting: (() => void)[] = []
  const lookup = f.git.folderOf.getMockImplementation()!
  f.git.folderOf.mockImplementation((path: string) =>
    new Promise<void>((resolve) => waiting.push(resolve)).then(() => lookup(path)),
  )
  let marked = false
  const closed: boolean[] = []
  f.notify.mockImplementation((message: unknown) => {
    // Saved is shown as the tab turns clean: a close from that moment waits
    if (message !== 'savedName' || marked) return
    marked = true
    void shell.versionsSettled().then(() => closed.push(true))
  })
  const marking = control.call('document_mark_saved', {
    tabId: tab.id,
    name: 'Report.svg',
    revision: delivered.value.revision,
    path: '/work/Report.svg',
  })
  await vi.waitFor(() => expect(waiting).toHaveLength(1))
  expect(marked, 'the tab was marked saved').toBe(true)
  expect(tab.dirty).toBe(false)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(closed, 'a close waits for the version still to be made').toEqual([])

  f.git.folderOf.mockImplementation(lookup)
  waiting.splice(0).forEach((resolve) => resolve())
  expect(await marking).toEqual({
    ok: true,
    value: { saved: true, name: 'Report.svg', dirty: false },
  })
  await vi.waitFor(() => expect(closed).toEqual([true]))
  expect(f.git.commit).toHaveBeenCalledTimes(1)
  const [path, message, files] = f.git.commit.mock.calls[0]!
  expect(path).toBe('/work/Report.svg')
  expect(message).toMatch(/^AI:/)
  expect(files?.get('')).toEqual(written)
})
