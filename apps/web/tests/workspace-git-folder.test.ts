// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Git folders through the shell's real save, restore and stop (docs/spec/git-folder.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  EditorKind,
  GitFolderHost,
  OfficeFile,
} from '@gladoffice/platform'

const f = vi.hoisted(() => {
  const folders = new Set<string>(['/work'])
  // what the document on disk holds, as the git layer's digest
  const disk = { digest: 'd1' }
  return {
    folders,
    disk,
    files: {
      save: vi.fn(async (file: unknown, _options?: unknown) => file),
      export: vi.fn(),
      recent: vi.fn(async () => []),
      lastSaveResult: vi.fn(),
      get: vi.fn(async (): Promise<unknown> => undefined),
      forget: vi.fn(async () => {}),
      rename: vi.fn(async (): Promise<string> => 'none'),
      path: vi.fn((id: string): string | undefined => `/work/${id}`),
      remember: vi.fn(async (_file: unknown) => {}),
    },
    git: {
      folders: vi.fn(async () => [...folders]),
      pickFolder: vi.fn(async (): Promise<string | null> => null),
      enable: vi.fn(async () => '/work'),
      disable: vi.fn(async (path: string) => {
        for (const folder of folders) if (path.startsWith(folder)) folders.delete(folder)
        return '/work'
      }),
      folderOf: vi.fn(
        async (path: string) => [...folders].find((folder) => path.startsWith(folder)) ?? null,
      ),
      changes: vi.fn(async (_path: string) => ['']),
      commit: vi.fn(
        async (
          _path: string,
          _message: string,
          _files?: ReadonlyMap<string, Uint8Array>,
        ): Promise<string | null> => 'c1',
      ),
      digest: vi.fn(async (_path: string) => disk.digest),
      log: vi.fn(async () => [{ id: 'c1', time: 1, message: 'Save: report' }]),
      read: vi.fn(async () => new Map([['', new Uint8Array([7])]])),
      compare: vi.fn(async () => ({ added: [], changed: [''], removed: [] })),
      setNote: vi.fn(async () => {}),
      restore: vi.fn(
        async (
          _path: string,
          _version: string,
          _before: string,
          _after: string,
        ): Promise<string | null> => null,
      ),
    },
    store: {
      record: vi.fn(async (_saved: unknown, _replaced?: Promise<unknown>) => {}),
      forget: vi.fn(async () => {}),
      read: vi.fn(),
      list: vi.fn(async () => []),
    },
    askClose: vi.fn(async () => 'discard'),
    askConfirm: vi.fn(async () => true),
    notify: vi.fn(),
    ui: {} as { versionHistory?: string },
  }
})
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
      get: vi.fn(),
      list: vi.fn(async () => []),
    },
    files: f.files,
    gitFolder: f.git as unknown as GitFolderHost,
  },
}))
vi.mock('../src/versions/store', () => ({ versionStore: () => f.store }))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: f.askClose,
  askConfirm: f.askConfirm,
  askText: vi.fn(async () => undefined),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
  askBridgeApproval: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: f.ui }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
let shell: typeof import('../src/git-folder/shell')
const source: OfficeFile = {
  id: 'report',
  name: 'Report.svg',
  bytes: new Uint8Array([1]),
  mimeType: 'image/svg+xml',
  lastModified: 1,
}
async function mounted(kind: EditorKind = 'svg', file: OfficeFile = source) {
  const tab = workspace.createTab(kind, file)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, _context: EditorContext) =>
      ({
        save: vi.fn(async (): Promise<EditorCapture> => ({ ...file, bytes: new Uint8Array([2]) })),
        dispose: vi.fn(),
      }) as unknown as EditorHandle,
  }))
  expect(tab.mounted).toBe(true)
  return tab
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  f.folders.clear()
  f.folders.add('/work')
  f.files.path.mockImplementation((id: string) => `/work/${id}`)
  f.files.save.mockImplementation(async (file: unknown) => file)
  f.git.commit.mockImplementation(async () => 'c1')
  f.git.pickFolder.mockImplementation(async () => null)
  f.disk.digest = 'd1'
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
  shell = await import('../src/git-folder/shell')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it('a save in a git folder commits with the generated message and keeps no local version', async () => {
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  // the version holds the bytes the save produced, never a later re-read of the disk
  expect(f.git.commit).toHaveBeenCalledWith(
    '/work/report',
    'Save: Report.svg',
    new Map([['', new Uint8Array([2])]]),
  )
  expect(f.store.record).not.toHaveBeenCalled()
  expect(tab.inGitFolder).toBe(true)
})

it('an AI save writes only while the disk holds what the tab last read or wrote', async () => {
  const tab = await mounted()
  await settle()
  // another program wrote the document since the tab opened it
  f.disk.digest = 'other'
  tab.dirty = true
  expect(await workspace.saveTab(tab, false, { agent: true, message: 'AI: x' })).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.notify).toHaveBeenCalledWith(expect.any(Function), true)
  // the user's own save writes; what it wrote is the new baseline
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  tab.dirty = true
  expect(await workspace.saveTab(tab, false, { agent: true, message: 'AI: x' })).toBe(true)
  await settle()
  expect(f.git.commit).toHaveBeenLastCalledWith(
    '/work/report',
    'AI: x',
    new Map([['', new Uint8Array([2])]]),
  )
})

it('turning history on commits the document on disk as it is and writes nothing', async () => {
  f.folders.clear()
  const tab = await mounted()
  tab.dirty = true
  f.git.pickFolder.mockImplementation(async () => '/work')
  f.git.enable.mockImplementationOnce(async () => {
    f.folders.add('/work')
    return '/work'
  })
  expect(await shell.enableGitFolder(tab)).toBe(true)
  expect(f.git.commit).toHaveBeenCalledWith('/work/report', 'Save: Report.svg')
  expect(f.files.save).not.toHaveBeenCalled()
  expect(tab.dirty).toBe(true)
  // a refusal says the native reason
  f.git.enable.mockRejectedValueOnce(new Error('The repository filters files.'))
  expect(await shell.enableGitFolder(tab)).toBe(false)
  expect(f.notify.mock.calls.at(-1)![0]()).toBe('The repository filters files.')
})

it('a save outside a git folder keeps a local version as before', async () => {
  f.folders.clear()
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  expect(f.store.record).toHaveBeenCalledOnce()
  expect(f.git.commit).not.toHaveBeenCalled()
})

it("Save As commits in the destination's history folder", async () => {
  // the tab's file is outside; Save As writes it into a folder with history
  f.files.path.mockImplementation((id: string) => (id === 'report' ? '/elsewhere/a' : undefined))
  const tab = await mounted()
  f.files.save.mockImplementationOnce(async (file: unknown) => {
    f.files.path.mockImplementation(() => '/work/Copy.svg')
    return { ...(file as OfficeFile), name: 'Copy.svg' }
  })
  expect(await workspace.saveTab(tab, true)).toBe(true)
  await settle()
  expect(f.git.commit).toHaveBeenCalledWith('/work/Copy.svg', 'Save: Copy.svg', expect.any(Map))
  expect(f.store.record).not.toHaveBeenCalled()
})

it("a save's write waits for the version of the save before it", async () => {
  const tab = await mounted()
  let release!: () => void
  f.git.commit.mockImplementationOnce(
    () => new Promise((resolve) => (release = () => resolve('c1'))),
  )
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  expect(f.files.save).toHaveBeenCalledTimes(1)
  tab.dirty = true
  const second = workspace.saveTab(tab)
  await settle()
  // the first version is still being made: the second write has not happened
  expect(f.files.save).toHaveBeenCalledTimes(1)
  release()
  expect(await second).toBe(true)
  expect(f.files.save).toHaveBeenCalledTimes(2)
})

it('a ZIP package becomes its folder only when the user agrees; an AI save never converts it', async () => {
  const deck: OfficeFile = { ...source, id: 'deck', name: 'Deck.glad', mimeType: 'x' }
  const tab = await mounted('slides', deck)
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save.mock.calls[0]![1]).not.toHaveProperty('unpack')
  // declined once, not asked again this session
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(1)

  const other = await mounted('slides', { ...deck, id: 'deck2', name: 'Deck2.glad' })
  expect(await workspace.saveTab(other, false, { agent: true })).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(1)
  expect(f.files.save.mock.calls.at(-1)![1]).not.toHaveProperty('unpack')
  expect(await workspace.saveTab(other)).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(2)
  // the swap replaces exactly what the tab last read or wrote there (the disk's digest then)
  expect(f.files.save.mock.calls.at(-1)![1]).toMatchObject({ unpack: { expected: 'd1' } })
})

it('Restore asks first, and replaces nothing when the tab changed after the prompt', async () => {
  const tab = await mounted()
  const version = { id: 'c0', time: 5, message: 'Save: Report.svg' }
  // declined: nothing is read, written or committed
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await shell.restoreGitVersion(tab, '/work/report', version, 'then')).toBeUndefined()
  expect(f.git.restore).not.toHaveBeenCalled()

  // an edit while the version loads: the restore stops before the write
  f.git.read.mockImplementationOnce(async () => {
    tab.generation++
    tab.dirty = true
    return new Map([['', new Uint8Array([7])]])
  })
  await expect(shell.restoreGitVersion(tab, '/work/report', version, 'then')).rejects.toThrow(
    'gitChangedMeanwhile',
  )
  expect(f.git.restore).not.toHaveBeenCalled()
  expect(workspace.workspace.tabs).toContain(tab)
  tab.dirty = false

  // the native side keeps what is on disk, writes and commits; then the tab reopens
  const next = await shell.restoreGitVersion(tab, '/work/report', version, 'then')
  expect(f.git.restore).toHaveBeenCalledWith(
    '/work/report',
    'c0',
    'Save: Report.svg',
    'Restore to then version',
  )
  expect(next).not.toBe(tab)
  expect(next!.file!.bytes).toEqual(new Uint8Array([7]))
  // the stored copy follows the disk, written by the restore
  expect(f.files.remember).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'report', bytes: new Uint8Array([7]) }),
  )

  // the version is on disk but its commit failed: said, and the tab still follows the disk
  f.git.restore.mockResolvedValueOnce('no version of the restore was made')
  const again = await shell.restoreGitVersion(next!, '/work/report', version, 'then')
  expect(f.notify.mock.calls.at(-1)![0]()).toBe('no version of the restore was made')
  expect(again!.file!.bytes).toEqual(new Uint8Array([7]))

  // a refused swap (the disk changed) leaves the tab open on what it had
  f.git.restore.mockRejectedValueOnce(new Error('changed on disk since GladOffice read it'))
  await expect(shell.restoreGitVersion(again!, '/work/report', version, 'then')).rejects.toThrow(
    'changed on disk',
  )
  expect(workspace.workspace.tabs).toContain(again)
})

it("an outside agent's edits are a version only while the folder keeps history and no save covered them", async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    const tab = await mounted()
    const save = vi.fn(async () => true)
    // a save covers the pending edits: no `AI:` version for them later
    tab.dirty = true
    shell.noteOutsideEdit(tab, 'design_apply', save)
    shell.savedOutsideEdits(tab)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).not.toHaveBeenCalled()
    // the folder stopped keeping history before the edits rested: no save at all
    shell.noteOutsideEdit(tab, 'design_apply', save)
    f.folders.clear()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).not.toHaveBeenCalled()
    // in a folder with history, with changes: its own version
    f.folders.add('/work')
    shell.noteOutsideEdit(tab, 'design_apply', save)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).toHaveBeenCalledWith(tab, 'AI: outside agent (design_apply)')
  } finally {
    vi.useRealTimers()
  }
})

it('an AI save outside a git folder writes nothing', async () => {
  f.folders.clear()
  const tab = await mounted()
  tab.dirty = true
  expect(await workspace.saveTab(tab, false, { agent: true, message: 'AI: x' })).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
})

it('Stop keeping history: later saves keep local versions and the history stays', async () => {
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  await shell.disableGitFolder(tab)
  expect(f.git.disable).toHaveBeenCalledWith('/work/report')
  expect(tab.inGitFolder).toBe(false)
  f.git.commit.mockClear()
  tab.dirty = true
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  expect(f.git.commit).not.toHaveBeenCalled()
  expect(f.store.record).toHaveBeenCalledOnce()
  // nothing removed the folder's history: its versions are still listed
  expect(await f.git.log()).toHaveLength(1)
})
