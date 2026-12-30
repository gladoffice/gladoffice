// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Same file in several windows (docs/spec/shell.md): each tab that shows a file holds a Web
// Lock named after the file's id; a tab refused it is read-only, and Edit here steals it.
// The other window is played by the test, through the same fake lock manager.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { isInputError } from '@gladoffice/platform/error-report'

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
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askConfirm: vi.fn(async () => false),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

type Callback = (lock: { name: string } | null) => unknown
interface Held {
  stolen(): void
}
/** One profile's lock manager, shared by this window and the test's "other window". */
class FakeLocks {
  held = new Map<string, Held>()
  async query(): Promise<LockManagerSnapshot> {
    return { held: [...this.held.keys()].map((name) => ({ name, mode: 'exclusive' })), pending: [] }
  }
  request(name: string, options: LockOptions | Callback, given?: Callback): Promise<unknown> {
    const [settings, callback] =
      typeof options === 'function' ? [{} as LockOptions, options] : [options, given!]
    if (settings.steal) {
      this.held.get(name)?.stolen()
      this.held.delete(name)
    } else if (this.held.has(name)) {
      if (settings.ifAvailable) return Promise.resolve().then(() => callback(null))
      return new Promise(() => {})
    }
    return new Promise((resolve, reject) => {
      const entry: Held = {
        stolen: () => reject(new DOMException('The lock was stolen.', 'AbortError')),
      }
      this.held.set(name, entry)
      void Promise.resolve()
        .then(() => callback({ name }))
        .then((value) => {
          if (this.held.get(name) === entry) this.held.delete(name)
          resolve(value)
        })
    })
  }
}
/** The other window: it holds the lock until it releases it, or loses it to a steal. */
function otherWindow(locks: FakeLocks, id: string, steal = false) {
  let release!: () => void
  const lost = vi.fn()
  locks
    .request(
      `gladoffice-file:${id}`,
      steal ? { steal: true } : {},
      () => new Promise<void>((resolve) => (release = resolve)),
    )
    .catch(lost)
  return { release: () => release(), lost }
}

const setLocks = (value: FakeLocks | undefined) =>
  Object.defineProperty(navigator, 'locks', { value, configurable: true })

let workspace: typeof import('../src/lib/workspace.svelte')
let locks: typeof import('../src/lib/workspace/file-lock')
let manager: FakeLocks
type Tab = InstanceType<typeof workspace.Tab>
const file = (id = 'report', name = 'notes.txt'): OfficeFile => ({
  id,
  name,
  bytes: new Uint8Array([1]),
  mimeType: 'text/plain',
  lastModified: 1,
})
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const sync = async () => {
  locks.syncFileLocks(workspace.workspace.tabs)
  await settle()
}

/** a page editor whose read-only calls are spied */
async function mount(tab: Tab, save = async () => tab.file!) {
  let context!: EditorContext
  const setReadOnly = vi.fn()
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, given: EditorContext): Promise<EditorHandle> => {
      context = given
      return { save, setReadOnly, dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return { context, setReadOnly }
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  manager = new FakeLocks()
  setLocks(manager)
  workspace = await import('../src/lib/workspace.svelte')
  locks = await import('../src/lib/workspace/file-lock')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs].reverse()) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
  setLocks(undefined)
  f.autosave.get.mockImplementation(async () => undefined)
})

it('a tab takes the lock of its file and releases it when it closes', async () => {
  const tab = workspace.createTab('code', file())
  await sync()
  expect(manager.held.has('gladoffice-file:report')).toBe(true)
  expect(tab.openElsewhere).toBe(false)
  await workspace.closeTab(tab)
  await sync()
  expect(manager.held.has('gladoffice-file:report')).toBe(false)
})

it('another window with an unsaved document blocks Clear all data; this window’s own do not', async () => {
  // shell.md, Install › Storage: that window's recovery copy would go with the databases
  const copy = (id: string) => ({ ...file(id), id })
  workspace.createTab('code', file())
  await sync()
  f.autosave.list.mockResolvedValue([copy('report')] as never)
  expect(await locks.unsavedInOtherWindows()).toBe(false)
  const other = otherWindow(manager, 'draft')
  expect(await locks.unsavedInOtherWindows()).toBe(false)
  f.autosave.list.mockResolvedValue([copy('report'), copy('draft')] as never)
  expect(await locks.unsavedInOtherWindows()).toBe(true)
  other.release()
  await settle()
  // an orphaned copy no window shows is what Clear all data deletes
  expect(await locks.unsavedInOtherWindows()).toBe(false)
})

it('a tab whose file is locked elsewhere is read-only and its save is refused', async () => {
  otherWindow(manager, 'report')
  const tab = workspace.createTab('code', file())
  await mount(tab)
  await sync()
  expect(tab.openElsewhere).toBe(true)
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(await workspace.saveTab(tab, true)).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.notify).toHaveBeenCalled()
  const notice = f.notify.mock.calls.at(-1)![0] as string | (() => string)
  expect(typeof notice === 'function' ? notice() : notice).toContain('openElsewhereSaveBlocked')
  // no fault of the app: the notice offers no Report on GitHub
  expect(isInputError(f.notify.mock.calls.at(-1)![1])).toBe(true)
})

it('Edit here steals the lock and the tab that lost it becomes read-only', async () => {
  const other = otherWindow(manager, 'report')
  const tab = workspace.createTab('code', file())
  await mount(tab)
  await sync()
  expect(tab.openElsewhere).toBe(true)
  const send = vi.spyOn(tab, 'send')
  locks.takeOver(tab)
  await settle()
  expect(tab.openElsewhere).toBe(false)
  // the strip goes with its button, so the editor takes the focus
  expect(send.mock.calls.at(-1)).toEqual([{ type: 'focus' }])
  expect(other.lost).toHaveBeenCalled()
  expect(await workspace.saveTab(tab)).toBe(true)
  // the other window's own Edit here takes it back
  otherWindow(manager, 'report', true)
  await settle()
  expect(tab.openElsewhere).toBe(true)
})

it('a tab that loses the lock writes its unsaved edit to its recovery copy', async () => {
  const tab = workspace.createTab('code', file())
  const { context } = await mount(tab)
  await sync()
  context.onDirty(true)
  expect(f.autosave.put).not.toHaveBeenCalled()
  otherWindow(manager, 'report', true)
  await vi.waitFor(() => expect(f.autosave.put).toHaveBeenCalledTimes(1))
  expect(tab.openElsewhere).toBe(true)
  expect(tab.dirty).toBe(true)
  // the copy is the other window's from now on
  await vi.waitFor(() => expect(tab.copy).toBeDefined())
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenCalledTimes(1)
})

it('a read-only tab writes no recovery copy, not even of an edit made in it', async () => {
  otherWindow(manager, 'report')
  const tab = workspace.createTab('code', file(), {
    id: 't1',
    kind: 'code',
    fileId: 'report',
    title: 'notes.txt',
    dirty: true,
  })
  // restored from its copy, which is its last one (save.ts, restoredFrom)
  tab.copy = { file: tab.file!, rev: tab.editRev }
  const { context } = await mount(tab)
  await sync()
  expect(tab.openElsewhere).toBe(true)
  // hiding or reloading the page writes nothing over the other window's newer copy
  await workspace.autosave(tab)
  expect(f.autosave.put).not.toHaveBeenCalled()
  // an editor without a read-only mode takes one
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(f.autosave.put).not.toHaveBeenCalled()
  // Edit here gives the right to write it
  locks.takeOver(tab)
  await settle()
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenCalledTimes(1)
})

it('a draft the editor commits as it becomes read-only is in the recovery copy', async () => {
  const tab = workspace.createTab('docs', file())
  const { context, setReadOnly } = await mount(tab)
  await sync()
  setReadOnly.mockImplementation(() => context.onDirty(true))
  otherWindow(manager, 'report', true)
  await vi.waitFor(() => expect(f.autosave.put).toHaveBeenCalledTimes(1))
})

it('a copy still being made as editing goes never replaces the newer one of the other window', async () => {
  const tab = workspace.createTab('code', file())
  let finish!: () => void
  const { context } = await mount(tab, async () => {
    await new Promise<void>((resolve) => (finish = resolve))
    return { ...file(), lastModified: 20 }
  })
  await sync()
  context.onDirty(true)
  otherWindow(manager, 'report', true)
  await vi.waitFor(() => expect(finish).toBeDefined())
  f.autosave.get.mockResolvedValue({ ...file(), lastModified: 30 })
  finish()
  await tab.recovery.pause()
  tab.recovery.resume()
  expect(f.autosave.put).not.toHaveBeenCalled()
  // the edit is in no copy: closing and reloading ask about it
  expect([tab.dirty, tab.copy]).toEqual([true, undefined])
})

it("Reload after Edit here leaves the other window's newer copy, unless this tab was edited", async () => {
  otherWindow(manager, 'report')
  const tab = workspace.createTab('code', file(), {
    id: 't1',
    kind: 'code',
    fileId: 'report',
    title: 'notes.txt',
    dirty: true,
  })
  tab.copy = { file: { ...file(), lastModified: 10 }, rev: tab.editRev }
  const { context } = await mount(tab)
  await sync()
  locks.takeOver(tab)
  await settle()
  f.autosave.get.mockResolvedValue({ ...file(), lastModified: 30 })
  const { prepareReload } = await import('../src/lib/workspace/state.svelte')
  await prepareReload()
  expect(f.autosave.put).not.toHaveBeenCalled()
  context.onDirty(true)
  await prepareReload()
  expect(f.autosave.put).toHaveBeenCalledTimes(1)
})

it('a Save over the file is refused if editing went while it ran; one to another file is not', async () => {
  const tab = workspace.createTab('code', file())
  await mount(tab)
  await sync()
  let own = true
  f.files.save.mockImplementation((async (
    saved: unknown,
    options: { onWrite(own: boolean): void },
  ) => {
    if (own) otherWindow(manager, 'report', true)
    await settle()
    options.onWrite(own)
    return saved
  }) as never)
  expect(await workspace.saveTab(tab)).toBe(false)
  const notice = f.notify.mock.calls.at(-1)![0] as () => string
  expect(notice()).toContain('openElsewhereSaveBlocked')
  locks.takeOver(tab)
  await settle()
  own = false
  expect(await workspace.saveTab(tab, true)).toBe(true)
  f.files.save.mockImplementation(async (saved: unknown) => saved)
})

it("a tab reopened in place keeps its window's lock", async () => {
  const first = workspace.createTab('code', file())
  await sync()
  const held = manager.held.get('gladoffice-file:report')
  expect(held).toBeDefined()
  const reopened = new workspace.Tab('t2', 'docs', 'notes.txt', file(), false)
  locks.syncFileLocks([reopened])
  await settle()
  expect(manager.held.get('gladoffice-file:report')).toBe(held)
  expect(reopened.openElsewhere).toBe(false)
  // first is gone from the list the shell hands over; its own close changes nothing more
  locks.syncFileLocks([reopened, first])
  await settle()
  expect(manager.held.get('gladoffice-file:report')).toBe(held)
})

it('the lock follows the tab’s file when a save gives it another id', async () => {
  const tab = workspace.createTab('code', file())
  await mount(tab)
  await sync()
  expect(manager.held.has('gladoffice-file:report')).toBe(true)
  // Save As picks another file, which the platform keeps under its own id
  f.files.save.mockImplementationOnce(async (saved: unknown) => ({
    ...(saved as OfficeFile),
    id: 'report-copy',
    name: 'copy.txt',
  }))
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(tab.docId).toBe('report-copy')
  await sync()
  expect(manager.held.has('gladoffice-file:report-copy')).toBe(true)
  expect(manager.held.has('gladoffice-file:report')).toBe(false)
  // another window may now edit the old file, and is refused the new one
  const other = otherWindow(manager, 'report')
  await settle()
  expect(other.lost).not.toHaveBeenCalled()
  expect(manager.held.has('gladoffice-file:report')).toBe(true)
  expect(tab.openElsewhere).toBe(false)
  other.release()
})

it('the editor hears read-only when it mounts and when the lock changes', async () => {
  otherWindow(manager, 'report')
  const tab = workspace.createTab('code', file())
  await sync()
  expect(tab.openElsewhere).toBe(true)
  const { setReadOnly } = await mount(tab)
  expect(setReadOnly).toHaveBeenCalledWith(true)
  locks.takeOver(tab)
  await settle()
  expect(setReadOnly).toHaveBeenLastCalledWith(false)
})

it('viewers take no lock but the shared one, which keeps their stored copy', async () => {
  const tab = workspace.createTab('ebook', file('book', 'book.epub'))
  await sync()
  expect([...manager.held.keys()]).toEqual(['gladoffice-open:book'])
  otherWindow(manager, 'older-app')
  expect((await locks.openInAnyWindow())!.sort()).toEqual(['book', 'older-app'])
  // a window that only shows a file does not edit it
  expect(await locks.openInAnyWindow(true)).toEqual(['older-app'])
  await workspace.closeTab(tab)
  await sync()
  expect(await locks.openInAnyWindow()).toEqual(['older-app'])
  setLocks(undefined)
  expect(await locks.openInAnyWindow()).toBeUndefined()
})

it('without Web Locks every tab stays editable', async () => {
  setLocks(undefined)
  otherWindow(manager, 'report')
  const tab = workspace.createTab('code', file())
  await mount(tab)
  await sync()
  expect(tab.openElsewhere).toBe(false)
  expect(await workspace.saveTab(tab)).toBe(true)
})

it('editing that goes, comes back and goes again leaves each time a copy of what was typed since', async () => {
  const tab = workspace.createTab('code', file())
  const { context } = await mount(tab, async () => file())
  await sync()
  for (const copies of [1, 2]) {
    context.onDirty(true)
    otherWindow(manager, 'report', true)
    await vi.waitFor(() => expect(f.autosave.put).toHaveBeenCalledTimes(copies))
    await tab.recovery.pause()
    tab.recovery.resume()
    locks.takeOver(tab)
    await settle()
    expect(tab.openElsewhere).toBe(false)
  }
  // nothing typed since: the copy there is, or the other window's, stays
  otherWindow(manager, 'report', true)
  await settle()
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenCalledTimes(2)
})

it('a copy that fails as editing goes is made at the next chance, and only once', async () => {
  const tab = workspace.createTab('code', file())
  const { context } = await mount(tab)
  await sync()
  context.onDirty(true)
  f.autosave.put.mockRejectedValueOnce(new Error('storage'))
  otherWindow(manager, 'report', true)
  await vi.waitFor(() => expect(f.autosave.put).toHaveBeenCalledTimes(1))
  await settle()
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenCalledTimes(2)
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenCalledTimes(2)
})

it('a read-only tab closed with its changes discarded leaves the editing window’s copy', async () => {
  const tab = workspace.createTab('code', file())
  const { context } = await mount(tab)
  await sync()
  context.onDirty(true)
  otherWindow(manager, 'report', true)
  await vi.waitFor(() => expect(tab.copy).toBeDefined())
  f.autosave.remove.mockClear()
  await workspace.closeTab(tab)
  expect(tab.closed).toBe(true)
  expect(f.autosave.remove).not.toHaveBeenCalled()
})
