// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Recovery copies and the files they belong to (docs/spec/shell.md, Recovery): a copy
// older than the saved file never comes back, and a document that was never saved
// leaves no copy behind when it is closed unchanged.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorContext,
  EditorHandle,
  EditorSaveOptions,
  OfficeFile,
  Platform,
} from '@gladoffice/platform'
import { MemoryStorage } from './platform-storage'

const f = vi.hoisted(() => ({ platform: undefined as unknown, notify: vi.fn() }))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  get platform() {
    return f.platform
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
let confirmAnswer: boolean | 'other' | undefined = true
vi.mock('../src/lib/dialogs.svelte', () => ({
  askConfirm: vi.fn(async () => confirmAnswer),
  askConfirmAnswer: vi.fn(async (text: { other?: { pick(): void } }) => {
    if (confirmAnswer !== 'other') return confirmAnswer
    text.other?.pick()
    return false
  }),
  askClose: vi.fn(async () => 'discard'),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: { names?: string }) => (params?.names ? `${key} ${params.names}` : key),
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

/** The text of every notice shown so far (lazy notices are read as the shell shows them). */
const notified = () =>
  f.notify.mock.calls.map(([message]: unknown[]) =>
    typeof message === 'function' ? message() : message,
  )
const encode = (value: string) => Uint8Array.from(new TextEncoder().encode(value))
const text = (file: OfficeFile | undefined) => file && new TextDecoder().decode(file.bytes)
const officeFile = (id: string, name: string, content: string): OfficeFile => ({
  id,
  name,
  bytes: encode(content),
  mimeType: 'application/octet-stream',
  lastModified: 1,
})

let storage: MemoryStorage
let platform: Platform
let disk: string
let duringWrite: (() => void) | undefined
/** the browser's pickers a test offers: none by default */
let pickers: object
let workspace: typeof import('../src/lib/workspace.svelte')
const prepareReload = async () =>
  (await import('../src/lib/workspace/state.svelte')).prepareReload()
/** every shell this file loaded: the tabs one of them left open are closed after its test */
const loaded: (typeof import('../src/lib/workspace.svelte'))[] = []
/**
 * The timers the shells set (the session is saved 250 ms after a tab changes, a recovery copy
 * 3 s after input rests). A page's timers die with the page, so a reload and the end of a
 * test end them here: a shell an earlier test left behind must not write its session or its
 * recovery copy into the storage of the test that runs 250 ms later.
 */
let shellTimers = new Set<ReturnType<typeof setTimeout>>()
let clearShellTimer: typeof clearTimeout = clearTimeout
function endShellTimers() {
  for (const timer of shellTimers) clearShellTimer(timer)
  shellTimers.clear()
}
/** Load a fresh shell, as a reload does: the one that was open is gone, and its timers with it. */
async function loadShell() {
  endShellTimers()
  vi.resetModules()
  workspace = await import('../src/lib/workspace.svelte')
  loaded.push(workspace)
}

/** The stored tab list is the one on screen: it follows a change 250 ms later. */
const sessionSaved = () =>
  vi.waitFor(
    async () => {
      const saved = await platform.settings.get<{
        tabs: { id: string }[]
        active: string
        empty?: unknown[]
      } | null>('shell.session', null)
      const { tabs, active } = workspace.workspace
      expect([saved?.tabs.map((tab) => tab.id), saved?.active]).toEqual([
        tabs.filter((tab) => tab.docId).map((tab) => tab.id),
        active,
      ])
      return saved!
    },
    { timeout: 10_000 },
  )

/** Mount a tab whose editor serializes whatever `content()` returns. */
async function mount(
  tab: import('../src/lib/workspace.svelte').Tab,
  serialized: (options?: EditorSaveOptions) => OfficeFile | Promise<OfficeFile>,
): Promise<EditorContext> {
  let context!: EditorContext
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      return { save: async (options) => serialized(options), dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return context
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  const realSetTimeout = globalThis.setTimeout
  clearShellTimer = globalThis.clearTimeout
  shellTimers = new Set()
  vi.stubGlobal('setTimeout', (...args: Parameters<typeof setTimeout>) => {
    const timer = realSetTimeout(...args)
    shellTimers.add(timer)
    return timer
  })
  storage = new MemoryStorage()
  disk = 'v0'
  duringWrite = undefined
  pickers = {}
  const handle = {
    name: 'Report.docx',
    kind: 'file',
    getFile: async () => new File([disk], 'Report.docx'),
    createWritable: async () => ({
      write: async (bytes: Uint8Array) => {
        disk = new TextDecoder().decode(bytes)
        duringWrite?.()
      },
      close: async () => {},
    }),
  }
  const original = officeFile('report', 'Report.docx', 'v0')
  await storage.write([
    { store: 'files', key: 'report', value: { id: 'report', file: original, accessedAt: 1 } },
    { store: 'handles', key: 'report', value: { id: 'report', handle } },
  ])
  const { createPlatform } = await import('@gladoffice/platform/platform')
  platform = createPlatform({ storage, pickers: () => pickers })
  f.platform = platform
  workspace = await import('../src/lib/workspace.svelte')
  loaded.push(workspace)
})
afterEach(async () => {
  // A tab left open keeps its real timers (a recovery copy 3 s after the last input), and the
  // platform mock points at the next test's storage: closed, it writes nothing there.
  for (const shell of loaded.splice(0)) {
    for (const tab of shell.workspace.tabs) {
      tab.closed = true
      clearTimeout(tab.autosaveTimer)
    }
    // its listeners stay on the window: it has nothing left to ask about on leaving
    shell.workspace.tabs = []
  }
  // a test that failed between useFakeTimers and useRealTimers must not leave them to the next
  vi.useRealTimers()
  endShellTimers()
  // a part the shell loads after a save would load into the next test's modules, half-way
  await vi.dynamicImportSettled()
  vi.unstubAllGlobals()
})

it.each([
  ['a Home hash navigation during session recovery stays on Home', false],
  ['a Home button navigation during session recovery stays on Home', true],
] as const)('%s', async (_name, updateRoute) => {
  await platform.settings.set('shell.session', {
    tabs: [
      { id: 'report-tab', kind: 'docs', fileId: 'report', title: 'Report.docx', dirty: false },
    ],
    active: 'report-tab',
  })
  let resume!: () => void
  const waiting = new Promise<void>((resolve) => (resume = resolve))
  const getFile = platform.files.get.bind(platform.files)
  const read = vi.spyOn(platform.files, 'get').mockImplementation(async (id, options) => {
    await waiting
    return getFile(id, options)
  })
  const restoring = workspace.restoreSession('report-tab')
  await vi.waitFor(() => expect(read).toHaveBeenCalledWith('report', expect.anything()))
  // Home is already visible while the file is loading; choosing it still counts.
  expect(workspace.workspace.active).toBe('home')
  workspace.activate('home', updateRoute)
  resume()
  await restoring
  expect(workspace.workspace.active).toBe('home')
  expect(workspace.workspace.tabs.map((tab) => [tab.id, text(tab.file), tab.dirty])).toEqual([
    ['report-tab', 'v0', false],
  ])
})

it("open_check finds a tab still restoring by its saved session's path", async () => {
  await platform.settings.set('shell.session', {
    tabs: [{ id: 'report-tab', kind: 'docs', fileId: 'report', title: 'Report.docx', dirty: true }],
    active: 'report-tab',
  })
  vi.spyOn(platform.files, 'path').mockImplementation((id) =>
    id === 'report' ? '/home/u/Report.docx' : undefined,
  )
  let resume!: () => void
  const waiting = new Promise<void>((resolve) => (resume = resolve))
  const getFile = platform.files.get.bind(platform.files)
  const read = vi.spyOn(platform.files, 'get').mockImplementation(async (id, options) => {
    await waiting
    return getFile(id, options)
  })
  const { openTabPaths } = await import('../src/lib/workspace/state.svelte')
  const restoring = workspace.restoreSession('report-tab')
  await vi.waitFor(() => expect(read).toHaveBeenCalledWith('report', expect.anything()))
  expect(workspace.workspace.tabs).toEqual([])
  const report = { tabId: 'report-tab', title: 'Report.docx', path: '/home/u/Report.docx' }
  expect(openTabPaths()).toEqual([{ ...report, dirty: true }])
  resume()
  await restoring
  expect(openTabPaths()).toEqual([expect.objectContaining(report)])
})

it('session recovery follows the startup route or saved active tab without navigation', async () => {
  await storage.write([
    {
      store: 'files',
      key: 'notes',
      value: { id: 'notes', file: officeFile('notes', 'Notes.txt', 'notes'), accessedAt: 1 },
    },
  ])
  for (const [route, active] of [
    ['home', 'home'],
    ['report-tab', 'report-tab'],
    ['unknown', 'notes-tab'],
  ] as const) {
    await loadShell()
    await platform.settings.set('shell.session', {
      tabs: [
        { id: 'report-tab', kind: 'docs', fileId: 'report', title: 'Report.docx', dirty: false },
        { id: 'notes-tab', kind: 'code', fileId: 'notes', title: 'Notes.txt', dirty: false },
      ],
      active: 'notes-tab',
    })
    await workspace.restoreSession(route)
    expect(workspace.workspace.active).toBe(active)
    expect(text(workspace.workspace.tabs[0]!.file)).toBe('v0')
  }
})

it('a session saved with a picture tab restores it in Image', async () => {
  // the Image editor's kind id was picture (shell.md, Stored data from older versions)
  await storage.write([
    {
      store: 'files',
      key: 'photo',
      value: { id: 'photo', file: officeFile('photo', 'Photo.png', 'png'), accessedAt: 1 },
    },
  ])
  await platform.settings.set('shell.session', {
    tabs: [
      {
        id: 'photo-tab',
        kind: 'picture',
        fileId: 'photo',
        title: 'Holiday',
        dirty: true,
        renamed: true,
      },
    ],
    active: 'photo-tab',
  })
  await workspace.restoreSession('photo-tab')
  const restored = workspace.workspace.tabs.map((tab) => [
    tab.id,
    tab.kind,
    tab.title,
    tab.dirty,
    tab.renamed,
    text(tab.file),
  ])
  expect(restored).toEqual([['photo-tab', 'image', 'Holiday', true, true, 'png']])
})

it('a successful save removes an older recovery copy so a reload opens the saved file', async () => {
  let content = 'v0'
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => ({
    ...officeFile('report', 'Report.docx', content),
    // Docs stamps the save time into the file, so no two captures are equal
    lastModified: Date.now(),
  }))
  // the debounced recovery copy holds the first edit
  content = 'v1'
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(text(await platform.autosave.get('report'))).toBe('v1')
  // a second edit is saved before the next recovery copy
  content = 'v2'
  context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(disk).toBe('v2')
  expect(tab.dirty).toBe(false)
  expect(await platform.autosave.get('report')).toBeUndefined()

  // the reload restores the saved file, clean
  await platform.settings.set('shell.session', {
    tabs: [{ id: tab.id, kind: 'docs', fileId: 'report', title: 'Report.docx', dirty: false }],
    active: tab.id,
  })
  await loadShell()
  await workspace.restoreSession('home')
  const restored = workspace.workspace.tabs[0]!
  expect(text(restored.file)).toBe('v2')
  expect(restored.dirty).toBe(false)
  expect(notified()).not.toContain('recoveryAvailable')
})

it('an edit made during a save keeps a recovery copy of the newer content', async () => {
  let content = 'v1'
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
  context.onDirty(true)
  // the user types again while the file is being written
  duringWrite = () => {
    content = 'v2'
    context.onDirty(true)
  }
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(disk).toBe('v1')
  expect(tab.dirty).toBe(true)
  await vi.waitFor(async () => expect(text(await platform.autosave.get('report'))).toBe('v2'))
})

it.each([
  ['an untouched new document', () => officeFile('new-doc', 'Untitled document.docx', 'blank')],
  [
    'an untouched converted copy of an opened CSV',
    () => officeFile('converted', 'People.xlsx', 'workbook'),
  ],
])('closing %s leaves no recovery copy', async (_name, serialized) => {
  const tab = workspace.createTab('sheets')
  await mount(tab, serialized)
  // the first recovery copy follows the mount
  await workspace.autosave(tab)
  const id = serialized().id
  expect(await platform.autosave.get(id)).toBeDefined()
  expect(tab.dirty).toBe(false)
  await workspace.closeTab(tab)
  expect(workspace.workspace.tabs).toEqual([])
  expect(await platform.autosave.get(id)).toBeUndefined()

  await loadShell()
  await workspace.restoreSession('home')
  expect(notified()).not.toContain('recoveryAvailable')
})

it('closing an untouched new document while its first recovery copy is written leaves none', async () => {
  const tab = workspace.createTab('docs')
  await mount(tab, () => officeFile('new-doc', 'Untitled document.docx', 'blank'))
  const put = platform.autosave.put.bind(platform.autosave)
  let write!: () => void
  const free = new Promise<void>((resolve) => (write = resolve))
  const writing = vi.spyOn(platform.autosave, 'put').mockImplementation(async (file) => {
    await free
    await put(file)
  })
  const copy = workspace.autosave(tab)
  await vi.waitFor(() => expect(writing).toHaveBeenCalled())
  // the tab goes at once, not when the copy is written
  await workspace.closeTab(tab)
  expect(workspace.workspace.tabs).toEqual([])
  const removed = vi.spyOn(platform.autosave, 'remove')
  write()
  await copy
  await vi.waitFor(() => expect(removed).toHaveBeenCalled())
  await Promise.all(removed.mock.results.map((result) => result.value))
  expect(await platform.autosave.get('new-doc')).toBeUndefined()
})

it('closing a clean tab on a saved file keeps the file and its recent entry', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  await mount(tab, () => officeFile('report', 'Report.docx', 'v0'))
  await workspace.closeTab(tab)
  expect(await platform.files.get('report')).toBeDefined()
})

async function reload(
  tabs: { id: string; kind: string; fileId: string; title?: string; dirty: boolean }[],
) {
  await platform.settings.set('shell.session', {
    tabs: tabs.map((tab) => ({ title: tab.fileId, ...tab })),
    active: tabs[0]?.id ?? 'home',
  })
  await loadShell()
  await workspace.restoreSession('home')
}

it('an opened file viewed without edits gets no recovery copy and comes back clean', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  // the editor re-serializes the untouched document (a re-zipped docx is not byte-identical)
  await mount(tab, () => officeFile('report', 'Report.docx', 'v0 re-zipped'))
  // a new document, by contrast, has its first copy shortly after the mount
  const fresh = workspace.createTab('docs')
  await mount(fresh, () => officeFile('new-doc', 'Untitled document.docx', 'blank'))
  await vi.advanceTimersByTimeAsync(2000)
  vi.useRealTimers()
  expect(tab.dirty).toBe(false)
  expect(await platform.autosave.get('report')).toBeUndefined()
  expect(text(await platform.autosave.get('new-doc'))).toBe('blank')
  await reload([
    { id: 'x', kind: 'docs', fileId: 'report', dirty: false },
    { id: 'y', kind: 'docs', fileId: 'new-doc', dirty: false },
  ])
  // neither tab was edited, so neither comes back as unsaved work
  expect(workspace.workspace.tabs.map((restored) => restored.dirty)).toEqual([false, false])
  expect(notified()).not.toContain('restored')
})

it('closing a clean tab removes its recovery copy, so an older copy is never offered as newer', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  await mount(tab, () => officeFile('report', 'Report.docx', 'v0 restamped'))
  // a copy of the untouched file (written by an earlier version, or before a save)
  await workspace.autosave(tab)
  expect(await platform.autosave.get('report')).toBeDefined()
  await workspace.closeTab(tab)
  expect(await platform.autosave.get('report')).toBeUndefined()
  await reload([])
  expect(notified()).not.toContain('recoveryAvailable')
})

it('reopening in the other editor after Discard opens the saved file, not the discarded edit', async () => {
  await storage.write([
    {
      store: 'files',
      key: 'notes',
      value: { id: 'notes', file: officeFile('notes', 'Notes.md', 'saved'), accessedAt: 1 },
    },
  ])
  let content = 'saved'
  const tab = workspace.createTab('code', (await platform.files.get('notes'))!)
  const context = await mount(tab, () => officeFile('notes', 'Notes.md', content))
  content = 'discard me'
  context.onDirty(true)
  await workspace.autosave(tab)
  // the close dialog answers Discard
  await workspace.reopenIn(tab, 'docs')
  const next = workspace.workspace.tabs[0]!
  expect(next.kind).toBe('docs')
  expect(text(next.file)).toBe('saved')
  expect(next.dirty).toBe(false)
})

it('a background capture the editor cancels is not reported as a recovery failure', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => {
    // PDF cancels a recovery capture while edits keep landing
    throw new DOMException('The save was cancelled.', 'AbortError')
  })
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(f.notify).not.toHaveBeenCalled()
  expect(tab.dirty).toBe(true)
})

it('closing a clean window preserves another window recovery', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  await mount(tab, () => officeFile('report', 'Report.docx', 'v0'))
  const { createPlatform } = await import('@gladoffice/platform/platform')
  const otherWindow = createPlatform({ storage, pickers: () => ({}) })
  await otherWindow.autosave.put(officeFile('report', 'Report.docx', 'B unsaved changes'))
  await workspace.closeTab(tab)
  expect(text(await otherWindow.autosave.get('report'))).toBe('B unsaved changes')
  await reload([{ id: 'other', kind: 'docs', fileId: 'report', dirty: true }])
  expect(text(workspace.workspace.tabs[0]!.opens)).toBe('B unsaved changes')
  expect(workspace.workspace.tabs[0]!.dirty).toBe(true)
})

it('closing a clean tab preserves a newer recovery written by another window', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  await mount(tab, () => officeFile('report', 'Report.docx', 'v0 restamped'))
  await workspace.autosave(tab)
  const { createPlatform } = await import('@gladoffice/platform/platform')
  const otherWindow = createPlatform({ storage, pickers: () => ({}) })
  await otherWindow.autosave.put(officeFile('report', 'Report.docx', 'B later changes'))
  await workspace.closeTab(tab)
  expect(text(await otherWindow.autosave.get('report'))).toBe('B later changes')
})

/** A second window on the same storage writes a newer recovery copy of the report. */
async function otherWindowWrites(content: string) {
  const { createPlatform } = await import('@gladoffice/platform/platform')
  const other = createPlatform({ storage, pickers: () => ({}) })
  await other.autosave.put(officeFile('report', 'Report.docx', content))
  return other
}

it('saving keeps a newer recovery written by another window', async () => {
  let content = 'A v1'
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
  context.onDirty(true)
  await workspace.autosave(tab)
  const other = await otherWindowWrites('B later changes')
  content = 'A v2'
  context.onDirty(true)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(disk).toBe('A v2')
  expect(text(await other.autosave.get('report'))).toBe('B later changes')
})

it('discarding keeps a newer recovery written by another window', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', 'A unsaved'))
  context.onDirty(true)
  await workspace.autosave(tab)
  const other = await otherWindowWrites('B later changes')
  await workspace.closeTab(tab)
  expect(tab.closed).toBe(true)
  expect(text(await other.autosave.get('report'))).toBe('B later changes')
})

it('discarding removes the recovery copy this tab wrote', async () => {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', 'A unsaved'))
  context.onDirty(true)
  await workspace.autosave(tab)
  await workspace.closeTab(tab)
  expect(await platform.autosave.get('report')).toBeUndefined()
})

it('saving a tab restored from a recovery copy removes that copy', async () => {
  await platform.autosave.put(officeFile('report', 'Report.docx', 'recovered work'))
  await reload([{ id: 'r', kind: 'docs', fileId: 'report', dirty: true }])
  const tab = workspace.workspace.tabs[0]!
  // its file exists: the file is its own, not the recovery copy (shell.md, Save as type)
  expect(tab.named).toBe(true)
  await mount(tab, () => officeFile('report', 'Report.docx', 'recovered work, saved'))
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(await platform.autosave.get('report')).toBeUndefined()
})

it.each([
  ['the session', [{ id: 'r', kind: 'sheets', fileId: 'report', title: 'Data.xls', dirty: true }]],
  ['the notice', []],
] as const)(
  "a restored tab whose recovery copy is in another format saves in its own file's format (from %s)",
  async (from, session) => {
    await storage.write([
      {
        store: 'files',
        key: 'report',
        value: { id: 'report', file: officeFile('report', 'Data.xls', 'a,b'), accessedAt: 1 },
      },
    ])
    disk = 'a,b'
    await platform.autosave.put(officeFile('report', 'Data.xlsx', 'workbook'))
    await reload([...session])
    if (from === 'the notice') {
      const offer = f.notify.mock.calls.find((call: unknown[]) => Array.isArray(call[2]))!
      await offer[2][0].run()
    }
    const tab = workspace.workspace.tabs[0]!
    const asked: unknown[] = []
    await workspace.mountInPage(tab, document.createElement('div'), async () => ({
      mountEditor: async (_container, context): Promise<EditorHandle> => {
        // every editor names what it opened: here the copy
        context.onTitle('Data.xlsx')
        return {
          // the editor opened the workbook: its own format is the one it is told, as its own
          save: async (options) => {
            asked.push([options?.format, options?.ownFormat])
            return options?.format === 'xls'
              ? officeFile('report', 'Data.xls', 'a,b,c')
              : officeFile('report', 'Data.xlsx', 'workbook, saved')
          },
          saveFormats: () => [
            { id: 'xlsx', extensions: ['xlsx'], mimeType: 'application/xlsx' },
            { id: 'xls', extensions: ['xls'], mimeType: 'application/vnd.ms-excel' },
          ],
          dispose: vi.fn(),
        }
      },
    }))
    expect(tab.title).toBe('Data.xls')
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(asked).toEqual([['xls', true]])
    expect(disk).toBe('a,b,c')
    // a format chosen in Save As is not the tab's own by that
    expect(await workspace.saveTab(tab, true, { format: 'xls' })).toBe(true)
    expect(asked.at(-1)).toEqual(['xls', undefined])
  },
)

it.each([
  ['a session reload', false],
  ['opening its file', true],
] as const)(
  'a restored recovery copy no save check passed is saved as a new file, never over its own (%s)',
  async (_name, opening) => {
    await platform.autosave.put({
      ...officeFile('report', 'Report.docx', 'unchecked work'),
      saveAsFirst: true,
    })
    // the save picker gives a new file
    let copy = ''
    const showSaveFilePicker = vi.fn(async () => ({
      name: 'Copy.docx',
      kind: 'file',
      getFile: async () => new File([copy], 'Copy.docx'),
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => void (copy = new TextDecoder().decode(bytes)),
        close: async () => {},
      }),
    }))
    const { createPlatform } = await import('@gladoffice/platform/platform')
    platform = createPlatform({
      storage,
      pickers: () => ({ showSaveFilePicker }) as never,
      confirm: vi.fn(async () => true),
    })
    f.platform = platform
    if (opening) {
      await loadShell()
      await workspace.openFile((await platform.files.get('report'))!)
    } else await reload([{ id: 'r', kind: 'docs', fileId: 'report', dirty: true }])
    const tab = workspace.workspace.tabs[0]!
    expect(text(tab.file)).toBe('v0')
    // an unedited Docs capture is the copy it opened, mark included
    await mount(tab, () => ({
      ...officeFile('report', 'Report.docx', 'unchecked work'),
      saveAsFirst: true,
    }))
    // the copy's edits go to the picked file, unmarked; the original keeps its bytes
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(showSaveFilePicker).toHaveBeenCalledOnce()
    expect(copy).toBe('unchecked work')
    expect(tab.file?.name).toBe('Copy.docx')
    expect(tab.file?.saveAsFirst).toBeUndefined()
    expect(disk).toBe('v0')
  },
)

it.each([
  ['Talk.mp3', 'Talk.wav', undefined, true],
  ['Talk.mp3', 'Talk.wav', true, false],
  ['Talk.wav', 'Talk.wav', undefined, false],
] as const)(
  'a restored sound saves over its file only when its copy kept the tags (%s from %s, keepsTags %s)',
  async (own, copy, keepsTags, asks) => {
    await storage.write([
      {
        store: 'files',
        key: 'talk',
        value: { id: 'talk', file: officeFile('talk', own, 'sound'), accessedAt: 1 },
      },
    ])
    await platform.autosave.put({
      ...officeFile('talk', copy, 'edited sound'),
      ...(keepsTags ? { keepsTags } : {}),
    })
    await reload([{ id: 'a', kind: 'audio', fileId: 'talk', dirty: true }])
    expect(!!workspace.workspace.tabs[0]!.asks?.saveAsFirst).toBe(asks)
  },
)

it.each([
  ['sheets', 'People.json', 'People.xlsx', true],
  ['code', 'People.json', 'People.json', false],
  ['sheets', 'People.csv', 'People.xlsx', true],
  ['sheets', 'People.TSV', 'People.xlsx', true],
] as const)(
  'a text file restored from a workbook copy is never saved over unasked (%s, %s from %s)',
  async (kind, own, copy, asks) => {
    await storage.write([
      {
        store: 'files',
        key: 'people',
        value: { id: 'people', file: officeFile('people', own, '[]'), accessedAt: 1 },
      },
    ])
    await platform.autosave.put(officeFile('people', copy, 'edited'))
    await reload([{ id: 'p', kind, fileId: 'people', dirty: true }])
    expect(!!workspace.workspace.tabs[0]!.asks?.saveAsFirst).toBe(asks)
  },
)

it.each([
  ['image', 'Photo.jpg', undefined, true],
  ['scene3d', 'Chair.glb', undefined, true],
  ['image', 'Photo.jpg', 'known', false],
  ['docs', 'Report.docx', undefined, false],
] as const)(
  'a picture or 3D model restored from an older copy without its base asks where to save (%s %s, base %s)',
  async (kind, name, base, asks) => {
    const { restoredFrom } = await import('../src/lib/workspace/save')
    const tab = workspace.createTab(kind, officeFile('own', name, 'original'))
    restoredFrom(tab, { ...officeFile('own', name, 'edited'), ...(base ? { base } : {}) })
    expect(!!tab.asks?.saveAsFirst).toBe(asks)
  },
)

it('the next recovery copy of a tab that saves as a new file keeps that mark', async () => {
  await platform.autosave.put({
    ...officeFile('report', 'Report.docx', 'unchecked work'),
    saveAsFirst: true,
  })
  await reload([{ id: 'r', kind: 'docs', fileId: 'report', dirty: true }])
  const tab = workspace.workspace.tabs[0]!
  // an undo back to the copy it opened: the editor's clean capture is that copy, unmarked
  const context = await mount(tab, () => officeFile('report', 'Report.docx', 'unchecked work'))
  context.onDirty(true)
  await workspace.autosave(tab)
  expect((await platform.autosave.get('report'))?.saveAsFirst).toBe(true)
})

it.each([
  ['the session', 'Notes.md', false],
  ['the session of a renamed tab', 'Report.md', true],
  ['the notice', 'Notes.md', false],
  ['opening its file', 'Notes.md', false],
] as const)(
  'a copy in another format is restored as a new document of that format, whatever its tab is named (from %s)',
  async (from, title, renamed) => {
    const stored = { id: 'n', file: officeFile('n', 'Notes.md', 'plain'), accessedAt: 1 }
    await storage.write([{ store: 'files', key: 'n', value: stored }])
    const word = { ...officeFile('n', 'Notes.docx', 'word'), mimeType: 'application/docx' }
    await platform.autosave.put({ ...word, asNew: true })
    const suggested: string[] = []
    const { createPlatform } = await import('@gladoffice/platform/platform')
    f.platform = platform = createPlatform({ storage, pickers: () => pickers, abortIsClose: true })
    pickers = {
      showSaveFilePicker: async (options: { suggestedName: string }) => {
        suggested.push(options.suggestedName)
        throw new DOMException('closed', 'AbortError')
      },
    }
    const session = { id: 't', kind: 'docs', fileId: 'n', title, dirty: true, renamed }
    await reload(from.startsWith('the session') ? [session] : [])
    // .md opens in Code & Text, which would show the copy's bytes as text
    if (from === 'opening its file') await workspace.openFile((await platform.files.get('n'))!)
    if (from === 'the notice') {
      const offer = f.notify.mock.calls.find((call: unknown[]) => Array.isArray(call[2]))!
      await offer[2][0].run()
    }
    const asked: unknown[] = []
    const show = async () => {
      const tab = workspace.workspace.tabs[0]!
      expect([tab.kind, tab.file, tab.dirty]).toEqual(['docs', undefined, true])
      let context!: EditorContext
      await workspace.mountInPage(tab, document.createElement('div'), async () => ({
        mountEditor: async (_container, ctx): Promise<EditorHandle> => {
          context = ctx
          ctx.onTitle('Notes.docx')
          return {
            // the editor's own copies are of its Word document, unmarked
            save: async (options) => {
              if (!options?.background) asked.push(options?.format)
              return { ...word, id: ctx.file!.id, bytes: encode('word, edited') }
            },
            saveFormats: () => [
              { id: 'md', extensions: ['md'], mimeType: 'text/markdown' },
              { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
            ],
            dispose: vi.fn(),
          }
        },
      }))
      return { tab, context }
    }
    const { tab, context } = await show()
    expect(tab.title).toBe(renamed ? 'Report.docx' : 'Notes.docx')
    await workspace.renameTab(tab, 'Final.md')
    expect(workspace.currentTabFormat(tab)?.id).toBe('docx')
    expect(await workspace.saveTab(tab)).toBe(false)
    expect([asked, suggested]).toEqual([[undefined], ['Final.md.docx']])
    // its next copy is one of a new document too
    context.onDirty(true)
    await workspace.autosave(tab)
    expect(await copies()).toEqual(['word, edited'])
    await prepareReload()
    await loadShell()
    await workspace.restoreSession('home')
    expect((await show()).tab.title).toBe('Final.md.docx')
    expect(disk).toBe('v0')
  },
)

/** Notes.md, and the Word copy a crash left of it. */
async function wordCopy() {
  const stored = { id: 'n', file: officeFile('n', 'Notes.md', 'plain'), accessedAt: 1 }
  await storage.write([{ store: 'files', key: 'n', value: stored }])
  await platform.autosave.put({ ...officeFile('n', 'Notes.docx', 'word'), asNew: true })
}
const copies = async () => (await platform.autosave.list()).map((file) => text(file)!)

it('a crash while a copy becomes a document of its own leaves one', async () => {
  await wordCopy()
  const write = storage.write.bind(storage)
  const left: string[][] = []
  vi.spyOn(storage, 'write').mockImplementation(async (mutations) => {
    await write(mutations)
    if (mutations[0]?.store === 'autosaves') left.push(await copies())
  })
  await reload([{ id: 't', kind: 'docs', fileId: 'n', dirty: true }])
  expect(left).toEqual([['word', 'word'], ['word']])
  expect(await platform.autosave.get('n')).toBeUndefined()
})

it('Try again on a text file with a Word copy opens the copy as a document of its own', async () => {
  await wordCopy()
  const tab = workspace.createTab('docs', (await platform.files.get('n'))!)
  tab.copy = { file: (await platform.autosave.get('n'))!, rev: tab.editRev }
  workspace.retryTab(tab)
  await vi.waitFor(() => expect(workspace.workspace.tabs[0]?.title).toBe('Notes.docx'))
  expect(workspace.workspace.tabs[0]!.file).toBeUndefined()
  expect(await copies()).toEqual(['word'])
})

it.each(['discard', 'restore'] as const)(
  'a file opened again beside the document restored from its copy leaves that one alone (%s)',
  async (answer) => {
    await wordCopy()
    // no room for the document's own copy at first: the file's stays, and is offered again
    const write = storage.write.bind(storage)
    const full = vi.spyOn(storage, 'write').mockImplementation(async (mutations) => {
      if (mutations[0]?.store !== 'autosaves') return write(mutations)
      throw new DOMException('full', 'QuotaExceededError')
    })
    await reload([{ id: 't', kind: 'docs', fileId: 'n', dirty: true }])
    full.mockRestore()
    expect(await copies()).toEqual(['word'])
    const tab = workspace.workspace.tabs[0]!
    const context = await mount(tab, () => officeFile(tab.docId!, 'Notes.docx', 'word, edited'))
    context.onDirty(true)
    await workspace.autosave(tab)
    context.onDirty(true)
    confirmAnswer = answer === 'discard' ? 'other' : true
    try {
      await workspace.openFile((await platform.files.get('n'))!)
    } finally {
      confirmAnswer = true
    }
    const [, opened] = workspace.workspace.tabs
    expect(opened?.file?.name).toBe(answer === 'discard' ? 'Notes.md' : undefined)
    expect((await copies()).sort()).toEqual(
      answer === 'discard' ? ['word, edited'] : ['word', 'word, edited'],
    )
    // its newer edit still counts as in no copy
    expect(tab.editRev).toBeGreaterThan(tab.copy!.rev)
    // saved, it takes no place of the file's
    vi.spyOn(platform.files, 'save').mockImplementation(async (file) => file)
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(tab.file?.id).not.toBe('n')
    expect(text(await platform.files.get('n'))).toBe('plain')
  },
)

it("Try again after an editor failed to load keeps a restored tab's recovery copy", async () => {
  await platform.autosave.put(officeFile('report', 'Report.docx', 'recovered work'))
  await reload([{ id: 'r', kind: 'docs', fileId: 'report', dirty: true }])
  const tab = workspace.workspace.tabs[0]!
  tab.failure = 'The editor could not load.'
  workspace.retryTab(tab)
  await vi.waitFor(() => expect(workspace.workspace.tabs[0]).not.toBe(tab))
  const next = workspace.workspace.tabs[0]!
  expect(text(next.opens)).toBe('recovered work')
  expect(text(next.file)).toBe('v0')
  expect(next.dirty).toBe(true)
  expect(text(await platform.autosave.get('report'))).toBe('recovered work')
})

it('a restored import keeps the file it was imported from', async () => {
  await workspace.restoreSession('home')
  const tab = workspace.createTab('music', (await platform.files.get('report'))!)
  // the editor gives the imported document a new id (Song.mid as Song.gladmusic)
  const context = await mount(tab, () => officeFile('score', 'Report.gladmusic', 'edited'))
  context.onDirty(true)
  await prepareReload()
  await loadShell()
  await workspace.restoreSession('home')
  const restored = workspace.workspace.tabs[0]!
  expect([restored.file?.id, restored.docId, text(restored.opens)]).toEqual([
    'report',
    'score',
    'edited',
  ])
})

it('a discarded recovery copy is not restored after a reload', async () => {
  await platform.autosave.put(officeFile('report', 'Report.docx', 'declined work'))
  confirmAnswer = 'other'
  try {
    await workspace.openFile((await platform.files.get('report'))!)
  } finally {
    confirmAnswer = true
  }
  const tab = workspace.workspace.tabs[0]!
  expect(text(tab.file)).toBe('v0')
  await reload([{ id: tab.id, kind: 'docs', fileId: 'report', dirty: false }])
  expect(text(workspace.workspace.tabs[0]!.file)).toBe('v0')
  expect(workspace.workspace.tabs[0]!.dirty).toBe(false)
})

it('a recovery copy accepted when its file opens keeps that file as the tab’s own', async () => {
  const { createPlatform } = await import('@gladoffice/platform/platform')
  platform = createPlatform({ storage, pickers: () => ({}), confirm: vi.fn(async () => true) })
  f.platform = platform
  await loadShell()
  await platform.autosave.put(officeFile('report', 'Report.docx', 'recovered work'))
  const tab = (await workspace.openFile((await platform.files.get('report'))!))!
  // the editor shows the copy; the file stays the tab's own (shell.md, Save state)
  expect(text(tab.file)).toBe('v0')
  expect(text(tab.copy?.file)).toBe('recovered work')
  expect(tab.dirty).toBe(true)
  expect(tab.named).toBe(true)
})

it.each([
  ['Cancel, × or Escape', false],
  ['a newer question', undefined],
])('a recovery question closed by %s keeps the copy and asks again', async (_, answer) => {
  await platform.autosave.put(officeFile('report', 'Report.docx', 'unanswered work'))
  confirmAnswer = answer
  try {
    await workspace.openFile((await platform.files.get('report'))!)
  } finally {
    confirmAnswer = true
  }
  expect(workspace.workspace.tabs).toHaveLength(0)
  expect(text(await platform.autosave.get('report'))).toBe('unanswered work')
  // opened again and restored this time
  const tab = await workspace.openFile((await platform.files.get('report'))!)
  expect(text(tab!.copy?.file)).toBe('unanswered work')
})

it('two different files with the same name, time and size open in two tabs', async () => {
  const first = { ...officeFile('a', 'Notes.txt', 'AAAA'), lastModified: 5 }
  const second = { ...officeFile('b', 'Notes.txt', 'BBBB'), lastModified: 5 }
  await workspace.openFile(first)
  await workspace.openFile(second)
  expect(workspace.workspace.tabs.map((tab) => text(tab.file))).toEqual(['AAAA', 'BBBB'])
  // picking the very same file again (a new id, as without file handles) reuses its tab
  await workspace.openFile({ ...officeFile('a2', 'Notes.txt', 'AAAA'), lastModified: 5 })
  expect(workspace.workspace.tabs).toHaveLength(2)
})

it('an identical copy in another folder, opened through its own file handle, opens in a tab of its own', async () => {
  const original = { ...officeFile('client-a', 'Report.txt', 'same'), lastModified: 5 }
  await workspace.openFile(original)
  // a handle-backed file's id is its identity: a copy must not save into the original
  platform.files.diskReader = (id) => (id === 'client-b' ? async () => new Uint8Array() : undefined)
  await workspace.openFile({ ...officeFile('client-b', 'Report.txt', 'same'), lastModified: 5 })
  expect(workspace.workspace.tabs.map((tab) => tab.file?.id)).toEqual(['client-a', 'client-b'])
})

it.each([
  ['Save As', true],
  ['a Save that asks where (a file without a handle)', false],
])('after %s, reopening the original opens it in a tab of its own', async (_name, saveAs) => {
  const { createPlatform } = await import('@gladoffice/platform')
  platform = createPlatform({ storage, pickers: () => pickers })
  f.platform = platform
  let elsewhere = ''
  pickers = {
    showSaveFilePicker: async () => ({
      name: 'Final.docx',
      kind: 'file',
      getFile: async () => new File([elsewhere], 'Final.docx'),
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => (elsewhere = new TextDecoder().decode(bytes)),
        close: async () => {},
      }),
    }),
  }
  const original = { ...officeFile('draft', 'Report.docx', 'v0'), lastModified: 5 }
  await workspace.openFile(original)
  const tab = workspace.workspace.tabs[0]!
  const context = await mount(tab, () => officeFile('draft', 'Report.docx', 'v0'))
  context.onDirty(true)
  expect(await workspace.saveTab(tab, saveAs)).toBe(true)
  expect(tab.file?.name).toBe('Final.docx')
  // the unchanged original, picked again without a file handle (a new id)
  await workspace.openFile({ ...officeFile('draft-again', 'Report.docx', 'v0'), lastModified: 5 })
  expect(workspace.workspace.tabs.map((each) => each.file?.name)).toEqual([
    'Final.docx',
    'Report.docx',
  ])
})

it('a stored record the browser cannot read hides no other recovery copy and stays in storage', async () => {
  const failure = () => new DOMException('Failed to read large IndexedDB value', 'UnknownError')
  for (const [id, name] of [
    ['damaged', 'Lost.md'],
    ['draft', 'Draft.md'],
    ['tab-copy', 'Open.md'],
    ['orphan', 'Orphan.docx'],
    ['report', 'Report.docx'],
  ] as const)
    await platform.autosave.put(officeFile(id, name, `${id} work`))
  await storage.write([{ store: 'files', key: 'orphan', value: { id: 'orphan' } }])
  const unread = [
    ['autosaves', 'damaged'],
    ['autosaves', 'tab-copy'],
    ['files', 'orphan'],
  ]
  const { get, all } = storage
  storage.get = async (store, key) => {
    if (unread.some(([from, id]) => from === store && id === key)) throw failure()
    return get.call(storage, store, key) as never
  }
  // one transaction reads them all, and one bad record ends it
  storage.all = async (store, prefix) => {
    if (store === 'autosaves') throw failure()
    return all.call(storage, store, prefix) as never
  }
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

  await reload([
    { id: 'open-tab', kind: 'code', fileId: 'tab-copy', title: 'Open.md', dirty: true },
    { id: 'report-tab', kind: 'docs', fileId: 'report', title: 'Report.docx', dirty: true },
  ])
  // the tab after the one that failed is back with its work
  expect(workspace.workspace.tabs.map((tab) => text(tab.opens))).toEqual(['report work'])
  expect(notified()).toContain('tabsNotReopened Open.md')
  expect(notified()).not.toContain('restoreTabsFailed')
  const offer = f.notify.mock.calls.find(([message]: unknown[]) =>
    (message as () => string)().startsWith('recoveryAvailable'),
  )!
  await (offer[2] as { run(): unknown }[])[0]!.run()
  expect(workspace.workspace.tabs.map((tab) => text(tab.opens)).sort()).toEqual([
    'draft work',
    'orphan work',
    'report work',
  ])
  const named = logged.mock.calls.map((call) => call.join(' '))
  for (const id of ['damaged', 'tab-copy', 'orphan'])
    expect(named.some((line) => line.includes(id))).toBe(true)
  // nothing is deleted, and who needs every copy is still told that one is missing
  expect(await storage.keys('autosaves')).toEqual(
    expect.arrayContaining(['damaged', 'tab-copy', 'draft']),
  )
  await expect(platform.autosave.list()).rejects.toThrow()
  logged.mockRestore()
})

it('recovery copies no tab claims are offered in one notice, to restore or discard', async () => {
  type Action = { label: () => string; run(): unknown }
  const offer = () => {
    const calls = f.notify.mock.calls.filter(([message]: unknown[]) =>
      String(typeof message === 'function' ? message() : message).startsWith('recoveryAvailable'),
    )
    expect(calls).toHaveLength(1)
    return calls[0]![2] as Action[]
  }
  const orphans = [
    officeFile('a', 'Untitled.md', 'first'),
    officeFile('b', 'Untitled.md', 'second'),
    officeFile('report', 'Report.docx', 'unsaved work'),
  ]
  for (const orphan of orphans) await platform.autosave.put(orphan)

  // Restore opens them all, unsaved
  await workspace.restoreSession('home')
  expect(f.notify.mock.calls.map(([m]: unknown[]) => (m as () => string)())).toContain(
    'recoveryAvailableMany',
  )
  const [restore, discard] = offer()
  expect([restore!.label(), discard!.label()]).toEqual(['restore', 'discardRecovery'])
  await restore!.run()
  expect(workspace.workspace.tabs.map((tab) => tab.title).sort()).toEqual([
    'Report.docx',
    'Untitled.md',
    'Untitled.md',
  ])
  expect(workspace.workspace.tabs.every((tab) => tab.dirty)).toBe(true)
  // each tab opens its own copy: two drafts with one name never swap or merge
  expect(
    workspace.workspace.tabs.map((tab) => [tab.docId, tab.title, text(tab.opens)]).sort(),
  ).toEqual([
    ['a', 'Untitled.md', 'first'],
    ['b', 'Untitled.md', 'second'],
    ['report', 'Report.docx', 'unsaved work'],
  ])
  // a copy of a file that exists keeps that file as its own; one of a new document has none,
  // so its first Save As in another format takes the written file (shell.md, Save as type)
  expect(workspace.workspace.tabs.map((tab) => [tab.title, tab.named]).sort()).toEqual([
    ['Report.docx', true],
    ['Untitled.md', false],
    ['Untitled.md', false],
  ])

  // Discard removes them, except one another window rewrote since the offer (the next
  // start has no tabs: the session the restored tabs saved is set aside)
  await sessionSaved()
  await platform.settings.set('shell.session', { tabs: [], active: 'home' })
  vi.clearAllMocks()
  await loadShell()
  await workspace.restoreSession('home')
  const [, discardAll] = offer()
  await platform.autosave.put(officeFile('b', 'Untitled.md', 'newer'))
  discardAll!.run()
  await vi.waitFor(async () =>
    expect((await platform.autosave.list()).map((file) => text(file))).toEqual(['newer']),
  )

  // one copy is named
  vi.clearAllMocks()
  await loadShell()
  await workspace.restoreSession('home')
  expect(f.notify.mock.calls.map(([m]: unknown[]) => (m as () => string)())).toContain(
    'recoveryAvailable',
  )
})

it('a recovery copy only its bytes place, as a hex edit is, is offered and opens as hex', async () => {
  await platform.autosave.put(officeFile('raw', 'mystery.xyz', '\u0000\u0001\u0002'))
  await workspace.restoreSession('home')
  const [, , actions] = f.notify.mock.calls[0] as unknown as [
    unknown,
    unknown,
    { run(): Promise<void> }[],
  ]
  await actions[0]!.run()
  expect(workspace.workspace.tabs.map(({ kind, dirty }) => [kind, dirty])).toEqual([['hex', true]])
})

it('Clear history keeps the files open tabs show', async () => {
  const other = officeFile('other', 'Other.docx', 'other')
  await storage.write([
    { store: 'files', key: 'other', value: { id: 'other', file: other, accessedAt: 2 } },
  ])
  // a file the tab only started from (Sheets' .xlsb, opened as a new copy) reopens from it too
  workspace.createTab('docs', (await platform.files.get('report'))!).seedFromFile()
  await workspace.refreshRecent()
  // a file stored by an older app joins the list in the background
  await vi.waitFor(() =>
    expect(workspace.recent.files.map((file) => file.id).sort()).toEqual(['other', 'report']),
  )
  // declining keeps everything
  confirmAnswer = false
  await workspace.clearRecent()
  expect(workspace.recent.files).toHaveLength(2)
  confirmAnswer = true
  await workspace.clearRecent()
  expect(workspace.recent.files.map((file) => file.id)).toEqual(['report'])
  expect(await platform.files.get('other')).toBeUndefined()
})

it('Clear history keeps starred files', async () => {
  const other = officeFile('other', 'Other.docx', 'other')
  const third = officeFile('third', 'Third.docx', 'third')
  await storage.write([
    { store: 'files', key: 'other', value: { id: 'other', file: other, accessedAt: 2 } },
    { store: 'files', key: 'third', value: { id: 'third', file: third, accessedAt: 3 } },
  ])
  await workspace.refreshRecent()
  await vi.waitFor(() => expect(workspace.recent.files).toHaveLength(3))
  await workspace.toggleStar(workspace.recent.files.find((file) => file.id === 'other')!)
  expect(workspace.recent.starred).toEqual(['other'])
  confirmAnswer = true
  await workspace.clearRecent()
  expect(workspace.recent.files.map((file) => file.id)).toEqual(['other'])
  // removing one file forgets it and its star at once, without asking
  await workspace.forgetRecent(workspace.recent.files[0]!)
  expect(workspace.recent.files).toEqual([])
  expect(workspace.recent.starred).toEqual([])
  expect(await platform.settings.get('shell.starred', ['?'])).toEqual([])
})

// Data safety (docs/spec/quality.md): what a crash, a discarded tab or a killed browser
// leaves behind is the last recovery copy, so the copies must keep up with the edits.
// A capture of a large document is a long task: it waits for input to rest 3 s (no key,
// no pointer held), then runs in idle time (jsdom has no idle callback: 50 ms later).
it('an edit gets a recovery copy once input rests 3 seconds', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    let content = 'v0'
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
    content = 'typed'
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(2900)
    expect(await platform.autosave.get('report')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(200)
    expect(text(await platform.autosave.get('report'))).toBe('typed')
  } finally {
    vi.useRealTimers()
  }
})

it('the leave-page warning stays on for an edit no recovery copy holds, also once a reload was prepared', async () => {
  // a reload for a new release waits for the service worker while the page stays editable
  // (docs/spec/architecture.md, A release removes the previous release's lazy chunks)
  workspace.startWorkspace()
  let content = 'v0'
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  content = 'typed'
  context.onDirty(true)
  expect(leave()).toBe(true)
  await prepareReload()
  // the copy holds every edit: the reload may go
  expect(leave()).toBe(false)
  content = 'typed more'
  context.onDirty(true)
  expect(leave()).toBe(true)
})

it('a reload whose recovery copy fails stops and asks, and never leaves unasked', async () => {
  const { askConfirm } = await import('../src/lib/dialogs.svelte')
  const asked = vi.mocked(askConfirm)
  workspace.startWorkspace()
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  let stored = false
  const context = await mount(tab, () => {
    if (!stored) throw new TypeError('Failed to fetch dynamically imported module')
    return officeFile('report', 'Report.docx', 'typed')
  })
  context.onDirty(true)
  asked.mockClear()
  confirmAnswer = false
  try {
    expect(await workspace.readyToReload()).toBe(false)
    expect(asked).toHaveBeenCalledOnce()
    expect(asked.mock.calls[0]![0].message).toBe('reloadLosesWork Report.docx')
    // the page stays, and leaving it still asks
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(leave()).toBe(true)
    // agreed to: the browser asks no second time, unless another edit came
    confirmAnswer = true
    expect(await workspace.readyToReload()).toBe(true)
    expect(leave()).toBe(false)
    context.onDirty(true)
    expect(leave()).toBe(true)
    // a copy that was written asks nothing
    asked.mockClear()
    stored = true
    expect(await workspace.readyToReload()).toBe(true)
    expect(asked).not.toHaveBeenCalled()
  } finally {
    confirmAnswer = true
  }
})

it('an empty new tab without a recovery copy comes back after a reload', async () => {
  await workspace.restoreSession('home')
  const blank = { width: 1080, height: 1080, name: 'Untitled poster' }
  const tab = workspace.createTab('design', undefined, undefined, true, undefined, blank)
  expect(tab.docId).toBeUndefined()
  expect(await workspace.readyToReload()).toBe(true)
  await loadShell()
  // the address names the tab that was in front
  await workspace.restoreSession(tab.id)
  const [back] = workspace.workspace.tabs
  expect([back?.id, back?.kind, back?.title, back?.dirty]).toEqual([
    tab.id,
    'design',
    'Untitled poster',
    false,
  ])
  expect(back?.blank).toEqual(blank)
  expect(workspace.workspace.active).toBe(tab.id)
  // once: closed by the reader, it does not return with the next session
  await vi.waitFor(async () => expect((await sessionSaved()).empty).toBeUndefined())
  await loadShell()
  await workspace.restoreSession('home')
  expect(workspace.workspace.tabs).toHaveLength(0)
})

/** what a Reload the reader answers with Cancel asked, one `act` under way meanwhile */
async function askedByReload(act?: () => Promise<void>): Promise<string[]> {
  const { askConfirm } = await import('../src/lib/dialogs.svelte')
  const asked = vi.mocked(askConfirm)
  asked.mockClear()
  confirmAnswer = false
  try {
    const ready = workspace.readyToReload()
    await act?.()
    await ready
    return asked.mock.calls.map(([{ message }]) => message)
  } finally {
    confirmAnswer = true
  }
}

/** a document whose editor finishes each capture when the test says */
async function slowTab() {
  const captures: ((content: string) => void)[] = []
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(
    tab,
    () =>
      new Promise<OfficeFile>((resolve) =>
        captures.push((content) => resolve(officeFile('report', 'Report.docx', content))),
      ),
  )
  const capture = async (n: number, content: string) => {
    await vi.waitFor(() => expect(captures).toHaveLength(n))
    captures[n - 1]!(content)
  }
  return { tab, context, capture }
}

it('Reload copies again what was edited while a copy was made, and asks nothing', async () => {
  const { tab, context, capture } = await slowTab()
  context.onEdit!(1)
  void workspace.autosave(tab)
  context.onEdit!(2)
  expect(
    await askedByReload(async () => {
      await capture(1, 'first')
      context.onEdit!(3)
      await capture(2, 'all of it')
    }),
  ).toEqual([])
  expect(text(await platform.autosave.get('report'))).toBe('all of it')
})

it('Reload lets a running save finish, and asks nothing', async () => {
  const { tab, context, capture } = await slowTab()
  context.onDirty(true)
  const saving = workspace.saveTab(tab)
  expect(await askedByReload(() => capture(1, 'typed'))).toEqual([])
  await saving
  expect(tab.dirty).toBe(false)
})

it('a new tab made from a file or from pictures, with no copy yet, is never reloaded away unasked', async () => {
  await workspace.restoreSession('home')
  const seeded = workspace.createTab('docs', officeFile('seed-1', 'Piece.docx', 'seed'))
  seeded.seedFromFile()
  expect(workspace.reloadRisksWork()).toBe(true)
  // its editor is not up: no copy can be made
  expect(await askedByReload()).toEqual(['reloadLosesWork Piece.docx'])
  await mount(seeded, () => officeFile('seed-1', 'Piece.docx', 'seed'))
  expect(await askedByReload()).toEqual([])
  expect(workspace.reloadRisksWork()).toBe(false)
  const pictures = workspace.createTab('pdf')
  pictures.sources = [officeFile('a', 'a.png', 'a')]
  expect(workspace.reloadRisksWork()).toBe(true)
})

it('the empty tab survives a session save while the reload waits for the new worker', async () => {
  await workspace.restoreSession('home')
  const empty = workspace.createTab('design')
  expect(await workspace.readyToReload()).toBe(true)
  workspace.activate('home')
  await sessionSaved()
  await loadShell()
  await workspace.restoreSession('home')
  expect(workspace.workspace.tabs.map((tab) => tab.id)).toEqual([empty.id])
})

it("each edit asks for its editor's save and recovery code, an open file does not", async () => {
  const { prefetchEditor } = await import('../src/prefetch')
  const forWork = () => vi.mocked(prefetchEditor).mock.calls.filter(([, part]) => part === 'work')
  vi.mocked(prefetchEditor).mockClear()
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', 'typed'))
  expect(forWork()).toEqual([])
  context.onDirty(true)
  context.onDirty(true)
  expect(forWork()).toEqual([
    ['docs', 'work'],
    ['docs', 'work'],
  ])
})

it('typing keeps the recovery copy waiting', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  try {
    workspace.startWorkspace()
    let content = 'v0'
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
    content = 'typed'
    context.onDirty(true)
    // keys every second (a pause of 2 s is no rest), the edit reported once
    for (let second = 0; second < 10; second++) {
      window.dispatchEvent(new Event('keydown'))
      await vi.advanceTimersByTimeAsync(second % 3 === 2 ? 2000 : 1000)
    }
    expect(await platform.autosave.get('report')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(3100)
    expect(text(await platform.autosave.get('report'))).toBe('typed')
  } finally {
    vi.useRealTimers()
  }
})

const pointer = (type: string) => Object.assign(new Event(type), { pointerId: 1 })

it('a held pointer keeps the recovery copy waiting', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  try {
    workspace.startWorkspace()
    let content = 'v0'
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
    // a drag: pressed, moved (an edit), held still
    window.dispatchEvent(pointer('pointerdown'))
    content = 'dragged'
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await platform.autosave.get('report')).toBeUndefined()
    window.dispatchEvent(pointer('pointerup'))
    await vi.advanceTimersByTimeAsync(2900)
    expect(await platform.autosave.get('report')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(200)
    expect(text(await platform.autosave.get('report'))).toBe('dragged')
  } finally {
    vi.useRealTimers()
  }
})

it('the 15 second capture waits for input to rest too', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  try {
    workspace.startWorkspace()
    const { EditorNotReadyError } = await import('@gladoffice/platform')
    let captures = 0
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    // the edit's capture is declined (an editor still busy): the 15 s capture takes it
    const context = await mount(tab, () => {
      captures += 1
      if (captures === 1) throw new EditorNotReadyError()
      return officeFile('report', 'Report.docx', 'edited')
    })
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(4000)
    expect(captures).toBe(1)
    window.dispatchEvent(pointer('pointerdown'))
    // the interval runs at 15 s; the held pointer keeps it waiting
    await vi.advanceTimersByTimeAsync(16_000)
    expect(captures).toBe(1)
    window.dispatchEvent(pointer('pointerup'))
    await vi.advanceTimersByTimeAsync(2900)
    expect(captures).toBe(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(captures).toBe(2)
    expect(text(await platform.autosave.get('report'))).toBe('edited')
  } finally {
    vi.useRealTimers()
  }
})

it('a hidden page writes the recovery copy at once', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  const hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')
  try {
    workspace.startWorkspace()
    let content = 'v0'
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
    content = 'typed just before switching away'
    context.onDirty(true)
    // the browser may discard a hidden tab, or a phone kill it, before any timer runs
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(text(await platform.autosave.get('report'))).toBe('typed just before switching away')
  } finally {
    delete (document as { hidden?: boolean }).hidden
    if (hidden) Object.defineProperty(Document.prototype, 'hidden', hidden)
    vi.useRealTimers()
  }
})

it('edits after the first are still copied every 15 seconds', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  try {
    workspace.startWorkspace()
    let content = 'v0'
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => officeFile('report', 'Report.docx', content))
    content = 'first'
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(3100)
    expect(text(await platform.autosave.get('report'))).toBe('first')
    // typing on without a pause: input never rests, but a copy waits at most 15 s (then
    // an idle moment)
    content = 'second'
    for (let i = 0; i < 16; i++) {
      context.onDirty(true)
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(text(await platform.autosave.get('report'))).toBe('second')
  } finally {
    vi.useRealTimers()
  }
})

it('a tab with no edit since its last copy is not captured again', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  try {
    workspace.startWorkspace()
    let captures = 0
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => {
      captures += 1
      return officeFile('report', 'Report.docx', 'edited')
    })
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(3100)
    expect(captures).toBe(1)
    // a large PDF or workbook left open unsaved is not serialized every 15 s
    await vi.advanceTimersByTimeAsync(60_000)
    expect(captures).toBe(1)
    expect(tab.dirty).toBe(true)
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(3100)
    expect(captures).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

/** a page clock the test moves, with the timers; `hide` hides the page */
async function onPageClock(
  run: (page: { step(ms: number): Promise<void>; hide(): void }) => Promise<void>,
) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  let now = 1000
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
  try {
    workspace.startWorkspace()
    await run({
      async step(ms) {
        for (let at = 0; at < ms; at += 500) {
          now += 500
          await vi.advanceTimersByTimeAsync(500)
        }
      },
      hide() {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
        document.dispatchEvent(new Event('visibilitychange'))
      },
    })
  } finally {
    clock.mockRestore()
    delete (document as { hidden?: boolean }).hidden
    vi.useRealTimers()
  }
}
/** a Docs tab whose copy takes `ms`: when each began, and what each held */
async function slowCopyTab(ms: number) {
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const state = { text: 'v1', began: [] as number[] }
  const context = await mount(tab, async () => {
    state.began.push(performance.now())
    const held = state.text
    await new Promise((done) => setTimeout(done, ms))
    return officeFile('report', 'Report.docx', held)
  })
  const edit = (value: string) => {
    state.text = value
    context.onDirty(true)
  }
  return { tab, state, edit }
}

it('a slow copy is followed by a pause of three times its own time, at most 20 seconds', () =>
  onPageClock(async ({ step }) => {
    const { state, edit } = await slowCopyTab(4000)
    edit('v1')
    await step(6000)
    expect(state.began).toHaveLength(1)
    // while the copy is made
    edit('v2')
    await step(11_500)
    expect(state.began).toHaveLength(1)
    await step(17_000)
    expect(state.began).toHaveLength(2)
    expect(state.began[1]! - state.began[0]!).toBeGreaterThanOrEqual(16_000)
    // when the pause ends, not at the next 15 s round
    expect(state.began[1]! - state.began[0]!).toBeLessThanOrEqual(17_500)
    expect(text(await platform.autosave.get('report'))).toBe('v2')
  }))

it('a slow copy of a new document nobody edited is followed by no pause', () =>
  onPageClock(async ({ step }) => {
    const tab = workspace.createTab('audio')
    const state = { text: '', began: [] as number[] }
    const context = await mount(tab, async () => {
      state.began.push(performance.now())
      const held = state.text
      await new Promise((done) => setTimeout(done, 7000))
      return officeFile('sound', 'Untitled.wav', held)
    })
    const edit = (value: string) => {
      state.text = value
      context.onDirty(true)
    }
    await step(14_000)
    expect(state.began).toHaveLength(1)
    // the first edit waits only for input to rest; its copy holds something, so a pause follows
    edit('imported')
    await step(4000)
    expect(state.began).toHaveLength(2)
    await step(7000)
    expect(text(await platform.autosave.get('sound'))).toBe('imported')
    edit('more')
    await step(8000)
    expect(state.began).toHaveLength(2)
  }))

it('a hidden page waits for no pause, and copies once more what was edited during a copy', () =>
  onPageClock(async ({ step, hide }) => {
    const { state, edit } = await slowCopyTab(6000)
    edit('v1')
    await step(4000)
    expect(state.began).toHaveLength(1)
    // an edit while the copy is made, then the page is hidden
    edit('v2')
    hide()
    await step(12_500)
    expect(text(await platform.autosave.get('report'))).toBe('v2')
    expect(state.began).toHaveLength(2)
    // nothing new: no third
    await step(40_000)
    expect(state.began).toHaveLength(2)
    // an agent's edit on the hidden page: no pause after the slow copy either
    edit('v3')
    await step(10_000)
    expect(text(await platform.autosave.get('report'))).toBe('v3')
  }))

it('copies that do not fit in storage are followed by the same pause', () =>
  onPageClock(async ({ step }) => {
    vi.spyOn(storage, 'write').mockImplementation(async (mutations) => {
      if (mutations[0]?.store === 'autosaves') throw new DOMException('full', 'QuotaExceededError')
    })
    const asked: string[] = []
    const tab = workspace.createTab('image', officeFile('photo', 'photo.png', 'v0'))
    const context = await mount(tab, async (options) => {
      asked.push(options?.small ? 'flat' : 'layers')
      await new Promise((done) => setTimeout(done, 4000))
      return officeFile('photo', 'photo.png', 'x')
    })
    context.onDirty(true)
    await step(63_000)
    // one try: 8 s, then 20 s of rest and the 15 s capture's turn
    expect(asked).toEqual(['layers', 'flat', 'layers', 'flat'])
  }))

it.each(['image', 'audio'] as const)(
  "a layered picture's copy that storage has no room for is made again as a small one (%s)",
  async (kind) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      workspace.startWorkspace()
      const write = storage.write.bind(storage)
      vi.spyOn(storage, 'write').mockImplementation(async (mutations) => {
        const [first] = mutations
        if (
          first?.store === 'autosaves' &&
          !first.delete &&
          text(first.value as OfficeFile) === 'layers'
        )
          throw new DOMException('full', 'QuotaExceededError')
        return write(mutations)
      })
      const tab = workspace.createTab(kind, officeFile('photo', 'photo.png', 'v0'))
      const context = await mount(tab, (options) => ({
        ...officeFile('photo', 'photo.png', options?.small ? 'flat' : 'layers'),
        ...(kind === 'audio' && !options?.small ? { asNew: true as const } : {}),
      }))
      context.onDirty(true)
      await vi.advanceTimersByTimeAsync(3100)
      expect(text(await platform.autosave.get('photo'))).toBe('flat')
      expect(notified()).not.toContain('recoveryFailed')
    } finally {
      vi.useRealTimers()
    }
  },
)

it("a plain sound's copy that storage has no room for is not made twice", async () => {
  const asked: unknown[] = []
  const tab = workspace.createTab('audio', officeFile('talk', 'talk.wav', 'v0'))
  const context = await mount(tab, (options) => {
    asked.push(options?.small)
    return officeFile('talk', 'talk.wav', 'v1')
  })
  vi.spyOn(storage, 'write').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(asked).toEqual([undefined])
  expect(notified()).toContain('recoveryFailed')
})

it('a copy that is a document of its own never chooses the format of a plain Save', async () => {
  const asked: unknown[] = []
  const tab = workspace.createTab('audio', officeFile('take', 'take.wav', 'v0'))
  let context!: EditorContext
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container, given): Promise<EditorHandle> => {
      context = given
      return {
        save: async (options) => {
          if (options?.background)
            return { ...officeFile('take', 'take.gladaudio', 'copy'), asNew: true }
          asked.push([options?.format, options?.ownFormat])
          return officeFile('take', 'take.wav', 'v1')
        },
        // the file is a 24-bit WAV, which its name does not say
        saveFormats: () => [
          { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' },
          { id: 'wav24', extensions: ['wav'], mimeType: 'audio/wav' },
          { id: 'gladaudio', extensions: ['gladaudio'], mimeType: 'application/x-gladaudio' },
        ],
        dispose: vi.fn(),
      }
    },
  }))
  vi.spyOn(platform.files, 'save').mockImplementation(async (file) => file)
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(tab.copy?.file.name).toBe('take.gladaudio')
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(asked).toEqual([[undefined, undefined]])
})

it('a tab restored from its copy is not captured again until an edit', async () => {
  // the copy a crash left behind
  await platform.autosave.put(officeFile('report', 'Report.docx', 'stored'))
  await platform.settings.set('shell.session', {
    tabs: [{ id: 'report-tab', kind: 'docs', fileId: 'report', title: 'Report.docx', dirty: true }],
    active: 'report-tab',
  })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  try {
    workspace.startWorkspace()
    const restoring = workspace.restoreSession('report-tab')
    await vi.advanceTimersByTimeAsync(100)
    await restoring
    const tab = workspace.workspace.tabs[0]!
    expect(tab.dirty).toBe(true)
    let captures = 0
    // the editor serializes what it opened its own way (an artboard fills decoration kinds)
    const context = await mount(tab, () => {
      captures += 1
      return officeFile('report', 'Report.docx', 'normalized')
    })
    // a new document's first copy (1.8 s after it mounts) is not for a restored one
    await vi.advanceTimersByTimeAsync(5000)
    expect(captures).toBe(0)
    // its first report says the document it opened has no edit of its own
    context.onDirty(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(captures).toBe(0)
    expect(text(await platform.autosave.get('report'))).toBe('stored')
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(3100)
    expect(captures).toBe(1)
    expect(text(await platform.autosave.get('report'))).toBe('normalized')
  } finally {
    vi.useRealTimers()
  }
})

it('a hidden page copies an unchanged tab again only when it was touched since', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  const hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')
  try {
    workspace.startWorkspace()
    let captures = 0
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => {
      captures += 1
      return officeFile('report', 'Report.docx', 'edited')
    })
    context.onDirty(true)
    await vi.advanceTimersByTimeAsync(3100)
    expect(captures).toBe(1)
    const hide = async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    }
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    await hide()
    expect(captures).toBe(1)
    // a cell half typed is no edit yet, but the capture takes it
    window.dispatchEvent(new Event('input'))
    await hide()
    expect(captures).toBe(2)
    await hide()
    expect(captures).toBe(2)
  } finally {
    delete (document as { hidden?: boolean }).hidden
    if (hidden) Object.defineProperty(Document.prototype, 'hidden', hidden)
    vi.useRealTimers()
  }
})

it('a hidden page captures every unsaved tab at once, not only the active one', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  const hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden')
  try {
    workspace.startWorkspace()
    const contents: Record<string, string> = { report: 'v0', notes: 'n0' }
    const background = workspace.createTab('docs', (await platform.files.get('report'))!)
    const backgroundContext = await mount(background, () =>
      officeFile('report', 'Report.docx', contents.report!),
    )
    const active = workspace.createTab('docs', officeFile('notes', 'Notes.docx', 'n0'))
    const activeContext = await mount(active, () =>
      officeFile('notes', 'Notes.docx', contents.notes!),
    )
    workspace.activate(active.id)
    expect(workspace.workspace.active).toBe(active.id)
    contents.report = 'typed in the background tab'
    backgroundContext.onDirty(true)
    contents.notes = 'typed in the active tab'
    activeContext.onDirty(true)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(text(await platform.autosave.get('report'))).toBe('typed in the background tab')
    expect(text(await platform.autosave.get('notes'))).toBe('typed in the active tab')
  } finally {
    delete (document as { hidden?: boolean }).hidden
    if (hidden) Object.defineProperty(Document.prototype, 'hidden', hidden)
    vi.useRealTimers()
  }
})

it('an unsaved new document comes back after a crash', async () => {
  await workspace.restoreSession('home')
  let content = 'first line'
  const tab = workspace.createTab('code')
  const context = await mount(tab, () => officeFile('new-note', 'Untitled.md', content))
  content = 'first line\nsecond line'
  context.onDirty(true)
  await workspace.autosave(tab)
  // the tab list follows the copy shortly after
  await sessionSaved()
  // a crash: no unload handler, no last capture; the next start reads what is stored
  await loadShell()
  await workspace.restoreSession('home')
  const restored = workspace.workspace.tabs[0]!
  expect(restored.kind).toBe('code')
  expect(text(restored.opens)).toBe('first line\nsecond line')
  expect(restored.file).toBeUndefined()
  expect(restored.dirty).toBe(true)
})

it('Open with on a restored never-saved tab offers no Discard', async () => {
  await workspace.restoreSession('home')
  const tab = workspace.createTab('code')
  const context = await mount(tab, () => officeFile('new-note', 'Untitled.md', 'restored'))
  context.onDirty(true)
  await workspace.autosave(tab)
  await sessionSaved()
  await loadShell()
  await workspace.restoreSession('home')
  const dialogs = await import('../src/lib/dialogs.svelte')
  vi.mocked(dialogs.askClose).mockResolvedValueOnce('cancel')
  await workspace.reopenIn(workspace.workspace.tabs[0]!, 'docs')
  expect(dialogs.askClose).toHaveBeenCalledWith(expect.anything(), 'code', { discard: false })
  // closing it outright drops the work for good, so Discard means what it says there
  vi.mocked(dialogs.askClose).mockClear()
  await workspace.closeTab(workspace.workspace.tabs[0]!)
  expect(dialogs.askClose).toHaveBeenCalledWith(expect.anything(), 'code', { discard: true })
})

it.each([
  ['written', false],
  ['made (a sound project over 2 GiB)', true],
])(
  'a recovery copy that cannot be %s is reported once and the tab stays unsaved',
  async (_what, refused) => {
    let content = 'v0'
    const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
    const context = await mount(tab, () => {
      if (refused) throw new Error('larger than 2 GiB in all')
      return officeFile('report', 'Report.docx', content)
    })
    if (!refused)
      vi.spyOn(platform.autosave, 'put').mockRejectedValue(new Error('The disk is full'))
    content = 'v1'
    context.onDirty(true)
    await workspace.autosave(tab)
    content = 'v2'
    context.onDirty(true)
    await workspace.autosave(tab)
    expect(notified().filter((message) => message === 'recoveryFailed')).toHaveLength(1)
    expect(f.notify.mock.calls[0]![1]).toBe(true)
    expect(tab.dirty).toBe(true)
  },
)

it('in Safari the restore notices say copies last 7 days unless installed', async () => {
  await workspace.restoreSession('home')
  const tab = workspace.createTab('code')
  const context = await mount(tab, () => officeFile('new-note', 'Untitled.md', 'typed'))
  context.onDirty(true)
  await workspace.autosave(tab)
  await sessionSaved()
  for (const safari of [false, true]) {
    f.notify.mockClear()
    await loadShell()
    const { install } = await import('../src/lib/install.svelte')
    install.copiesExpire = safari
    await workspace.restoreSession('home')
    expect(notified()).toContain(safari ? 'restored safariKeepsCopies' : 'restored')
  }
})

it('a tab whose file is only on disk and may not be read is named, not dropped in silence', async () => {
  // a save with browser storage full keeps the handle and the record, not the copy
  const handle = { name: 'Report.docx', kind: 'file', queryPermission: async () => 'prompt' }
  await storage.write([
    { store: 'files', key: 'report', delete: true },
    { store: 'handles', key: 'report', value: { id: 'report', handle } },
  ])
  const saved = (id: string, title: string) =>
    ({ id: `${id}-tab`, kind: 'docs', fileId: id, title, dirty: false }) as const
  // the other one was removed from Recent files: nothing to say
  await reload([saved('report', 'Report.docx'), saved('gone', 'Gone.docx')])
  expect(workspace.workspace.tabs).toHaveLength(0)
  expect(notified()).toEqual(['tabsNotReopened Report.docx'])
  // it stays until it is dismissed
  expect(f.notify.mock.calls[0]!.at(-1)).toEqual({ stay: true })
})

/** Reload on the session the shell saved, edit its one restored tab and Save: where it goes. */
async function reloadAndSave(content: string) {
  await prepareReload()
  await loadShell()
  await workspace.restoreSession('home')
  const restored = workspace.workspace.tabs[0]!
  const context = await mount(restored, () => officeFile('report', 'Report.docx', content))
  context.onDirty(true)
  // the browser's download is not the question here, only whether the Save asks where
  const save = vi.spyOn(platform.files, 'save').mockImplementation(async (file) => file)
  expect(await workspace.saveTab(restored)).toBe(true)
  return save.mock.calls[0]![1]
}

it("a newer file's tab still asks where after a reload", async () => {
  await workspace.restoreSession('home')
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', 'v1'))
  context.onSaveAsFirst!()
  context.onDirty(true)
  await workspace.autosave(tab)
  expect(await reloadAndSave('v2')).toMatchObject({ saveAs: true })
  expect(disk).toBe('v0')
})

it('a failed Save As record never lets Save write the source', async () => {
  // the shell tells a failed record by its error class: the platform must come from the module
  // the shell imports, which a reset in an earlier test may have left apart from a fresh one
  const { createPlatform } = await import('@gladoffice/platform')
  platform = createPlatform({ storage, pickers: () => pickers })
  f.platform = platform
  await workspace.restoreSession('home')
  let elsewhere = ''
  pickers = {
    showSaveFilePicker: async () => ({
      name: 'Final.docx',
      kind: 'file',
      getFile: async () => new File([elsewhere], 'Final.docx'),
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => (elsewhere = new TextDecoder().decode(bytes)),
        close: async () => {},
      }),
    }),
  }
  const write = storage.write.bind(storage)
  vi.spyOn(storage, 'write').mockImplementation(async (mutations) => {
    if (mutations.some((m) => m.store === 'handles' && !m.delete)) throw new Error('quota')
    return write(mutations)
  })
  const tab = workspace.createTab('docs', (await platform.files.get('report'))!)
  const context = await mount(tab, () => officeFile('report', 'Report.docx', 'v1'))
  context.onDirty(true)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect([elsewhere, disk]).toEqual(['v1', 'v0'])
  expect(tab.asks?.saveAsFirst).toBe(true)
  pickers = {}
  // a reload forgets what only the window knew
  f.platform = platform = createPlatform({ storage, pickers: () => pickers })
  expect(await reloadAndSave('v2')).toMatchObject({ saveAs: true })
  expect(disk).toBe('v0')
})
