// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// File › New, New from template and Open with (docs/spec/shell.md, Shared editor File menu ›
// New and Open with): what the shell makes of them, and what it tells the File menu.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile, SaveFormat } from '@gladoffice/platform'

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
    rename: vi.fn(async (): Promise<'moved' | 'save-as' | 'none'> => 'none'),
    openFolder: vi.fn(async (): Promise<unknown[]> => []),
    open: vi.fn(async (): Promise<unknown[]> => []),
  },
  app: undefined as 'desktop' | 'mobile' | undefined,
  askClose: vi.fn(async (): Promise<string> => 'discard'),
  notify: vi.fn(),
}))
// with 3D on, as the 3D tab's File menu needs it (scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: f.settings,
    autosave: f.autosave,
    files: f.files,
    get app() {
      return f.app
    },
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: f.askClose,
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: vi.fn(),
}))
const ui = vi.hoisted(() => ({ templateLink: undefined as unknown, settingsOpen: false }))
vi.mock('../src/lib/ui.svelte', () => ({
  ui,
  // Settings closes back to the address it was opened over, resolved once Back landed
  settingsClosed: () => {
    ui.settingsOpen = false
    return new Promise<void>((landed) => {
      addEventListener('popstate', () => landed(), { once: true })
      history.back()
    })
  },
}))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
let contexts: EditorContext[]
const csv: OfficeFile = {
  id: 'sales',
  name: 'sales.csv',
  bytes: new Uint8Array([97, 44, 98, 10]),
  mimeType: 'text/csv',
  lastModified: 1,
}

async function mount(tab: Tab) {
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      contexts.push(context)
      return { save: async () => tab.file ?? csv, dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return contexts.at(-1)!
}
type Tab = ReturnType<typeof workspace.createTab>

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  contexts = []
  ui.templateLink = undefined
  f.app = undefined
  localStorage.clear()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it("File New opens a blank document of the tab's kind; Open with reopens and remembers", async () => {
  // a website: New makes another website canvas, as Home's Website & App card does
  const site = workspace.createTab('design', undefined, undefined, true, undefined, {
    kind: 'site',
    width: 1440,
    height: 1024,
  })
  const context = await mount(site)
  expect(workspace.fileMenuState(site)).toEqual({
    fromTemplate: true,
    openWith: [],
    versionHistory: 'versionHistoryMenu',
  })
  context.request!('new')
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  const created = workspace.workspace.tabs[1]!
  expect(created).toMatchObject({ kind: 'design', docKind: 'site', file: undefined })
  expect(created.title).toBe('untitled_web')
  expect(workspace.workspace.active).toBe(created.id)
  // New from template: the gallery on its category, over Home, from this tab (libraries.md, 2)
  context.request!('new-from-template')
  await vi.waitFor(() =>
    expect(ui.templateLink).toEqual({ params: `category=website-app&new=${site.id}` }),
  )
  expect(workspace.workspace.active).toBe('home')
  // the Templates panel's Open template library: the same gallery, to use a template here (5)
  context.openLibrary!('templates', { insert: true })
  await vi.waitFor(() =>
    expect(ui.templateLink).toEqual({ params: `category=website-app&insert=${site.id}` }),
  )

  // a CSV in Code & Text: Open with lists both editors and reopens it in Sheets
  const text = workspace.createTab('code', csv)
  await mount(text)
  expect(workspace.fileMenuState(text)).toEqual({
    fromTemplate: false,
    openWith: [
      { kind: 'sheets', label: 'label_sheets', current: false },
      { kind: 'code', label: 'label_code', current: true },
    ],
    // the shell names File › Version history… (docs/spec/version-history.md)
    versionHistory: 'versionHistoryMenu',
  })
  const at = workspace.workspace.tabs.indexOf(text)
  workspace.startWorkspace()
  window.dispatchEvent(
    new CustomEvent('gladoffice-open-with-request', { detail: { kind: 'sheets' } }),
  )
  await vi.waitFor(() => expect(workspace.workspace.tabs[at]?.kind).toBe('sheets'))
  expect(workspace.workspace.tabs[at]!.file?.id).toBe('sales')
  expect(localStorage.getItem('gladoffice.shell.openWith:delimited')).toBe('sheets')
  // New in a page editor: the window event reaches the shell for the active tab
  const count = workspace.workspace.tabs.length
  workspace.activate(text.id)
  workspace.activate(workspace.workspace.tabs[at]!.id)
  window.dispatchEvent(new CustomEvent('gladoffice-new-request'))
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(count + 1))
  expect(workspace.workspace.tabs.at(-1)).toMatchObject({ kind: 'sheets', file: undefined })
})

it('File New in a video tab makes a new blank video, and New from template opens video templates', async () => {
  // a video is a design document; New makes another 16:9 video (video.md, 2)
  const video = workspace.createTab('design', undefined, undefined, true, undefined, {
    kind: 'video',
    width: 1920,
    height: 1080,
  })
  const context = await mount(video)
  expect(workspace.fileMenuState(video)).toEqual({
    fromTemplate: true,
    openWith: [],
    versionHistory: 'versionHistoryMenu',
  })
  context.request!('new')
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  expect(workspace.workspace.tabs[1]).toMatchObject({
    kind: 'design',
    docKind: 'video',
    file: undefined,
    title: 'untitled_movie',
    blank: { kind: 'video', width: 1920, height: 1080 },
  })
  // New from template: the gallery on the Video entry, over Home
  context.request!('new-from-template')
  await vi.waitFor(() =>
    expect(ui.templateLink).toEqual({ params: `category=videos&new=${video.id}` }),
  )
})

it("Home's Open with opens a recent file in the chosen editor and remembers it", async () => {
  const { openFileWith } = await import('../src/lib/workspace/tabs')
  await openFileWith(csv, 'code')
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(1))
  expect(workspace.workspace.tabs[0]).toMatchObject({ kind: 'code' })
  expect(localStorage.getItem('gladoffice.shell.openWith:delimited')).toBe('code')
  // already open: it reopens in that tab's place
  await openFileWith(csv, 'sheets')
  await vi.waitFor(() => expect(workspace.workspace.tabs[0]?.kind).toBe('sheets'))
  expect(workspace.workspace.tabs).toHaveLength(1)
  // an editor the format has no place for is never used
  await openFileWith(csv, 'docs')
  expect(workspace.workspace.tabs).toHaveLength(1)
  expect(localStorage.getItem('gladoffice.shell.openWith:delimited')).toBe('sheets')
})

it("Home's Open with on a file open in a tab brings the reopened tab to the front in one step", async () => {
  const { openFileWith } = await import('../src/lib/workspace/tabs')
  const open = workspace.createTab('code', csv)
  const notes = workspace.createTab('code', { ...csv, id: 'notes', name: 'notes.txt' })
  await mount(open)
  open.dirty = true
  workspace.activate('home')
  await vi.waitFor(() => expect(location.hash).toBe('#/home'))
  // a cancelled close leaves Home in front and the tab as it was
  f.askClose.mockResolvedValueOnce('cancel')
  await openFileWith(csv, 'sheets')
  expect(open.closed).toBeFalsy()
  expect(workspace.workspace.active).toBe('home')
  const push = vi.spyOn(history, 'pushState')
  await openFileWith(csv, 'sheets')
  const sheets = workspace.workspace.tabs.find((tab) => tab.kind === 'sheets')!
  expect(workspace.workspace.tabs.map((tab) => tab.kind)).toEqual(['sheets', 'code'])
  expect(workspace.workspace.active).toBe(sheets.id)
  // one history entry over Home: Back goes Home, never to the other tab
  await vi.waitFor(() => expect(location.hash).toBe(`#/${sheets.id}`))
  expect(push).toHaveBeenCalledOnce()
  expect(notes.closed).toBeFalsy()
  push.mockRestore()
})

it('File New from template opens the scene list in a new 3D tab', async () => {
  // a 3D tab's File menu offers New from template… (docs/spec/scene3d.md, New from template)
  const scene = workspace.createTab('scene3d')
  const context = await mount(scene)
  expect(context.template).toBeUndefined()
  expect(workspace.fileMenuState(scene)).toEqual({
    fromTemplate: true,
    openWith: [],
    versionHistory: 'versionHistoryMenu',
  })
  context.request!('new-from-template')
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(2))
  const list = workspace.workspace.tabs[1]!
  expect(list).toMatchObject({ kind: 'scene3d', file: undefined, template: 'scenes' })
  expect(workspace.workspace.active).toBe(list.id)
  // still untitled until a scene is chosen; never the gallery over Home
  expect(list.named).toBe(false)
  expect(list.title).toBe('untitled_scene3d')
  expect(ui.templateLink).toBeUndefined()
  // the editor mounted in the page is told to show the list
  expect((await mount(list)).template).toBe('scenes')
})

it('File New from asset and New from image library open their libraries from the tab (libraries.md, 2)', async () => {
  // the SVG Vector editor offers New from asset… in place of New from template…
  const drawing = workspace.createTab('svg')
  const context = await mount(drawing)
  expect(workspace.fileMenuState(drawing)).toEqual({
    fromTemplate: false,
    newFrom: 'asset',
    openWith: [],
    versionHistory: 'versionHistoryMenu',
  })
  const { libraries } = await import('../src/lib/libraries.svelte')
  context.request!('new-from-template')
  await vi.waitFor(() => expect(libraries.view).toEqual({ library: 'svg-assets', new: drawing.id }))
  expect(location.hash).toBe(`#/svg-lib?new=${drawing.id}`)
  // no new tab and never the gallery over Home
  expect(workspace.workspace.tabs).toHaveLength(1)
  expect(ui.templateLink).toBeUndefined()
  // the Image editor's New from image library… opens the image library from its tab
  libraries.view = undefined
  history.replaceState(null, '', `#/${drawing.id}`)
  const image = workspace.createTab('image')
  const imageContext = await mount(image)
  expect(workspace.fileMenuState(image)).toMatchObject({ newFrom: 'imageLibrary' })
  imageContext.request!('new-from-template')
  await vi.waitFor(() => expect(libraries.view).toEqual({ library: 'pictures', new: image.id }))
  expect(workspace.workspace.tabs).toHaveLength(2)
})

it('an editor opens a library to insert, and the chosen item reaches its handle (libraries.md, 5)', async () => {
  const poster = workspace.createTab('image')
  const inserted: unknown[] = []
  await workspace.mountInPage(poster, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      contexts.push(context)
      return {
        save: async () => csv,
        dispose: vi.fn(),
        insertLibraryItem: (item) => () => inserted.push(item) > 0,
      }
    },
  }))
  const { libraries } = await import('../src/lib/libraries.svelte')
  contexts.at(-1)!.openLibrary!('pictures', { insert: true, into: 'background' })
  expect(libraries.view).toEqual({ library: 'pictures', insert: poster.id, into: 'background' })
  expect(location.hash).toBe(`#/image-lib?insert=${poster.id}&into=background`)
  const pop = { library: 'sounds', sound: 'pop', name: 'Pop' } as const
  poster.libraryPending.set('p1', pop)
  poster.send({ type: 'library-insert', item: pop, id: 'p1' })
  await vi.waitFor(() => expect(inserted).toEqual([pop]))
  // answered: the shell no longer keeps it
  await vi.waitFor(() => expect(poster.libraryPending.size).toBe(0))
})

it('a read-only tab refuses library items (libraries.md, 3)', async () => {
  // its file is edited in another window (shell.md, Same file in several windows)
  const photo = workspace.createTab('image')
  const inserted: unknown[] = []
  let release: (() => void) | undefined
  await workspace.mountInPage(photo, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: async () => csv,
      dispose: vi.fn(),
      // the preparation waits for the test
      insertLibraryItem: (item) =>
        new Promise((ready) => (release = () => ready(() => inserted.push(item) > 0))),
    }),
  }))
  const { receives } = await import('../src/lib/libraries.svelte')
  expect(receives('pictures', photo)).toBe(true)
  // a read-only message during the preparation refuses the item: the step never runs
  const pop = { library: 'sounds', sound: 'pop', name: 'Pop' } as const
  photo.send({ type: 'library-insert', item: pop, id: 'r1' })
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  photo.openElsewhere = true
  release!()
  await new Promise((settle) => setTimeout(settle, 10))
  expect(inserted).toEqual([])
  expect(receives('pictures', photo)).toBe(false)
  release = undefined
  photo.send({ type: 'library-insert', item: pop, id: 'r2' })
  await new Promise((settle) => setTimeout(settle, 10))
  expect(release).toBeUndefined()
  expect(inserted).toEqual([])
})

it('a tab whose close was decided while the item was prepared refuses it, and it opens apart', async () => {
  // review r5 P2: the close already passed its unsaved-changes question; no edit may land
  const image = workspace.createTab('image')
  const inserted: unknown[] = []
  let release: (() => void) | undefined
  await workspace.mountInPage(image, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: async () => csv,
      dispose: vi.fn(),
      insertLibraryItem: (item) =>
        new Promise((ready) => (release = () => ready(() => inserted.push(item) > 0))),
    }),
  }))
  const refused = vi.fn()
  vi.doMock('../src/lib/library-fallback', () => ({ libraryItemRefused: refused }))
  const pop = { library: 'sounds', sound: 'pop', name: 'Pop' } as const
  image.libraryPending.set('c1', pop)
  image.send({ type: 'library-insert', item: pop, id: 'c1' })
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  image.closing = true
  release!()
  await vi.waitFor(() => expect(refused).toHaveBeenCalledWith(pop))
  expect(inserted).toEqual([])
  image.closing = false
  vi.doUnmock('../src/lib/library-fallback')
})

it("an editor's late new document follows the refused items' rule: behind Settings, shown over a tab", async () => {
  // review r6 P2: a Design template refused once the file was taken, Settings open meanwhile
  const design = workspace.createTab('design')
  const context = await mount(design)
  const file: OfficeFile = {
    id: 'late',
    name: 'Late.glad',
    bytes: new Uint8Array([80, 75, 3, 4]),
    mimeType: 'application/vnd.gladoffice.design+zip',
    lastModified: 1,
  }
  history.pushState(null, '', '#/settings')
  context.openNew!(file, { untitled: true, late: true })
  const late = await vi.waitFor(
    () => {
      const tab = workspace.workspace.tabs.find((open) => open.docId === 'late')
      expect(tab).toBeDefined()
      return tab!
      // its first use loads the library's fallback
    },
    { timeout: 10_000 },
  )
  expect(workspace.workspace.active).not.toBe(late.id)
  expect(location.hash).toBe('#/settings')
  // over a tab it is shown
  history.replaceState(null, '', `#/${design.id}`)
  context.openNew!({ ...file, id: 'late-2' }, { untitled: true, late: true })
  await vi.waitFor(() =>
    expect(workspace.workspace.tabs.find((open) => open.docId === 'late-2')?.id).toBe(
      workspace.workspace.active,
    ),
  )
})

it('an item taken just as the tab’s close was decided still opens apart', async () => {
  // review r6 P1: library-taken arrives while the close runs (its unsaved question asked)
  const image = workspace.createTab('image')
  await workspace.mountInPage(image, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: async () => csv,
      dispose: vi.fn(),
      // the close is decided between the shell's gate and the editor's answer
      insertLibraryItem: () => () => {
        image.closing = true
        return true
      },
    }),
  }))
  const refused = vi.fn()
  vi.doMock('../src/lib/library-fallback', () => ({ libraryItemRefused: refused }))
  const pop = { library: 'sounds', sound: 'pop', name: 'Pop' } as const
  image.libraryPending.set('t1', pop)
  image.send({ type: 'library-insert', item: pop, id: 't1' })
  // kept until the close's outcome is known (review r7): it opens apart once the tab goes
  // (workspace-tabs.test.ts), and is dropped if the close fails, the tab keeping the edit
  await vi.waitFor(() => expect(image.libraryTakenWhileClosing).toEqual([pop]))
  expect(image.libraryPending.size).toBe(0)
  expect(refused).not.toHaveBeenCalled()
  // the tab goes while the mock is in place: left to afterEach, the real fallback would open
  // the sound after the next test's module reset and race its import of the workspace (TDZ)
  image.closing = false
  image.dirty = false
  await workspace.closeTab(image)
  await vi.waitFor(() => expect(refused).toHaveBeenCalledWith(pop, false))
  vi.doUnmock('../src/lib/library-fallback')
})

it('without a client id the File menu offers no cloud storage', () => {
  // docs/spec/cloud-storage.md, 1
  expect(workspace.fileMenuState(workspace.createTab('code', csv))).not.toHaveProperty('cloud')
})

it('the File menu offers Open folder… only in the desktop app', async () => {
  // docs/spec/shell.md, New and Open with › Open folder…; gladdoc.md, Folder form
  const tab = workspace.createTab('code', csv)
  const context = await mount(tab)
  expect(workspace.fileMenuState(tab)).not.toHaveProperty('openFolder')
  f.app = 'mobile'
  expect(workspace.fileMenuState(tab)).not.toHaveProperty('openFolder')
  f.app = 'desktop'
  expect(workspace.fileMenuState(tab)).toMatchObject({ openFolder: 'openFolderMenu' })
  // the row (an in-page editor's File menu) asks the shell, which opens the picked folder
  const folder: OfficeFile = {
    id: 'report',
    name: 'Report.gladdoc',
    bytes: new Uint8Array([80, 75, 3, 4]),
    mimeType: 'application/vnd.gladoffice.document+zip',
    lastModified: 1,
  }
  f.files.openFolder.mockResolvedValueOnce([folder])
  context.request!('open-folder')
  await vi.waitFor(() =>
    expect(workspace.workspace.tabs.map((open) => open.file?.name)).toContain('Report.gladdoc'),
  )
  // a folder that is not a package: the platform's error, worded as a notice
  f.files.openFolder.mockRejectedValueOnce(
    new Error('Holiday is not a GladOffice document folder.'),
  )
  context.request!('open-folder')
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalled())
})

it("a blank tab's own Open puts the file in its place, no extra tab left behind", async () => {
  // the Image start card's Open image… (docs/spec/image-editor.md, Start card)
  const photo: OfficeFile = {
    id: 'photo',
    name: 'Photo.png',
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    mimeType: 'image/png',
    lastModified: 1,
  }
  const other = workspace.createTab('docs', csv)
  const blank = workspace.createTab('image')
  expect(blank.untouched).toBe(true)
  const context = await mount(blank)
  workspace.activate(blank.id)
  f.files.open.mockResolvedValueOnce([photo])
  const push = vi.spyOn(history, 'pushState')
  context.request!('open-here')
  await vi.waitFor(() =>
    expect(workspace.workspace.tabs.map((tab) => tab.file?.name)).toEqual([
      'sales.csv',
      'Photo.png',
    ]),
  )
  expect(blank.closed).toBe(true)
  expect(workspace.workspace.tabs[0]).toBe(other)
  // the picture's address takes the blank tab's history entry: Back never shows a closed tab
  const opened = workspace.workspace.tabs[1]!
  expect(workspace.workspace.active).toBe(opened.id)
  expect(location.hash).toBe(`#/${opened.id}`)
  expect(push).not.toHaveBeenCalled()
  push.mockRestore()
  // a tab that was edited meanwhile is kept: the file opens beside it
  const used = workspace.createTab('image')
  used.untouched = false
  const usedContext = await mount(used)
  f.files.open.mockResolvedValueOnce([{ ...photo, id: 'photo-2', name: 'Other.png' }])
  usedContext.request!('open-here')
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(4))
  expect(used.closed).toBeFalsy()
  // a blank tab that refuses to close (review r2 P2-13) is no replacement: both stay
  const busy = workspace.createTab('image')
  const busyContext = await mount(busy)
  workspace.activate(busy.id)
  busy.closing = true
  f.files.open.mockResolvedValueOnce([{ ...photo, id: 'photo-3', name: 'Third.png' }])
  busyContext.request!('open-here')
  await vi.waitFor(() =>
    expect(workspace.workspace.tabs.some((tab) => tab.file?.name === 'Third.png')).toBe(true),
  )
  expect(busy.closed).toBeFalsy()
  const third = workspace.workspace.tabs.find((tab) => tab.file?.name === 'Third.png')!
  expect(workspace.workspace.active).toBe(third.id)
  busy.closing = false
})

it("Open image never rewrites an overlay's entry, Settings on top of the blank tab (review r3)", async () => {
  const photo: OfficeFile = {
    id: 'photo',
    name: 'Photo.png',
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    mimeType: 'image/png',
    lastModified: 1,
  }
  const blank = workspace.createTab('image')
  const context = await mount(blank)
  workspace.activate(blank.id)
  let pick!: (files: OfficeFile[]) => void
  f.files.open.mockReturnValueOnce(new Promise((done) => (pick = done)))
  context.request!('open-here')
  // Settings opens over the blank tab while the file is read
  history.pushState(null, '', '#/settings')
  pick([photo])
  await vi.waitFor(() => expect(blank.closed).toBe(true))
  const opened = workspace.workspace.tabs.find((tab) => tab.file?.name === 'Photo.png')!
  await vi.waitFor(() => expect(location.hash).toBe(`#/${opened.id}`))
  // the Settings entry is left as it was, under the picture's own
  history.back()
  await vi.waitFor(() => expect(location.hash).toBe('#/settings'))
})

it("Settings opened while Open image reads the file closes, and the picture takes the blank tab's entry (review r4)", async () => {
  const photo: OfficeFile = {
    id: 'photo-s',
    name: 'Settled.png',
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    mimeType: 'image/png',
    lastModified: 1,
  }
  const blank = workspace.createTab('image')
  const context = await mount(blank)
  workspace.activate(blank.id)
  await vi.waitFor(() => expect(location.hash).toBe(`#/${blank.id}`))
  let pick!: (files: OfficeFile[]) => void
  f.files.open.mockReturnValueOnce(new Promise((done) => (pick = done)))
  context.request!('open-here')
  // the gear: the Settings dialog over the blank tab, in an entry of its own
  ui.settingsOpen = true
  history.pushState(null, '', '#/settings')
  pick([photo])
  const opened = await vi.waitFor(() => {
    const tab = workspace.workspace.tabs.find((open) => open.file?.name === 'Settled.png')
    expect(tab).toBeDefined()
    return tab!
  })
  await vi.waitFor(() => expect(location.hash).toBe(`#/${opened.id}`))
  expect(ui.settingsOpen).toBe(false)
  expect(workspace.workspace.active).toBe(opened.id)
  // the blank tab's entry became the picture's: Back shows neither Settings nor the blank tab
  history.back()
  await vi.waitFor(() => expect(location.hash).not.toBe(`#/${opened.id}`))
  expect([`#/settings`, `#/${blank.id}`]).not.toContain(location.hash)
})

it("Open image never rewrites another tab's history entry (review r2 P2-4)", async () => {
  const photo: OfficeFile = {
    id: 'photo',
    name: 'Photo.png',
    bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    mimeType: 'image/png',
    lastModified: 1,
  }
  const other = workspace.createTab('docs', csv)
  const blank = workspace.createTab('image')
  const context = await mount(blank)
  workspace.activate(blank.id)
  let pick!: (files: OfficeFile[]) => void
  f.files.open.mockReturnValueOnce(new Promise((done) => (pick = done)))
  context.request!('open-here')
  // the user moves to the other tab while the file is read
  workspace.activate(other.id)
  pick([photo])
  await vi.waitFor(() => expect(blank.closed).toBe(true))
  const opened = workspace.workspace.tabs.find((tab) => tab.file?.name === 'Photo.png')!
  // the file is shown in an entry of its own; the other tab's entry is left alone
  await vi.waitFor(() => expect(workspace.workspace.active).toBe(opened.id))
  expect(location.hash).toBe(`#/${opened.id}`)
  history.back()
  await vi.waitFor(() => expect(location.hash).toBe(`#/${other.id}`))
})

it('the shell offers the Save As types of an editor that writes more than one', async () => {
  // docs/spec/command-search.md, Save as and export types: the File menu hands the search the
  // names the Save As dialog shows, in the interface language and in English
  const formats: SaveFormat[] = [
    { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
    { id: 'gladdoc_folder', extensions: ['gladdoc'], mimeType: 'application/zip', folder: true },
    { id: 'unknowable', extensions: ['xyz'], mimeType: 'application/x-xyz' },
  ]
  const many = workspace.createTab('docs', csv)
  await workspace.mountInPage(many, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: async () => csv,
      saveFormats: () => formats,
      dispose: vi.fn(),
    }),
  }))
  // `t` is the key here: the label is the key's string in the interface language
  expect(workspace.fileMenuState(many).saveTypes).toEqual([
    { id: 'docx', label: 'saveFormat_docx', labelEn: 'Word Document (.docx)' },
    // a folder type stays only where the platform writes folders (not in this test's platform)
    { id: 'unknowable', label: '.xyz' },
  ])
  // one type, or none: Save As asks nothing, so there is nothing to list
  const one = workspace.createTab('docs', csv)
  await workspace.mountInPage(one, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: async () => csv,
      saveFormats: () => [formats[0]!],
      dispose: vi.fn(),
    }),
  }))
  expect(workspace.fileMenuState(one)).not.toHaveProperty('saveTypes')
  const none = workspace.createTab('code', csv)
  await mount(none)
  expect(workspace.fileMenuState(none)).not.toHaveProperty('saveTypes')
})
