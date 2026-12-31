// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Git folders through the shell's real save, restore and stop (docs/spec/git-folder.md).
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isInputError } from '@gladoffice/platform/error-report'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  EditorKind,
  GitFolderHost,
  OfficeFile,
  SaveOptions,
} from '@gladoffice/platform'

const f = vi.hoisted(() => {
  const folders = new Set<string>(['/work'])
  return {
    folders,
    files: {
      save: vi.fn(async (file: unknown, _options?: unknown) => file),
      export: vi.fn(),
      recent: vi.fn(async () => []),
      lastSaveResult: vi.fn((_id: string): unknown => undefined),
      get: vi.fn(async (): Promise<unknown> => undefined),
      forget: vi.fn(async () => {}),
      rename: vi.fn(async (): Promise<string> => 'none'),
      path: vi.fn((id: string): string | undefined => `/work/${id}`),
      toFolder: vi.fn(
        async (_id: string, _path: string, _files: ReadonlyMap<string, Uint8Array>) => true,
      ),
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
      changes: vi.fn(async (_path: string, _files: ReadonlyMap<string, Uint8Array>) => ['']),
      commit: vi.fn(
        async (
          _path: string,
          _message: string,
          _files?: ReadonlyMap<string, Uint8Array>,
        ): Promise<string | null> => 'c1',
      ),
      log: vi.fn(async () => [{ id: 'c1', time: 1, message: 'Save: report' }]),
      read: vi.fn(async () => new Map([['', new Uint8Array([7])]])),
      compare: vi.fn(async () => ({ added: [], changed: [''], removed: [] })),
      setNote: vi.fn(async () => {}),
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
    t: vi.fn((key: string, _values?: Record<string, string>) => key),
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
      get: vi.fn(async (): Promise<unknown> => undefined),
      list: vi.fn(async () => []),
    },
    files: f.files,
    gitFolder: f.git as unknown as GitFolderHost,
  },
}))
vi.mock('../src/versions/store', () => ({ versionStore: () => f.store, MAX_TOTAL_BYTES: 1_000 }))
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
vi.mock('../src/i18n/runtime.svelte', () => ({ t: f.t, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const prepareReload = async () =>
  (await import('../src/lib/workspace/state.svelte')).prepareReload()
let shell: typeof import('../src/git-folder/shell')
type Tab = import('../src/lib/workspace/state.svelte').Tab
const source: OfficeFile = {
  id: 'report',
  name: 'Report.svg',
  bytes: new Uint8Array([1]),
  mimeType: 'image/svg+xml',
  lastModified: 1,
}
const svgFile = (bytes: number[]) => new Map([['', new Uint8Array(bytes)]])
/** a .glad in its folder form */
const deck: OfficeFile = { ...source, id: 'deck', name: 'Deck.glad', mimeType: 'x', form: 'folder' }

/** the tab's editor mounted: its saves capture its file with `bytes` ([2] unless given) */
async function mount(
  tab: Tab,
  file: OfficeFile,
  bytes: OfficeFile['bytes'] = new Uint8Array([2]),
  readOnlyState = true,
) {
  const handle = {
    save: vi.fn(async (): Promise<EditorCapture> => ({ ...file, bytes })),
    ...(readOnlyState ? { setReadOnly: vi.fn() } : {}),
    dispose: vi.fn(),
  }
  const container = document.createElement('div')
  await workspace.mountInPage(tab, container, async () => ({
    mountEditor: async (_container: HTMLElement, _context: EditorContext) =>
      handle as unknown as EditorHandle,
  }))
  expect(tab.mounted).toBe(true)
  editors.set(tab, { ...handle, container })
  return tab
}
const editors = new WeakMap<
  Tab,
  { setReadOnly?: ReturnType<typeof vi.fn>; container: HTMLElement }
>()
const mounted = (kind: EditorKind = 'svg', file: OfficeFile = source) =>
  mount(workspace.createTab(kind, file), file)
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  f.folders.clear()
  f.folders.add('/work')
  f.files.path.mockImplementation((id: string) => `/work/${id}`)
  f.files.save.mockImplementation(async (file: unknown) => file)
  f.files.lastSaveResult.mockImplementation(() => undefined)
  f.git.changes.mockImplementation(async () => [''])
  f.git.commit.mockImplementation(async () => 'c1')
  f.git.pickFolder.mockImplementation(async () => null)
  f.askConfirm.mockImplementation(async () => true)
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

it('a save in a git folder commits the bytes it produced and keeps no local version', async () => {
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  // what changed is that snapshot against the last version; no disk read
  expect(f.git.changes).toHaveBeenCalledWith('/work/report', svgFile([2]))
  expect(f.git.commit).toHaveBeenCalledWith('/work/report', 'Save: Report.svg', svgFile([2]))
  expect(f.store.record).not.toHaveBeenCalled()
  expect(tab.inGitFolder).toBe(true)
})

it('a document git ignores keeps local versions and says why once per tab', async () => {
  // the native reason (`not_ignored`, git_repo.rs)
  const ignored = new Error(
    'git ignores private/a, so.svg, so GladOffice keeps no history of the document.',
  )
  f.git.changes.mockRejectedValue(ignored)
  const told = (key = 'gitIgnoresDocument') =>
    f.notify.mock.calls.filter(([text]) => typeof text === 'function' && text() === key)
  const tab = await mounted()
  const other = await mounted('svg', { ...source, id: 'other' })
  for (const saved of [tab, tab, other]) {
    expect(await workspace.saveTab(saved)).toBe(true)
    await settle()
  }
  expect(f.git.commit).not.toHaveBeenCalled()
  expect(told()).toHaveLength(2)
  expect(f.t).toHaveBeenCalledWith('gitIgnoresDocument', {
    path: 'private/a, so.svg',
    name: 'Report.svg',
  })
  expect(f.store.record).toHaveBeenCalledTimes(3)
  // git takes it again, then ignores it anew: told anew
  f.git.changes.mockResolvedValue([''])
  await workspace.saveTab(tab)
  await settle()
  expect(f.git.commit).toHaveBeenCalledOnce()
  f.git.changes.mockRejectedValue(ignored)
  await workspace.saveTab(tab)
  await settle()
  expect(told()).toHaveLength(3)
})

it('a save git can make no version of keeps a local one and says why once', async () => {
  const told = () =>
    f.notify.mock.calls.filter(
      ([text]) => typeof text === 'function' && text() === 'gitVersionKeptHere',
    )
  const tab = await mounted()
  const save = async () => {
    expect(await workspace.saveTab(tab)).toBe(true)
    await settle()
  }
  // the native reasons (`free_to_commit`, git_repo.rs)
  f.git.changes.mockRejectedValue(new Error('in the middle of a git merge or rebase'))
  await save()
  await save()
  expect(f.git.commit).not.toHaveBeenCalled()
  expect(f.store.record).toHaveBeenCalledTimes(2)
  expect(told()).toHaveLength(1)
  // another reason is told
  f.git.changes.mockRejectedValue(new Error('on no branch in git (a detached HEAD)'))
  await save()
  expect(f.store.record).toHaveBeenCalledTimes(3)
  expect(told()).toHaveLength(2)
  // the first reason again, still with no version in git: told already
  f.git.changes.mockRejectedValue(new Error('in the middle of a git merge or rebase'))
  await save()
  expect(told()).toHaveLength(2)
  // an outside agent's own save is kept too
  await shell.commitOutsideSave(tab, '/work/report', { ...source, bytes: new Uint8Array([9]) })
  await settle()
  expect(f.store.record).toHaveBeenCalledTimes(5)
  // over the local store's limit nothing is kept, and the notice says that
  await shell.commitOutsideSave(tab, '/work/report', { ...source, bytes: new Uint8Array(1_001) })
  await settle()
  expect(f.store.record).toHaveBeenCalledTimes(5)
  expect(
    f.notify.mock.calls.filter(
      ([text]) => typeof text === 'function' && text() === 'versionKeepFailed',
    ),
  ).toHaveLength(1)
  // git takes the next one: no local version of it
  f.git.changes.mockResolvedValue([''])
  await save()
  expect(f.git.commit).toHaveBeenCalledOnce()
  expect(f.store.record).toHaveBeenCalledTimes(5)
})

it('closing the window waits for the local version of a document git ignores', async () => {
  let refuse!: (error: Error) => void
  f.git.changes.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)))
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await vi.waitFor(() => expect(f.git.changes).toHaveBeenCalled())
  const { localVersionsSettled } = await import('../src/lib/workspace/save')
  // as the close waits (main.ts)
  const closing = Promise.all([localVersionsSettled(), shell.versionsSettled()])
  refuse(new Error('git ignores report, so GladOffice keeps no history of the document.'))
  await closing
  expect(f.store.record).toHaveBeenCalledOnce()
})

it("a package folder's version holds its entries as the folder writer left them", async () => {
  // the writer kept a checked-out file's CRLF line ends
  const entries = new Map([['document.json', new TextEncoder().encode('{}\r\n')]])
  // the platform hands them to the save's caller (`SaveOptions.onEntries`)
  f.files.save.mockImplementationOnce(async (file: unknown, options?: unknown) => {
    ;(options as SaveOptions).onEntries?.(entries)
    return file
  })
  const tab = await mounted('slides', deck)
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  expect(f.git.commit).toHaveBeenCalledWith('/work/deck', expect.any(String), entries)
})

describe('a package saved as one file', () => {
  const entries = { mimetype: 'application/vnd.gladoffice.design+zip', 'document.json': '{}' }
  const bytes = zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([name, text]) => [
        name,
        [new TextEncoder().encode(text), { level: 0 }],
      ]),
    ),
  )
  const file: OfficeFile = { ...deck, bytes, form: undefined }
  const save = async () => {
    const tab = await mount(workspace.createTab('slides', file), file, bytes)
    tab.saveFormats = [
      { id: 'glad', extensions: ['glad'], mimeType: 'x' },
      { id: 'glad-folder', extensions: ['glad'], mimeType: 'x', folder: true },
    ]
    expect(await workspace.saveTab(tab)).toBe(true)
    await settle()
    return tab
  }
  const single = ['/work/deck', 'Save: Deck.glad', new Map([['', bytes]])]
  const names = () => [...f.files.toFolder.mock.calls[0]![2].keys()]

  it('is kept as that file first, then becomes its folder, the next version', async () => {
    f.files.toFolder.mockImplementationOnce(async () => {
      expect(f.git.commit.mock.calls).toEqual([single])
      return true
    })
    const tab = await save()
    expect(names()).toEqual(['', 'mimetype', 'document.json'])
    const [, , inside] = f.git.commit.mock.calls[1]!
    expect(f.git.commit.mock.calls[1]).toEqual([
      '/work/deck',
      'Keep Deck.glad as a folder',
      expect.any(Map),
    ])
    expect([...inside!.keys()]).toEqual(['mimetype', 'document.json'])
    expect(tab.file!.form).toBe('folder')
    expect(f.notify).toHaveBeenCalledTimes(2)
  })

  it('stays that file when it cannot be replaced, which is tried again, or the disk has no way, which is not', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    f.files.toFolder.mockRejectedValueOnce(new Error('No space left on device'))
    const tab = await save()
    expect(tab.file!.form).toBeUndefined()
    expect(warned).toHaveBeenCalledOnce()
    f.files.toFolder.mockResolvedValueOnce(false)
    for (let saves = 0; saves < 2; saves++) {
      expect(await workspace.saveTab(tab)).toBe(true)
      await settle()
    }
    expect(f.files.toFolder).toHaveBeenCalledTimes(2)
    expect(f.git.commit.mock.calls).toEqual([single, single, single])
    expect(tab.file!.form).toBeUndefined()
    warned.mockRestore()
  })

  it('stays that file when git kept no version of it', async () => {
    f.git.commit.mockRejectedValueOnce(new Error('a merge is under way'))
    await save()
    expect(f.files.toFolder).not.toHaveBeenCalled()
  })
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

it('keeping history asks the folder dialog to start at the document', async () => {
  f.folders.clear()
  const tab = await mounted()
  expect(await shell.enableGitFolder(tab)).toBe(false)
  expect(f.git.pickFolder).toHaveBeenCalledWith('/work/report')
  // a folder that does not hold the document is the user's pick: told, not reported
  f.git.pickFolder.mockImplementation(async () => '/elsewhere')
  f.git.enable.mockRejectedValueOnce(new Error('/elsewhere does not hold /work/report.'))
  expect(await shell.enableGitFolder(tab)).toBe(false)
  expect(isInputError(f.notify.mock.calls.at(-1)![1])).toBe(true)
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
  expect(f.git.commit).toHaveBeenCalledWith('/work/Copy.svg', 'Save: Copy.svg', svgFile([2]))
  expect(f.store.record).not.toHaveBeenCalled()
})

it("in a git folder Save As to a package's other form is a copy that makes no version", async () => {
  const tab = await mounted('slides', deck)
  await settle()
  // its mark is stale (history was turned on from another tab): membership is looked up
  tab.inGitFolder = false
  tab.saveFormats = [
    { id: 'glad-folder', extensions: ['glad'], mimeType: 'x', folder: true },
    { id: 'glad', extensions: ['glad'], mimeType: 'x' },
    { id: 'pptx', extensions: ['pptx'], mimeType: 'y' },
  ]
  expect(await workspace.saveTab(tab, true, { format: 'glad' })).toBe(true)
  await settle()
  // written under its own id; the tab stays on its folder and no version is made
  expect((f.files.save.mock.calls[0]![0] as OfficeFile).id).not.toBe('deck')
  expect(tab.file!.id).toBe('deck')
  expect(f.git.commit).not.toHaveBeenCalled()
  // another format is a copy too (shell.md, Save as type): no version either
  expect(await workspace.saveTab(tab, true, { format: 'pptx' })).toBe(true)
  await settle()
  expect((f.files.save.mock.calls[1]![0] as OfficeFile).id).not.toBe('deck')
  expect(tab.file!.id).toBe('deck')
  expect(f.git.commit).not.toHaveBeenCalled()
})

it("a package's other form reopens the tab outside a git folder, never in one", async () => {
  const tab = await mounted('slides', deck)
  tab.saveFormats = [
    { id: 'glad-folder', extensions: ['glad'], mimeType: 'x', folder: true },
    { id: 'glad', extensions: ['glad'], mimeType: 'x' },
    { id: 'pptx', extensions: ['pptx'], mimeType: 'y' },
  ]
  expect(await workspace.saveAsReopens(tab, 'glad')).toBe(false)
  expect(await workspace.saveAsReopens(tab, 'glad-folder')).toBe(false)
  expect(await workspace.saveAsReopens(tab, 'pptx')).toBe(false)
  f.folders.clear()
  expect(await workspace.saveAsReopens(tab, 'glad')).toBe(true)
  expect(await workspace.saveAsReopens(tab, 'pptx')).toBe(false)
})

it('an AI edit of a signed file makes no version, and opens no save picker, until the user saved it', async () => {
  const signed = zipSync({ '_xmlsignatures/origin.sigs': new Uint8Array() })
  const tab = await mounted('slides', { ...source, name: 'Deck.pptx', bytes: signed })
  tab.dirty = true
  const options = { agent: true, message: 'AI: change the title' }
  expect(await workspace.saveTab(tab, false, options)).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
  expect(tab.dirty).toBe(true)
  // the user's Save writes it without the signature; from then on each AI edit is a version
  expect(await workspace.saveTab(tab)).toBe(true)
  tab.dirty = true
  expect(await workspace.saveTab(tab, false, options)).toBe(true)
  await settle()
  expect(f.git.commit).toHaveBeenLastCalledWith(
    '/work/report',
    'AI: change the title',
    expect.anything(),
  )
})

it("a conversion that ends as a copy keeps the source tab's pending git edits", async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    const tab = await mounted('slides', deck)
    tab.saveFormats = [
      { id: 'glad-folder', extensions: ['glad'], mimeType: 'x', folder: true },
      { id: 'pptx', extensions: ['pptx'], mimeType: 'y' },
    ]
    const save = vi.fn((edited: Tab, message: string) =>
      workspace.saveTab(edited, false, { agent: true, message }),
    )
    tab.dirty = true
    shell.noteOutsideEdit(tab, 'slides_apply', save)
    const converting = workspace.saveTab(tab, true, { format: 'pptx' })
    await vi.advanceTimersByTimeAsync(100)
    expect(await converting).toBe(true)
    expect(tab.file!.id).toBe('deck')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).toHaveBeenCalledWith(tab, 'AI: outside agent (slides_apply)')
  } finally {
    vi.useRealTimers()
  }
})

it("a git folder's Preview is read-only: its editor takes no edit", async () => {
  const tab = await mounted()
  const { previewFile } = await import('../src/versions/actions')
  const copy = previewFile(tab, { ...source, bytes: new Uint8Array([7]) }, 'then', true)
  await mount(copy, copy.file!)
  expect(editors.get(copy)!.setReadOnly).toHaveBeenCalledWith(true)
  // an editor with no read-only state of its own (SVG) takes no input at all
  const svg = previewFile(tab, { ...source, bytes: new Uint8Array([8]) }, 'earlier', true)
  await mount(svg, svg.file!, undefined, false)
  expect(editors.get(svg)!.container.inert).toBe(true)
  // a local Preview stays an editable copy
  const local = previewFile(tab, source, 'then')
  await mount(local, local.file!, undefined, false)
  expect(editors.get(local)!.container.inert).not.toBe(true)
})

it('Restore reopens the version unsaved and writes nothing; its Save asks first and is the next version', async () => {
  const tab = await mounted()
  const version = { id: 'c0', time: 5, message: 'Save: Report.svg' }
  const next = await shell.restoreGitVersion(tab, '/work/report', version, 'then')
  expect(next).toBeDefined()
  expect(next!.dirty).toBe(true)
  expect(next!.file!.bytes).toEqual(new Uint8Array([7]))
  expect(next!.file!.id).toBe('report')
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.git.commit).not.toHaveBeenCalled()
  // its editor holds the version's bytes and saves them
  await mount(next!, next!.file!, next!.file!.bytes)
  // declined: nothing is written
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await workspace.saveTab(next!)).toBe(false)
  expect(f.askConfirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ message: 'gitRestoreConfirm' }),
  )
  // agreed, then the note cancelled: nothing is written, and the next save asks again
  expect(await workspace.saveTab(next!, false, { askNote: true })).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
  f.askConfirm.mockClear()
  // agreed: the save writes, and its version says it is a restore
  expect(await workspace.saveTab(next!)).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledOnce()
  await settle()
  expect(f.git.commit).toHaveBeenCalledWith('/work/report', 'Restore to then version', svgFile([7]))
  // later saves are ordinary ones
  next!.dirty = true
  f.askConfirm.mockClear()
  expect(await workspace.saveTab(next!)).toBe(true)
  expect(f.askConfirm).not.toHaveBeenCalled()
})

it("a restored audio project version packs only the files the folder reader reads, never the user's tracked notes or an unnamed sound", async () => {
  const { unpackPackage } = await import('@gladoffice/platform/package-folder')
  const text = (value: string) => new TextEncoder().encode(value)
  const media = 'media/0123456789abcdef.wav'
  f.git.read.mockResolvedValueOnce(
    new Map([
      ['mimetype', text('application/vnd.gladoffice.audio+zip')],
      ['notes.txt', text("the user's own\n")],
      ['project.json', text(JSON.stringify({ schema: 1, sources: [{ file: media }] }))],
      [media, text('RIFF')],
      // tracked, owned by name, never read by the folder reader: a cue sheet and an unnamed take
      ['media/0123456789abcdee.cue', text('FILE')],
      ['media/0123456789abcded.wav', text('RIFF')],
    ]),
  )
  const version = { id: 'c0', time: 5, message: 'Save: song.gladaudio' }
  const bytes = await shell.readGitVersion('/work/song.gladaudio', version)
  expect([...unpackPackage(bytes).keys()].sort()).toEqual([media, 'mimetype', 'project.json'])
  // the snapshot opens as the folder does
  const { unzipAudioPackage } = await import('@gladoffice/platform/audio-package')
  expect([...unzipAudioPackage(bytes).keys()].sort()).toEqual([media, 'mimetype', 'project.json'])
})

it("an outside agent's edits are a version only while the folder keeps history and no save covered them", async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    const tab = await mounted()
    // the shell's own save, as control-host.svelte.ts passes it
    const save = vi.fn((edited: Tab, message: string) =>
      workspace.saveTab(edited, false, { agent: true, message }),
    )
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
    // while a save is under way (its note asked) the edits stay pending
    f.folders.add('/work')
    shell.noteOutsideEdit(tab, 'design_apply', save)
    tab.phase = 'choosing'
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).not.toHaveBeenCalled()
    // that save cancelled: the edits are still their own version, a commit with their message
    tab.phase = 'idle'
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).toHaveBeenCalledWith(tab, 'AI: outside agent (design_apply)')
    await vi.advanceTimersByTimeAsync(100)
    expect(f.git.commit).toHaveBeenCalledWith(
      '/work/report',
      'AI: outside agent (design_apply)',
      svgFile([2]),
    )
  } finally {
    vi.useRealTimers()
  }
})

it('a note shown cut short is never edited from that text', async () => {
  const cut = { id: 'c1', time: 1, message: 'Save', note: 'a…', noteCut: true as const }
  expect(await shell.editGitNote('/work/report', cut)).toBe(false)
  expect(f.git.setNote).not.toHaveBeenCalled()
})

it("an outside agent's own save is committed as the bytes it wrote", async () => {
  const tab = await mounted()
  const written = { ...source, bytes: new Uint8Array([9]) }
  await shell.commitOutsideSave(tab, '/work/report', written)
  expect(f.git.commit).toHaveBeenCalledWith(
    '/work/report',
    'AI: outside agent (save)',
    svgFile([9]),
  )
})

it("closing right after an outside agent's save waits for its version", async () => {
  const tab = await mounted()
  const lookup = f.git.folderOf.getMockImplementation()!
  const waiting: (() => void)[] = []
  const found = () => waiting.splice(0).forEach((resolve) => resolve())
  f.git.folderOf.mockImplementation(
    (path: string) =>
      new Promise<void>((resolve) => waiting.push(resolve)).then(() => lookup(path)) as ReturnType<
        typeof lookup
      >,
  )
  const written = { ...source, bytes: new Uint8Array([9]) }
  let marked = false
  // the tab is marked saved (clean, Saved shown) before the folder is looked up
  const saving = shell.commitOutsideSave(tab, '/work/report', written, async () => {
    marked = true
  })
  await vi.waitFor(() => expect(marked).toBe(true))
  let settled = false
  void shell.versionsSettled().then(() => (settled = true))
  await settle()
  expect(settled).toBe(false)
  f.git.folderOf.mockImplementation(lookup)
  found()
  await saving
  await settle()
  expect(f.git.commit).toHaveBeenCalled()
  expect(settled).toBe(true)
})

it("an outside save leaves a later edit's pending version", async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    const tab = await mounted()
    const lookup = f.git.folderOf.getMockImplementation()!
    const waiting: (() => void)[] = []
    f.git.folderOf.mockImplementation(
      (path: string) =>
        new Promise<void>((resolve) => waiting.push(resolve)).then(() =>
          lookup(path),
        ) as ReturnType<typeof lookup>,
    )
    const save = vi.fn((edited: Tab, message: string) =>
      workspace.saveTab(edited, false, { agent: true, message }),
    )
    const written = { ...source, bytes: new Uint8Array([9]) }
    const saving = shell.commitOutsideSave(
      tab,
      '/work/report',
      written,
      async () => {},
      shell.outsideEditsSeen(),
    )
    await vi.advanceTimersByTimeAsync(0)
    // another edit arrives after the save captured its bytes, before its folder is known
    tab.dirty = true
    shell.noteOutsideEdit(tab, 'design_apply', save)
    f.git.folderOf.mockImplementation(lookup)
    waiting.splice(0).forEach((resolve) => resolve())
    await saving
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).toHaveBeenCalledWith(tab, 'AI: outside agent (design_apply)')
  } finally {
    vi.useRealTimers()
  }
})

it('an edit between the capture and the mark keeps its own version', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    const tab = await mounted()
    const save = vi.fn((edited: Tab, message: string) =>
      workspace.saveTab(edited, false, { agent: true, message }),
    )
    // the agent takes the bytes (revision A) ...
    const captured = shell.outsideEditsSeen()
    // ... another edit B lands before the agent marks A saved
    tab.dirty = true
    shell.noteOutsideEdit(tab, 'design_set', save)
    const written = { ...source, bytes: new Uint8Array([9]) }
    await shell.commitOutsideSave(tab, '/work/report', written, async () => {}, captured)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(save).toHaveBeenCalledWith(tab, 'AI: outside agent (design_set)')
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

it('a version Restore reopened still asks before its Save after history stopped', async () => {
  const tab = await mounted()
  const version = { id: 'c0', time: 5, message: 'Save: Report.svg' }
  const next = await shell.restoreGitVersion(tab, '/work/report', version, 'then')
  await mount(next!, next!.file!, next!.file!.bytes)
  await shell.disableGitFolder(next!)
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await workspace.saveTab(next!)).toBe(false)
  expect(f.askConfirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ message: 'gitRestoreConfirm' }),
  )
  expect(f.files.save).not.toHaveBeenCalled()
})

it('a tab Restore reopened and recovered after a restart still asks before its Save', async () => {
  const { platform } = await import('@gladoffice/platform')
  await workspace.restoreSession('home')
  const tab = await mounted()
  const version = { id: 'c0', time: 5, message: 'Save: Report.svg' }
  const next = await shell.restoreGitVersion(tab, '/work/report', version, 'then')
  await mount(next!, next!.file!, next!.file!.bytes)
  await prepareReload()
  const [, session] = vi
    .mocked(platform.settings.set)
    .mock.calls.filter(([key]) => key === 'shell.session')
    .at(-1) as unknown as [
    string,
    { tabs: { id: string; restoredFrom?: string }[]; active: string },
  ]
  expect(session.tabs.find((saved) => saved.id === next!.id)?.restoredFrom).toBe('then')
  const recovery = { ...next!.file! }
  for (const open of [...workspace.workspace.tabs]) {
    open.dirty = false
    await workspace.closeTab(open)
  }

  // the restart: a new shell reads the session and the tab's recovery copy
  vi.resetModules()
  workspace = await import('../src/lib/workspace.svelte')
  shell = await import('../src/git-folder/shell')
  const restarted = (await import('@gladoffice/platform')).platform
  vi.mocked(restarted.settings.get).mockImplementation(async (key: string, fallback: unknown) =>
    key === 'shell.session' ? { ...session, active: 'home' } : fallback,
  )
  vi.mocked(restarted.autosave.get).mockImplementation(async (id: string) =>
    id === recovery.id ? recovery : undefined,
  )
  f.files.get.mockImplementation(async (id?: string) => (id === source.id ? source : undefined))
  await workspace.restoreSession('home')
  const recovered = workspace.workspace.tabs.find((open) => open.id === next!.id)!
  expect(recovered.dirty).toBe(true)
  expect(recovered.opens?.bytes).toEqual(new Uint8Array([7]))
  await mount(recovered, recovered.opens!, recovered.opens!.bytes)
  f.askConfirm.mockClear()
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await workspace.saveTab(recovered)).toBe(false)
  expect(f.askConfirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ message: 'gitRestoreConfirm' }),
  )
  expect(f.files.save).not.toHaveBeenCalled()
})

it('a tab opened from Recent files after a restart recalls its path before the git lookup', async () => {
  // no handle known until the platform recalls the stored one
  let recalled = false
  f.files.path.mockImplementation((id: string) => (recalled ? `/work/${id}` : undefined))
  const recall = vi.fn(async () => void (recalled = true))
  Object.assign(f.files, { recall })
  try {
    const tab = await mounted()
    await settle()
    expect(recall).toHaveBeenCalledWith('report')
    expect(tab.inGitFolder).toBe(true)
  } finally {
    delete (f.files as { recall?: unknown }).recall
  }
})

it('closing the window waits for the version a save is still making', async () => {
  let finish: (id: string) => void = () => {}
  f.git.commit.mockImplementation(() => new Promise((resolve) => (finish = resolve)))
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  let settled = false
  void shell.versionsSettled().then(() => (settled = true))
  await settle()
  expect(settled).toBe(false)
  finish('c1')
  await settle()
  expect(settled).toBe(true)
})

it('closing right after Saved waits for the git lookup and the version it starts', async () => {
  const tab = await mounted()
  // the tab is clean and Saved shows while the destination's folder is still looked up
  let found: (folder: string | null) => void = () => {}
  const lookup = f.git.folderOf.getMockImplementation()!
  const writes = f.files.save.mock.calls.length
  // the lookups before the write answer; the one after it (where the save went) waits
  let waiting = false
  f.git.folderOf.mockImplementation((path: string) => {
    if (f.files.save.mock.calls.length === writes) return lookup(path)
    waiting = true
    return new Promise((resolve) => (found = resolve)).then(() => lookup(path)) as ReturnType<
      typeof lookup
    >
  })
  let commit: (id: string) => void = () => {}
  f.git.commit.mockImplementation(() => new Promise((resolve) => (commit = resolve)))
  const saving = workspace.saveTab(tab)
  // written, and looking up where it went
  await vi.waitFor(() => expect(waiting).toBe(true))
  let settled = false
  void shell.versionsSettled().then(() => (settled = true))
  await settle()
  expect(settled).toBe(false)
  f.git.folderOf.mockImplementation(lookup)
  found(null)
  await settle()
  expect(settled).toBe(false)
  commit('c1')
  expect(await saving).toBe(true)
  await settle()
  expect(settled).toBe(true)
})
