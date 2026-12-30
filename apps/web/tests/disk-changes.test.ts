// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// A file another program changed (docs/spec/shell.md, A file changed on disk): the shell and
// the platform as they are; only the disk, the editor and the dialogs are played.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile, Platform } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  notify: vi.fn<(message: () => string, ...rest: unknown[]) => void>(),
  ask: vi.fn(),
  record: vi.fn(),
  platform: {} as Record<string, unknown>,
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: f.platform,
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askChangedOnDisk: f.ask,
  askClose: vi.fn(async () => 'discard'),
  askConfirm: vi.fn(async () => true),
  // a newer recovery copy is restored
  askConfirmAnswer: vi.fn(async () => true),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {}, settingsClosed: vi.fn() }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { names?: string }) => (params?.names ? `${key} ${params.names}` : key),
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))
vi.mock('../src/versions/store', () => ({ versionStore: () => ({ record: f.record }) }))
import { File as NodeFile } from 'node:buffer'
import { strToU8 } from 'fflate'
import { fsaHandle } from '../../../packages/platform/tests/fsa-memory'
import { MemoryStorage } from '../../../packages/platform/tests/memory-storage'
import {
  fsaDirectory,
  packPackage,
  unpackPackage,
  writePackageFolder,
} from '@gladoffice/platform/package-folder'

type Shell = typeof import('../src/lib/workspace.svelte')
type Tab = import('../src/lib/workspace.svelte').Tab
const bytesOf = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const said = () => f.notify.mock.calls.map(([message]) => message())
const textOf = (file: OfficeFile | undefined) => file && new TextDecoder().decode(file.bytes)

let disk: Record<string, string>
/** reads of a drive that does not answer */
let hanging: string[] | undefined
let storage: MemoryStorage
let shell: Shell
let state: typeof import('../src/lib/workspace/state.svelte') | undefined
let files: Platform['files']

function handleOf(name: string) {
  const handle = {
    name,
    queryPermission: async () => 'granted',
    isSameEntry: async (other: { name?: string }) => other.name === name,
    getFile: async () => {
      if (hanging) return new Promise<never>(() => hanging!.push(name))
      // jsdom's File has no stream()
      return new NodeFile([disk[name] ?? ''], name, { lastModified: 1 })
    },
    createWritable: async () => {
      let pending: Uint8Array = new Uint8Array()
      return {
        write: async (bytes: Uint8Array) => void (pending = bytes),
        close: async () => void (disk[name] = new TextDecoder().decode(pending)),
      }
    },
  }
  return handle
}

/** the app started afresh on the same browser storage */
async function start() {
  for (const tab of shell?.workspace.tabs ?? []) {
    tab.closed = true
    clearTimeout(tab.autosaveTimer)
  }
  // the session the app before would store in a moment, over the new one's: stored now
  state?.scheduleSession(true)
  // what the app before still loads would meet the new one half made
  await vi.dynamicImportSettled()
  vi.resetModules()
  for (const key of Object.keys(f.platform)) delete f.platform[key]
  // of the shell's own module graph, so that both know one PlatformError
  const { createPlatform } = await import('@gladoffice/platform/platform')
  const platform = createPlatform({
    storage,
    pickers: () =>
      ({
        showOpenFilePicker: async () => [handleOf('report.txt')],
        showSaveFilePicker: async () => handleOf('mine.txt'),
      }) as never,
  })
  Object.assign(f.platform, platform)
  files = platform.files
  shell = await import('../src/lib/workspace.svelte')
  state = await import('../src/lib/workspace/state.svelte')
}

const pick = async () => (await shell.openFile((await files.open())[0]!))!

/** the person types: the editor then holds `content` */
async function edit(tab: Tab, content: string) {
  if (!tab.mounted)
    await shell.mountInPage(tab, document.createElement('div'), async () => ({
      mountEditor: async () => ({
        save: async () => ({ ...tab.file!, bytes: bytesOf(content) }),
        dispose() {},
      }),
    }))
  tab.dirty = true
}

/** time for every digest being counted to end, whichever ends last */
const counted = () => new Promise((resolve) => setTimeout(resolve, 100))

/** the app closed with the tab open, then started; `ready` loads what its new modules need */
async function restart(tab: Tab, ready?: () => Promise<unknown>) {
  const { id, kind, title, dirty } = tab
  const session = { tabs: [{ id, kind, fileId: tab.file!.id, title, dirty }], active: id }
  await start()
  await ready?.()
  await (f.platform as unknown as Platform).settings.set('shell.session', session)
  await shell.restoreSession('home')
  return shell.workspace.tabs[0]!
}

beforeEach(async () => {
  vi.clearAllMocks()
  f.ask.mockReset()
  f.record.mockResolvedValue(undefined)
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  storage = new MemoryStorage()
  disk = { 'report.txt': 'monday' }
  hanging = undefined
  await start()
  // the shell's modules, on a busy machine
}, 60_000)
afterEach(() => {
  for (const tab of shell.workspace.tabs) {
    tab.closed = true
    clearTimeout(tab.autosaveTimer)
  }
  vi.unstubAllGlobals()
})

it('Save asks before it replaces a file changed on disk, and Cancel leaves both as they are', async () => {
  const tab = await pick()
  disk['report.txt'] = 'tuesday'
  await edit(tab, 'mine')
  f.ask.mockResolvedValue(undefined)
  expect(await shell.saveTab(tab)).toBe(false)
  expect(f.ask).toHaveBeenCalledWith('report.txt')
  expect(disk).toEqual({ 'report.txt': 'tuesday' })
  expect(tab.dirty).toBe(true)
  expect(f.notify).not.toHaveBeenCalled()
})

it('Replace writes the file, and the version history keeps what it replaced', async () => {
  const tab = await pick()
  await edit(tab, 'mine')
  expect(await shell.saveTab(tab)).toBe(true)
  await vi.waitFor(() => expect(tab.firstVersion).toEqual({ fileId: tab.file!.id }))
  disk['report.txt'] = 'tuesday'
  tab.dirty = true
  f.ask.mockResolvedValue('replace')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(disk).toEqual({ 'report.txt': 'mine' })
  await vi.waitFor(() => expect(f.record).toHaveBeenCalledTimes(2))
  expect(textOf(await f.record.mock.calls[1]![1])).toBe('tuesday')
  // its own write raises no question
  tab.dirty = true
  expect(await shell.saveTab(tab)).toBe(true)
  expect(f.ask).toHaveBeenCalledTimes(1)
})

it('Save As in the question writes another file, which the tab then keeps', async () => {
  const tab = await pick()
  disk['report.txt'] = 'tuesday'
  await edit(tab, 'mine')
  f.ask.mockResolvedValue('save-as')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(disk).toEqual({ 'report.txt': 'tuesday', 'mine.txt': 'mine' })
  expect(tab.title).toBe('mine.txt')
})

it('an AI that saves over a file changed on disk gets the reason, and no question', async () => {
  const tab = await pick()
  disk['report.txt'] = 'tuesday'
  await edit(tab, 'mine')
  const onError = vi.fn()
  expect(await shell.saveTab(tab, false, { agent: true, onError })).toBe(false)
  expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'changed-on-disk' }))
  expect(f.ask).not.toHaveBeenCalled()
  expect(disk['report.txt']).toBe('tuesday')
})

it('a clean tab restored, opened from Recent files or picked again shows the file as it is now', async () => {
  let tab = await pick()
  disk['report.txt'] = 'tuesday'
  tab = await restart(tab)
  expect(textOf(tab.file)).toBe('tuesday')
  disk['report.txt'] = 'wednesday'
  const id = tab.file!.id
  await shell.openRecent({ id, name: 'report.txt' })
  expect(shell.workspace.tabs.map((open) => textOf(open.file))).toEqual(['wednesday'])
  disk['report.txt'] = 'thursday'
  tab = await pick()
  expect(shell.workspace.tabs).toEqual([tab])
  expect(textOf(tab.file)).toBe('thursday')
  // unchanged: the same tab, with its undo history
  expect(await pick()).toBe(tab)
  await edit(tab, 'mine')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(f.ask).not.toHaveBeenCalled()
})

it('a tab with unsaved changes keeps them when its changed file is picked again, and Save asks', async () => {
  const tab = await pick()
  await edit(tab, 'mine')
  disk['report.txt'] = 'tuesday'
  expect(await pick()).toBe(tab)
  expect(textOf(tab.file)).toBe('monday')
  expect(f.notify.mock.calls.map(([text]) => (text as () => string)())).toEqual([
    'changedOnDiskOpen',
  ])
  expect(await shell.saveTab(tab)).toBe(false)
  expect(f.ask).toHaveBeenCalledTimes(1)
})

it('unsaved work restored after a restart still asks, also when the stored copy is the changed file', async () => {
  let tab = await pick()
  await edit(tab, 'mine')
  disk['report.txt'] = 'tuesday'
  // stores the file as it is now
  await pick()
  await vi.waitFor(() => expect(tab.base?.digest).toBeDefined())
  await shell.autosave(tab)
  tab = await restart(tab)
  expect([textOf(tab.copy?.file), tab.dirty]).toEqual(['mine', true])
  await edit(tab, 'mine too')
  expect(await shell.saveTab(tab)).toBe(false)
  expect(f.ask).toHaveBeenCalledTimes(1)
  expect(disk['report.txt']).toBe('tuesday')
})

it('unsaved work restored on an unchanged file saves without a question', async () => {
  let tab = await pick()
  await edit(tab, 'mine')
  await shell.autosave(tab)
  tab = await restart(tab)
  await edit(tab, 'mine too')
  expect(await shell.saveTab(tab)).toBe(true)
  expect(f.ask).not.toHaveBeenCalled()
  expect(disk['report.txt']).toBe('mine too')
})

it('a tab reopened unsaved on a version saves over the file it was read from without a question', async () => {
  const tab = await pick()
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const next = (await reopenUnsaved(tab, { ...tab.file!, bytes: bytesOf('older') }))!
  await edit(next, 'older')
  expect(await shell.saveTab(next)).toBe(true)
  expect(f.ask).not.toHaveBeenCalled()
  expect(disk['report.txt']).toBe('older')
})

it('unsaved work restored on a changed file still asks after a second restart', async () => {
  let tab = await pick()
  await edit(tab, 'mine')
  await vi.waitFor(() => expect(tab.base?.digest).toBeDefined())
  disk['report.txt'] = 'tuesday'
  // stores the file as it is now
  await pick()
  for (const content of ['mine too', 'mine three']) {
    await shell.autosave(tab)
    tab = await restart(tab)
    expect(await tab.base?.bytes).toBeNull()
    await counted()
    await edit(tab, content)
  }
  expect(await shell.saveTab(tab)).toBe(false)
  expect(f.ask).toHaveBeenCalledTimes(1)
  expect(disk['report.txt']).toBe('tuesday')
})

it('a version reopened unsaved saves over the unchanged file after a restart without a question', async () => {
  const tab = await pick()
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  let next = (await reopenUnsaved(tab, { ...tab.file!, bytes: bytesOf('older') }))!
  await counted()
  await edit(next, 'older')
  await shell.autosave(next)
  next = await restart(next)
  await edit(next, 'older too')
  expect(await shell.saveTab(next)).toBe(true)
  expect(f.ask).not.toHaveBeenCalled()
  expect(disk['report.txt']).toBe('older too')
})

it('a save that ends while the changed file is opened again leaves the tab as it is', async () => {
  const tab = await pick()
  await edit(tab, 'mine')
  tab.dirty = false
  disk['report.txt'] = 'tuesday'
  f.ask.mockResolvedValue('replace')
  const get = files.get
  files.get = async (id, options) => {
    files.get = get
    tab.dirty = true
    expect(await shell.saveTab(tab)).toBe(true)
    return get(id, options)
  }
  expect(await pick()).toBe(tab)
  expect(textOf(tab.file)).toBe('mine')
})

it('a file opened again shows its tab when storage refuses the look for a change', async () => {
  const tab = await pick()
  const recall = vi.spyOn(files, 'recall').mockRejectedValue(new Error('denied'))
  expect(await pick()).toBe(tab)
  recall.mockRestore()
  disk['report.txt'] = 'tuesday'
  vi.spyOn(files, 'get').mockRejectedValue(new Error('denied'))
  expect(await pick()).toBe(tab)
})

it('files on a drive that does not answer are waited for together, and open as last stored', async () => {
  disk = { 'a.txt': 'a', 'b.txt': 'b', 'c.txt': 'c' }
  const opened = await files.openHandles(Object.keys(disk).map(handleOf) as never)
  await (f.platform as unknown as Platform).autosave.put({ ...opened[2]!, bytes: bytesOf('mine') })
  await start()
  await (f.platform as unknown as Platform).settings.set('shell.session', {
    tabs: opened.map(({ id, name }) => ({
      id: name,
      kind: 'code',
      fileId: id,
      title: name,
      dirty: name === 'c.txt',
    })),
    active: 'home',
  })
  hanging = []
  const restored = shell.restoreSession('home')
  await vi.waitFor(() => expect(hanging).toEqual(['a.txt', 'b.txt']))
  await restored
  expect(shell.workspace.tabs.map((tab) => [textOf(tab.file), tab.dirty])).toEqual([
    ['a', false],
    ['b', false],
    ['c', true],
  ])
  expect(textOf(shell.workspace.tabs[2]!.copy?.file)).toBe('mine')
  // one notice for the restored work and the copies
  expect(said()).toEqual(['restored openedStoredCopy a.txt, b.txt'])
}, 30_000)

it('a stored copy opened for a file that could not be read says so once, and no other does', async () => {
  let tab = await pick()
  const { id } = tab.file!
  const recent = () => shell.openRecent({ id, name: 'report.txt' })
  const failing = vi.fn(async () => {
    throw new DOMException('changed', 'NotReadableError')
  })
  const stored = (extra: object) =>
    storage.write([
      {
        store: 'handles',
        key: id,
        value: { id, handle: { ...handleOf('report.txt'), getFile: failing, ...extra } },
      },
    ])
  await stored({})
  await start()
  await recent()
  expect(textOf(shell.workspace.tabs[0]!.file)).toBe('monday')
  expect(said()).toEqual(['openedStoredCopy report.txt'])
  // its tab is only shown
  await recent()
  expect(f.notify).toHaveBeenCalledTimes(1)
  f.notify.mockClear()
  tab = await restart(shell.workspace.tabs[0]!)
  expect(textOf(tab.file)).toBe('monday')
  expect(said()).toEqual(['openedStoredCopy report.txt'])
  f.notify.mockClear()
  // the browser would ask first, as after every reload
  await stored({ queryPermission: async () => 'prompt' })
  await restart(tab)
  await start()
  await recent()
  expect(shell.workspace.tabs).toHaveLength(1)
  expect(f.notify).not.toHaveBeenCalled()
})

it('a tab whose recovery copy is gone is said to be without its changes, also after the next start', async () => {
  const platform = () => f.platform as unknown as Platform
  /** the app started again on the session it stored itself */
  const again = async () => {
    f.notify.mockClear()
    await start()
    await shell.restoreSession('home')
    return f.notify.mock.calls.map(([text]) => (text as () => string)())
  }
  const stored = () => platform().settings.get('shell.session', { tabs: [{ dirty: false }] })
  await shell.restoreSession('home')
  const tab = await pick()
  await edit(tab, 'mine')
  tab.editRev += 1
  await shell.autosave(tab)
  expect((await stored()).tabs).toMatchObject([{ dirty: true }])
  expect(await again()).toEqual(['restored'])
  expect(textOf(shell.workspace.tabs[0]!.copy?.file)).toBe('mine')
  await vi.waitFor(async () => expect((await stored()).tabs).toHaveLength(1))
  for (const copy of await platform().autosave.list()) await platform().autosave.remove(copy.id)
  // each start stores the session of the one before
  for (let starts = 0; starts < 2; starts++) {
    expect(await again()).toEqual(['openedWithoutChanges report.txt'])
    expect(textOf(shell.workspace.tabs[0]!.opens)).toBe('monday')
  }
}, 30_000)

it.each(['a version opened from the history', 'a restored tab tried again'])(
  '%s is said to be without its changes when its recovery copy is gone',
  async (what) => {
    const platform = () => f.platform as unknown as Platform
    await shell.restoreSession('home')
    let tab = await pick()
    const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
    if (what.startsWith('a version'))
      tab = (await reopenUnsaved(tab, { ...tab.file!, bytes: bytesOf('older') }))!
    else {
      await edit(tab, 'mine')
      await shell.autosave(tab)
      tab = await restart(tab)
      shell.retryTab(tab)
      await vi.waitFor(() => expect(shell.workspace.tabs[0]?.id).not.toBe(tab.id))
    }
    await vi.waitFor(async () =>
      expect(await platform().settings.get('shell.session', {})).toMatchObject({
        tabs: [{ id: shell.workspace.tabs[0]!.id, dirty: true }],
      }),
    )
    for (const copy of await platform().autosave.list()) await platform().autosave.remove(copy.id)
    f.notify.mockClear()
    await start()
    await shell.restoreSession('home')
    const said = f.notify.mock.calls.map(([text]) => (text as () => string)())
    expect(said).toEqual(['openedWithoutChanges report.txt'])
  },
  30_000,
)

it('a folder whose last save was cut off says so once per opening', async () => {
  await import('../../../packages/platform/tests/doc-format')
  const folder = fsaHandle('Report.gladdoc')
  Object.assign(folder, {
    isSameEntry: async (other: { name?: string }) => other.name === folder.name,
    queryPermission: async () => 'granted',
  })
  const dir = fsaDirectory(folder)
  for (const [name, content] of Object.entries({
    mimetype: 'application/vnd.gladoffice.document+zip',
    'body.gdt': 'one\n',
    'document.json': '{"parts":[{"file":"body.gdt"}]}',
    '.gladoffice-save': `${Date.now()}\n`,
  }))
    await dir.write(name, strToU8(content))
  const [file] = await files.openHandles([folder])
  const tab = (await shell.openFile(file!, { kind: 'code' }))!
  expect(said()).toEqual(['openedCutOffSave Report.gladdoc'])
  f.notify.mockClear()
  await restart(tab, () => import('../../../packages/platform/tests/doc-format'))
  expect(said()).toEqual(['openedCutOffSave Report.gladdoc'])
  f.notify.mockClear()
  // the next save ended, and took the note away
  await dir.remove('.gladoffice-save', 'file')
  await restart(tab, () => import('../../../packages/platform/tests/doc-format'))
  expect(said()).toEqual([])
})

it('a package folder with CRLF line ends, saved here and opened again, keeps its tab', async () => {
  const zip = (body: string) =>
    packPackage(
      new Map(
        Object.entries({
          mimetype: 'application/vnd.gladoffice.document+zip',
          'body.gdt': body,
          'document.json': '{"parts":[{"file":"body.gdt"}]}',
        }).map(([name, content]) => [name, strToU8(content)]),
      ),
    )
  // the format, in the shell's own module graph
  await import('../../../packages/platform/tests/doc-format')
  const folder = fsaHandle('Report.gladdoc')
  Object.assign(folder, {
    isSameEntry: async (other: { name?: string }) => other.name === folder.name,
  })
  const dir = fsaDirectory(folder)
  await writePackageFolder(dir, unpackPackage(zip('one\n')))
  await dir.write('body.gdt', strToU8('one\r\n'))
  const open = async () =>
    (await shell.openFile((await files.openHandles([folder]))[0]!, { kind: 'code' }))!
  const tab = await open()
  await shell.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async () => ({
      save: async () => ({ ...tab.file!, bytes: zip('two\n') }),
      dispose() {},
    }),
  }))
  tab.dirty = true
  expect(await shell.saveTab(tab)).toBe(true)
  expect(new TextDecoder().decode(await dir.read('body.gdt'))).toBe('two\r\n')
  expect(await open()).toBe(tab)
})
