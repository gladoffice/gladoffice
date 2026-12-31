// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// One name per document (docs/spec/shell.md, Header › Tabs › Names and Tab menu): renaming
// a tab reaches the editor, the file on disk and the next save; Duplicate and the close
// commands of the tab menu.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'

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
    rename: vi.fn(async (): Promise<'renamed' | 'save-as' | 'none'> => 'none'),
  },
  askClose: vi.fn(async (): Promise<string> => 'discard'),
  app: undefined as 'desktop' | undefined,
  notify: vi.fn(),
  /** the interface language's strings; none: the key itself */
  strings: {} as Record<string, string>,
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
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: Record<string, string>) =>
    key === 'copyName' ? `${params!.name} (copy)` : (f.strings[key] ?? key),
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/docx',
  lastModified: 1,
}
let contexts: EditorContext[]
let renamed: string[]
async function mounted(file: OfficeFile | null = source) {
  const opened = file ?? undefined
  const tab = workspace.createTab('docs', opened)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      contexts.push(context)
      return {
        save: async () => ({ ...source, name: opened?.name ?? 'Untitled.docx' }),
        rename: (name) => renamed.push(name),
        dispose: vi.fn(),
      }
    },
  }))
  expect(tab.mounted).toBe(true)
  return tab
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  contexts = []
  renamed = []
  f.strings = {}
  f.app = undefined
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

it('renaming a tab updates its name, the editor and the next save', async () => {
  const tab = await mounted()
  await workspace.renameTab(tab, 'Q3 plan')
  expect(tab.title).toBe('Q3 plan.docx')
  expect(renamed).toEqual(['Q3 plan'])
  expect(f.files.rename).toHaveBeenCalledWith('report', 'Q3 plan.docx')
  expect(tab.file?.name).toBe('Q3 plan.docx')
  await workspace.saveTab(tab)
  expect(f.files.save.mock.calls[0]![0]).toMatchObject({ name: 'Q3 plan.docx' })
  // a blank name changes nothing
  await workspace.renameTab(tab, '  ')
  expect(tab.title).toBe('Q3 plan.docx')
})

it('a rename the browser cannot do on disk makes the next save ask where', async () => {
  const tab = await mounted()
  f.files.rename.mockResolvedValueOnce('save-as')
  await workspace.renameTab(tab, 'Q3 plan')
  expect(tab.asks?.saveAsFirst).toBe(true)
  expect(f.notify).toHaveBeenLastCalledWith(expect.any(Function))
})

it('a rename on disk holds over a save that was running', async () => {
  const tab = await mounted()
  f.files.rename.mockImplementationOnce(async () => {
    tab.title = 'Report.docx'
    tab.file = { ...tab.file!, name: 'Report.docx' }
    return 'renamed'
  })
  await workspace.renameTab(tab, 'Q3 plan')
  expect(tab).toMatchObject({ title: 'Q3 plan.docx', file: { name: 'Q3 plan.docx' } })
  expect(f.notify).not.toHaveBeenCalled()
})

it("the desktop app's notice for a rename it cannot do on disk names no browser", async () => {
  const tab = await mounted()
  f.files.rename.mockResolvedValueOnce('save-as')
  await workspace.renameTab(tab, 'Q3 plan')
  expect(f.notify.mock.lastCall![0]()).toBe('renameSavesAnew')
  f.app = 'desktop'
  f.files.rename.mockResolvedValueOnce('save-as')
  await workspace.renameTab(tab, 'Q4 plan')
  expect(tab.asks?.saveAsFirst).toBe(true)
  expect(f.notify.mock.lastCall![0]()).toBe('renameSavesAnewDesktop')
})

it('an unsaved document is named on its first save', async () => {
  const tab = await mounted(null)
  await workspace.renameTab(tab, 'Letter to Ana')
  expect(tab.title).toBe('Letter to Ana')
  await workspace.saveTab(tab)
  expect(f.files.save.mock.calls[0]![0]).toMatchObject({ name: 'Letter to Ana.docx' })
})

it("an editor's title report does not undo a rename", async () => {
  const tab = await mounted()
  contexts[0]!.onTitle('Editor name')
  expect(tab.title).toBe('Editor name')
  await workspace.renameTab(tab, 'Mine')
  contexts[0]!.onTitle('Editor name again')
  expect(tab.title).toBe('Mine')
})

it('an untitled tab takes a real name its editor reports and keeps its own otherwise', async () => {
  const tab = await mounted(null)
  const untitled = tab.title
  // a blank's own title report leaves the tab's "Untitled …" in the interface language
  contexts[0]!.onTitle('Untitled document')
  expect(tab.title).toBe(untitled)
  // the user named the document in the editor: the tab takes it, and later reports
  contexts[0]!.onTitle('Six Moments Sewn', true)
  expect(tab.title).toBe('Six Moments Sewn')
  expect(tab.named).toBe(true)
  contexts[0]!.onTitle('Six Moments Sewn again')
  expect(tab.title).toBe('Six Moments Sewn again')
  // never over a name the user gave
  await workspace.renameTab(tab, 'Mine')
  contexts[0]!.onTitle('Another template', true)
  expect(tab.title).toBe('Mine')
})

it('Duplicate opens an unsaved copy named as a copy beside the tab', async () => {
  const tab = await mounted()
  const other = workspace.createTab('code', undefined, undefined, false)
  const copy = await workspace.duplicateTab(tab)
  expect(copy!.title).toBe('Report (copy).docx')
  expect(copy!.dirty).toBe(true)
  // seeded: its first Save asks where (docs/spec/shell.md, Save state)
  expect(copy!.file).toBeUndefined()
  expect(copy!.seed!.id).not.toBe(source.id)
  expect(workspace.workspace.tabs).toEqual([tab, copy, other])
})

it('Close tabs to the right closes only those and stops at a Cancel', async () => {
  const [a, , c, d] = (['docs', 'sheets', 'code', 'pdf'] as const).map((kind) =>
    workspace.createTab(kind, undefined, undefined, false),
  )
  c!.dirty = true
  f.askClose.mockResolvedValueOnce('cancel')
  await workspace.closeTabsToTheRight(a!)
  expect(workspace.workspace.tabs).toEqual([a, c, d])
  await workspace.closeOtherTabs(c!)
  expect(workspace.workspace.tabs).toEqual([c])
})

it('Close all tabs closes every tab, stops at a Cancel and then shows Home', async () => {
  const [, b, c] = (['docs', 'sheets', 'code'] as const).map((kind) =>
    workspace.createTab(kind, undefined, undefined, false),
  )
  b!.dirty = true
  f.askClose.mockResolvedValueOnce('cancel')
  await workspace.closeAllTabs()
  expect(workspace.workspace.tabs).toEqual([b, c])
  b!.dirty = false
  await workspace.closeAllTabs()
  expect(workspace.workspace.tabs).toEqual([])
  expect(workspace.workspace.active).toBe('home')
})

it('Close other tabs keeps only the tab it was chosen on and stops at a Cancel', async () => {
  const [a, b, c, d] = (['docs', 'sheets', 'code', 'pdf'] as const).map((kind) =>
    workspace.createTab(kind, undefined, undefined, false),
  )
  c!.dirty = true
  f.askClose.mockResolvedValueOnce('cancel')
  await workspace.closeOtherTabs(b!)
  // a closed, c asked and was kept, so d was never reached
  expect(workspace.workspace.tabs).toEqual([b, c, d])
  expect(f.askClose).toHaveBeenCalledTimes(1)
  f.askClose.mockResolvedValueOnce('discard')
  await workspace.closeOtherTabs(b!)
  expect(workspace.workspace.tabs).toEqual([b])
  expect(a!.closed && c!.closed && d!.closed).toBe(true)
})

it('Save in the close question saves the document, then closes the tab', async () => {
  const tab = await mounted()
  tab.dirty = true
  f.askClose.mockResolvedValueOnce('save')
  await workspace.closeTab(tab)
  expect(f.askClose).toHaveBeenCalledWith('Report.docx', 'docs', { discard: true })
  expect(f.files.save).toHaveBeenCalledTimes(1)
  expect(f.files.save.mock.calls[0]![0]).toMatchObject({ name: 'Report.docx' })
  expect(workspace.workspace.tabs).not.toContain(tab)
  expect(tab.closed).toBe(true)
})

it('a save the close question started that fails keeps the tab open and unsaved', async () => {
  const tab = await mounted()
  tab.dirty = true
  f.askClose.mockResolvedValueOnce('save')
  f.files.save.mockRejectedValueOnce(new Error('disk full'))
  await workspace.closeTab(tab)
  expect(f.files.save).toHaveBeenCalledTimes(1)
  expect(workspace.workspace.tabs).toContain(tab)
  expect(tab.dirty).toBe(true)
})

// Files the system hands over (docs/spec/shell.md, Open with and the installed app's file
// handler): each opens in a tab like a picked file; a failure says why.
it('files the system hands over open in their editors', async () => {
  const opened = {
    'Notes.md': { ...source, id: 'notes', name: 'Notes.md', mimeType: 'text/markdown' },
    'Budget.xlsx': { ...source, id: 'sheet', name: 'Budget.xlsx', mimeType: 'application/xlsx' },
  }
  const openHandles = vi.fn(async ([handle]: { name: keyof typeof opened }[]) => [
    opened[handle!.name],
  ])
  Object.assign(f.files, { openHandles })
  const handles = [
    { kind: 'file', name: 'Notes.md' },
    { kind: 'file', name: 'Budget.xlsx' },
  ]
  await workspace.openFromSystem(handles as never)
  expect(openHandles.mock.calls).toEqual([[[handles[0]]], [[handles[1]]]])
  expect(workspace.workspace.tabs.map((tab) => [tab.title, tab.kind])).toEqual([
    ['Notes.md', 'code'],
    ['Budget.xlsx', 'sheets'],
  ])
  expect(workspace.workspace.active).toBe(workspace.workspace.tabs[1]!.id)

  openHandles.mockRejectedValueOnce(new Error('gone'))
  await workspace.openFromSystem(handles as never)
  expect(workspace.workspace.tabs).toHaveLength(2)
  // an error notice, given what was thrown (quality.md, Bug reports)
  expect(f.notify.mock.lastCall![1]).toEqual(new Error('gone'))
})

// one handle the platform refuses (a folder that is not a package) leaves the rest to open
it('a refused handle the system hands over does not stop the others', async () => {
  const openHandles = vi.fn(async ([handle]: { kind: string; name: string }[]) => {
    if (handle!.kind === 'directory') throw new Error('not a package folder')
    return [{ ...source, id: 'late', name: handle!.name, mimeType: 'text/markdown' }]
  })
  Object.assign(f.files, { openHandles })
  f.notify.mockClear()
  await workspace.openFromSystem([
    { kind: 'directory', name: 'photos' },
    { kind: 'file', name: 'Late.md' },
  ] as never)
  expect(openHandles).toHaveBeenCalledTimes(2)
  expect(workspace.workspace.tabs.map((tab) => tab.title)).toContain('Late.md')
  expect(f.notify).toHaveBeenCalledTimes(1)
  expect(f.notify.mock.lastCall![1]).toEqual(new Error('not a package folder'))
})

// Names never come from a template; the first save suggests the first page's title
// (docs/spec/shell.md, Names never come from a template; First save suggests the first page's title)

/** a design tab mounted with an editor whose captures bring `firstTitle` */
async function designTab(tab: ReturnType<typeof workspace.createTab>, firstTitle = '') {
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      contexts.push(context)
      return {
        save: async () => ({
          id: tab.file?.id ?? 'new-design',
          name: tab.file?.name ?? 'Untitled design.glad',
          bytes: new Uint8Array([80, 75]),
          mimeType: 'application/x-gladoffice',
          lastModified: 1,
          firstTitle,
        }),
        rename: (name) => renamed.push(name),
        dispose: vi.fn(),
      }
    },
  }))
  expect(tab.mounted).toBe(true)
  return tab
}
const savedName = (call = 0) => (f.files.save.mock.calls[call]![0] as OfficeFile).name
const meta = (id: string, category: string) => ({ id, category, width: 1920, height: 1080 })

it('a document made from a template keeps the untitled name', async () => {
  const tab = await designTab(workspace.createTemplateTab(meta('pitch', 'presentation')), 'Pitch')
  expect(tab.title).toBe('untitled_slides')
  expect(tab.named).toBe(false)
  // the editor makes the document with that name, not the template's
  expect(tab.blank).toMatchObject({ name: 'untitled_slides' })
  // its own report of the template's name is no real name
  contexts[0]!.onTitle('Pitch template')
  expect(tab.title).toBe('untitled_slides')
})

it('a template from Home is named as a blank of its kind in the interface language', async () => {
  f.strings = (await import('../src/i18n/de')).default
  const names = (['presentation', 'poster', 'website', 'mobile-app', 'video'] as const).map(
    (category) => workspace.createTemplateTab(meta(category, category), false).title,
  )
  expect(names).toEqual([
    'Unbenannte Präsentation',
    'Unbenanntes Design',
    'Unbenannte Website',
    'Unbenannte Website',
    'Unbenanntes Video',
  ])
  f.strings = (await import('../src/i18n/zh')).default
  expect(workspace.createTemplateTab(meta('deck', 'presentation'), false).title).toBe(
    '未命名演示文稿',
  )
})

it("the first save suggests the first page's title", async () => {
  const tab = await designTab(
    workspace.createTemplateTab(meta('poster', 'poster')),
    '  Spring: launch /\n plan  ',
  )
  await workspace.saveTab(tab)
  expect(savedName()).toBe('Spring launch plan.glad')
  expect(f.files.save.mock.calls[0]![0]).not.toHaveProperty('firstTitle')
  // the document is named by the file the user chose; the next save keeps it
  expect(tab.named).toBe(true)
  await workspace.saveTab(tab)
  expect(savedName(1)).toBe('Spring launch plan.glad')
})

it('a page without text suggests the untitled name', async () => {
  const tab = await designTab(workspace.createTemplateTab(meta('site', 'website')), '')
  await workspace.saveTab(tab)
  expect(savedName()).toBe('untitled_web.glad')
})

it("a renamed document's first save suggests its own name", async () => {
  const tab = await designTab(workspace.createTemplateTab(meta('pitch', 'presentation')), 'Pitch')
  await workspace.renameTab(tab, 'Board deck')
  await workspace.saveTab(tab)
  expect(savedName()).toBe('Board deck.glad')
})

it('an opened file is saved under its own name', async () => {
  const file: OfficeFile = { ...source, id: 'poster', name: 'Poster.glad' }
  const tab = await designTab(workspace.createTab('design', file), 'A big headline')
  await workspace.saveTab(tab)
  expect(savedName()).toBe('Poster.glad')
})

it('the first save suggests the title in German and Chinese and a renamed document keeps its name', async () => {
  f.strings = (await import('../src/i18n/de')).default
  const deck = await designTab(
    workspace.createTemplateTab(meta('pitch', 'presentation')),
    'Frühjahrsplan',
  )
  const blank = await designTab(workspace.createTemplateTab(meta('poster', 'poster')), '')
  const named = await designTab(workspace.createTemplateTab(meta('site', 'website')), 'Startseite')
  await workspace.renameTab(named, 'Mein Laden')
  // the interface changes language meanwhile: the default name is a flag, not a text
  f.strings = (await import('../src/i18n/zh')).default
  await workspace.saveTab(deck)
  await workspace.saveTab(blank)
  await workspace.saveTab(named)
  expect([savedName(0), savedName(1), savedName(2)]).toEqual([
    'Frühjahrsplan.glad',
    'Unbenanntes Design.glad',
    'Mein Laden.glad',
  ])
  const video = await designTab(workspace.createTemplateTab(meta('clip', 'video')), '')
  const site = await designTab(workspace.createTemplateTab(meta('shop', 'website')), '春季新品')
  await workspace.saveTab(video)
  await workspace.saveTab(site)
  expect([savedName(3), savedName(4)]).toEqual(['未命名视频.glad', '春季新品.glad'])
})

it("the Templates panel's New file opens an untitled document", async () => {
  const tab = await designTab(workspace.createTemplateTab(meta('poster', 'poster')))
  contexts[0]!.openNew!(
    { ...source, id: 'from-template', name: 'Garden Party Poster.glad' },
    { untitled: true },
  )
  const created = workspace.workspace.tabs.find((other) => other.seed?.id === 'from-template')!
  expect(created).not.toBe(tab)
  expect(created).toMatchObject({ title: 'untitled_design', named: false, fromFile: false })
  expect(created.file).toBeUndefined()
})
