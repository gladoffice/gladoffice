// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Version history in the shell (docs/spec/version-history.md): what a save keeps, the File
// menu row, Preview, Restore and Compare with current.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  EditorKind,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'
import type { VersionEntry } from '../src/versions/store'

const f = vi.hoisted(() => ({
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async (): Promise<unknown> => undefined),
    forget: vi.fn(async () => {}),
    rename: vi.fn(async (): Promise<string> => 'none'),
  },
  store: {
    record: vi.fn(async (_saved: unknown, _replaced?: Promise<unknown>) => {}),
    forget: vi.fn(async () => {}),
    read: vi.fn(),
    list: vi.fn(async (_fileId: string): Promise<VersionEntry[]> => []),
  },
  askClose: vi.fn(async () => 'discard'),
  askSaveFormat: vi.fn(),
  notify: vi.fn(),
  ui: {} as { versionHistory?: string; inspectDocument?: string },
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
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
  },
}))
vi.mock('../src/versions/store', () => ({ versionStore: () => f.store }))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: f.askClose,
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: f.ui }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
let versions: typeof import('../src/versions/actions')
const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([1]),
  mimeType: 'application/docx',
  lastModified: 1,
}
const saved = { ...source, bytes: new Uint8Array([2]) }
let handle: Partial<EditorHandle>
let contexts: EditorContext[]
async function mounted(kind: EditorKind = 'docs', file: OfficeFile = source) {
  const tab = workspace.createTab(kind, file)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext) => {
      contexts.push(context)
      return {
        save: vi.fn(async (): Promise<EditorCapture> => saved),
        dispose: vi.fn(),
        ...handle,
      } as EditorHandle
    },
  }))
  expect(tab.mounted).toBe(true)
  return tab
}
const entry = (name = 'Report.docx'): VersionEntry => ({
  id: 'v1',
  fileId: 'report',
  name,
  mimeType: 'application/docx',
  size: 1,
  savedAt: 5,
  digest: 'd',
})
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  handle = {}
  contexts = []
  delete f.ui.versionHistory
  delete f.ui.inspectDocument
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
  versions = await import('../src/versions/actions')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it("a save keeps a version of the tab's file; a copy, a viewer's conversion and a failed save keep none", async () => {
  f.files.get.mockResolvedValue(source)
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  expect(f.store.record).toHaveBeenCalledOnce()
  const [kept, replaced] = f.store.record.mock.calls[0]!
  expect(kept).toMatchObject({ id: 'report', name: 'Report.docx' })
  // the copy the save replaced, read before it was written: the file's first version keeps it
  await expect(replaced).resolves.toBe(source)
  expect(f.files.get).toHaveBeenCalledWith('report')
  // a later save of the tab reads no replaced copy again
  await workspace.saveTab(tab)
  await settle()
  expect(f.store.record.mock.calls[1]![1]).toBeUndefined()

  // a copy (an export format) keeps none: the tab's own file did not change
  f.store.record.mockClear()
  const icon: SaveFormat = {
    id: 'ico',
    extensions: ['ico'],
    mimeType: 'image/x-icon',
    export: true,
  }
  tab.saveFormats = [{ id: 'docx', extensions: ['docx'], mimeType: 'application/docx' }, icon]
  f.askSaveFormat.mockResolvedValueOnce(icon)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  // a failed save keeps none
  f.files.save.mockRejectedValueOnce(new Error('disk full'))
  expect(await workspace.saveTab(tab)).toBe(false)
  // a viewer's Save converts: a copy
  const viewer = await mounted('ebook', { ...source, id: 'book', name: 'Book.epub' })
  viewer.saveFormats = [icon]
  f.askSaveFormat.mockResolvedValueOnce(icon)
  expect(await workspace.saveTab(viewer)).toBe(true)
  await settle()
  expect(f.store.record).not.toHaveBeenCalled()
})

it('closing the desktop window waits for the version a save is still keeping', async () => {
  let recorded!: () => void
  f.store.record.mockImplementationOnce(() => new Promise<void>((done) => (recorded = done)))
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  let settled = false
  const waiting = workspace.localVersionsSettled().then(() => (settled = true))
  await settle()
  expect(settled).toBe(false)
  recorded()
  await waiting
  expect(settled).toBe(true)

  // a close asked for once the write is done, before the version is even started, waits too
  const order: string[] = []
  let waitingEarly: Promise<void> | undefined
  f.files.lastSaveResult.mockImplementationOnce(() => {
    waitingEarly = workspace.localVersionsSettled().then(() => void order.push('settled'))
    return undefined
  })
  f.store.record.mockImplementationOnce(async () => void order.push('recorded'))
  tab.dirty = true
  expect(await workspace.saveTab(tab)).toBe(true)
  await waitingEarly
  expect(order).toEqual(['recorded', 'settled'])
})

it('a failed version record is reported and the save still succeeds', async () => {
  f.store.record.mockRejectedValueOnce(new Error('quota'))
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  const reported = f.notify.mock.calls.filter(
    ([message]) => typeof message === 'function' && message() === 'versionKeepFailed',
  )
  expect(reported).toHaveLength(1)
  expect(reported[0]![1]).toBe(true)
  expect(tab.dirty).toBe(false)
})

it('after a failed first record the next save still keeps the copy the first save replaced', async () => {
  f.files.get.mockResolvedValueOnce(source)
  f.store.record.mockRejectedValueOnce(new Error('transaction aborted'))
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  // the stored file is now the first save's: the second save must not read it as the original
  f.files.get.mockResolvedValue(saved)
  expect(await workspace.saveTab(tab)).toBe(true)
  await settle()
  await expect(f.store.record.mock.calls[1]![1]).resolves.toBe(source)
  // once a record has succeeded, a save reads no replaced copy again
  await workspace.saveTab(tab)
  await settle()
  expect(f.store.record.mock.calls[2]![1]).toBeUndefined()
})

it('Version history in an editor in the page opens the dialog for the active tab', async () => {
  const tab = await mounted()
  // the shell names the File menu row; a viewer is offered none
  expect(workspace.fileMenuState(tab).versionHistory).toBe('versionHistoryMenu')
  contexts[0]!.request!('version-history')
  expect(f.ui.versionHistory).toBe(tab.id)
  // a viewer saves no versions: no dialog
  delete f.ui.versionHistory
  const viewer = await mounted('ebook', { ...source, id: 'book', name: 'Book.epub' })
  expect(workspace.fileMenuState(viewer).versionHistory).toBeUndefined()
  contexts[1]!.request!('version-history')
  expect(f.ui.versionHistory).toBeUndefined()
})

it('removing a recent file removes its versions', async () => {
  await workspace.forgetRecent({ ...source, id: 'old' })
  expect(f.files.forget).toHaveBeenCalledWith(['old'])
  expect(f.store.forget).toHaveBeenCalledWith(['old'])
  // the versions go first: when they cannot, the recent file stays, so Remove can be retried
  f.files.forget.mockClear()
  f.store.forget.mockRejectedValueOnce(new Error('blocked'))
  await workspace.forgetRecent({ ...source, id: 'old' })
  expect(f.files.forget).not.toHaveBeenCalled()
})

it("an editor's compare formats reach the tab once mounted, and compare hands it the version", async () => {
  const compareWith = vi.fn()
  handle = { compareExtensions: () => ['DOCX', 'docm'], compareWith }
  const tab = await mounted()
  expect(tab.compareExtensions).toEqual(['docx', 'docm'])
  f.store.read.mockResolvedValue({ ...source, bytes: new Uint8Array([9]) })
  expect(versions.canCompare(tab, entry())).toBe(true)
  expect(versions.canCompare(tab, entry('Report.md'))).toBe(false)
  await versions.compareVersion(tab, entry())
  expect(compareWith).toHaveBeenCalledWith(expect.objectContaining({ name: 'Report.docx' }))
})

it('Compare shows for any version when the editor lists *', async () => {
  handle = { compareExtensions: () => ['*'], compareWith: vi.fn() }
  const tab = await mounted()
  expect(versions.canCompare(tab, entry('notes.md'))).toBe(true)
  expect(versions.canCompare(tab, entry('Makefile'))).toBe(true)
})

it('Preview opens the version in a new tab beside, unsaved and with no file behind it', async () => {
  const tab = await mounted()
  const other = workspace.createTab('docs', { ...source, id: 'other', name: 'Other.docx' })
  workspace.workspace.active = tab.id
  f.store.read.mockResolvedValue({ ...source, bytes: new Uint8Array([7]) })
  const copy = await versions.previewVersion(tab, entry(), '22 Nov 2026, 10:00')
  expect(workspace.workspace.tabs.indexOf(copy)).toBe(workspace.workspace.tabs.indexOf(tab) + 1)
  expect(workspace.workspace.tabs.indexOf(other)).toBe(2)
  // a seeded tab: no file of its own, its first Save asks where
  expect(copy.file).toBeUndefined()
  expect(copy.seed?.id).not.toBe('report')
  expect([...copy.seed!.bytes]).toEqual([7])
  // "name (time)" (`versionCopyName`; the test's t returns the key)
  expect(copy.title).toBe('versionCopyName.docx')
  expect(copy.dirty).toBe(false)
  expect(tab.file?.id).toBe('report')
})

it("the workspace agent lists this file's versions and restores the chosen version after confirmation", async () => {
  const { createShellControl } = await import('../src/lib/control-host.svelte')
  const tab = await mounted()
  const dock = createShellControl({ caller: 'dock', tabId: tab.id })
  const tool = 'document_version_history'
  const first = entry('Original.docx')
  const older = { ...entry('Report.md'), id: 'older', savedAt: 1 }
  const foreign = { ...first, id: 'foreign', fileId: 'other' }
  f.store.list.mockImplementation(async (id) =>
    [first, older, foreign].filter((v) => v.fileId === id),
  )
  f.store.read.mockResolvedValue({ ...source, bytes: new Uint8Array([7]) })
  expect(await dock.call(tool, {})).toEqual({
    ok: true,
    value: {
      versions: [
        { id: 'v1', name: 'Original.docx', savedAt: 5, size: 1, canRestore: true },
        { id: 'older', name: 'Report.md', savedAt: 1, size: 1, canRestore: false },
      ],
    },
  })
  const confirm = vi.fn(async () => true)
  const restore = (versionId: string) => dock.call(tool, { versionId }, { confirm })
  expect(await restore('x'.repeat(257))).toMatchObject({ ok: false, code: 'invalid' })
  expect(await restore('foreign')).toMatchObject({
    ok: false,
    message: expect.stringMatching(/list/i),
  })
  expect(await restore('older')).toMatchObject({
    ok: false,
    message: expect.stringMatching(/format/i),
  })
  confirm.mockResolvedValueOnce(false)
  expect(await restore(first.id)).toMatchObject({ ok: false, code: 'forbidden' })
  expect(f.store.read).not.toHaveBeenCalled()
  tab.dirty = true
  f.askClose.mockResolvedValueOnce('cancel')
  expect(await restore(first.id)).toMatchObject({ ok: true, value: { restored: false } })
  expect(workspace.findTab(tab.id)).toBe(tab)
  expect([...tab.file!.bytes]).toEqual([1])
  const result = await restore(first.id)
  const next = workspace.workspace.tabs[0]!
  expect(result).toEqual({ ok: true, value: { restored: true, tabId: next.id } })
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ kind: 'replace-document' }))
  expect(next.id).not.toBe(tab.id)
  expect(next.dirty).toBe(true)
  expect([...next.file!.bytes]).toEqual([7])
  expect(f.files.save).not.toHaveBeenCalled()
})

it('restoring a background tab keeps the requesting conversation active', async () => {
  const { createShellControl } = await import('../src/lib/control-host.svelte')
  const target = await mounted()
  const caller = await mounted('docs', { ...source, id: 'caller' })
  const dock = createShellControl({ caller: 'dock', tabId: caller.id })
  f.store.list.mockResolvedValueOnce([entry()])
  f.store.read.mockResolvedValueOnce(saved)
  const result = await dock.call(
    'document_version_history',
    { tabId: target.id, versionId: 'v1' },
    { confirm: async () => true },
  )
  const [restored] = workspace.workspace.tabs
  expect(result).toEqual({ ok: true, value: { restored: true, tabId: restored!.id } })
  expect(restored!.file?.bytes).toEqual(saved.bytes)
  expect(workspace.workspace.active).toBe(caller.id)
})

it('a pending restore leaves the workspace alone after Stop, close or a file change', async () => {
  const { createShellControl } = await import('../src/lib/control-host.svelte')
  for (const duringRead of ['stop', 'close', 'change file', 'change format', 'stop during close']) {
    const target = await mounted()
    const dock = createShellControl({ caller: 'dock', tabId: target.id })
    const stop = new AbortController()
    f.store.list.mockResolvedValueOnce([entry()])
    f.store.read.mockImplementationOnce(async () => {
      if (duringRead === 'stop') stop.abort()
      if (duringRead === 'close') await workspace.closeTab(target)
      if (duringRead === 'change file') target.file = { ...source, id: 'other' }
      if (duringRead === 'change format') target.file = { ...source, name: 'Report.md' }
      return saved
    })
    if (duringRead === 'stop during close') {
      target.dirty = true
      f.askClose.mockImplementationOnce(async () => {
        stop.abort()
        return 'discard'
      })
    }
    const result = await dock.call(
      'document_version_history',
      { versionId: 'v1' },
      { confirm: async () => true, signal: stop.signal },
    )
    expect(result, duringRead).toMatchObject({ ok: true, value: { restored: false } })
    expect(
      workspace.workspace.tabs.map((t) => t.id),
      duringRead,
    ).toEqual(duringRead === 'close' ? [] : [target.id])
    await workspace.closeTab(target, { discard: true })
  }
})

it('Restore reopens the tab on the version, unsaved, in its place', async () => {
  const first = await mounted('docs', { ...source, id: 'first', name: 'First.docx' })
  const tab = await mounted()
  f.store.read.mockResolvedValue({ ...source, name: 'Old name.docx', bytes: new Uint8Array([7]) })
  const next = await versions.restoreVersion(tab, entry())
  expect(next).toBeDefined()
  expect(workspace.workspace.tabs.includes(tab)).toBe(false)
  expect(workspace.workspace.tabs).toEqual([first, next])
  // its own file and name, the version's bytes, and unsaved: nothing is written yet
  expect(next!.file).toMatchObject({ id: 'report', name: 'Report.docx' })
  expect([...next!.file!.bytes]).toEqual([7])
  expect(next!.dirty).toBe(true)
  expect(workspace.workspace.active).toBe(next!.id)
  expect(f.files.save).not.toHaveBeenCalled()
})

it('after a rename that saves anew, Restore keeps the name and the next save asks where', async () => {
  const tab = await mounted()
  // a writable handle the browser cannot rename in place: the next save asks where
  f.files.rename.mockResolvedValueOnce('save-as')
  await workspace.renameTab(tab, 'Draft')
  expect(tab.asks?.saveAsFirst).toBe(true)
  f.store.read.mockResolvedValue({ ...source, bytes: new Uint8Array([7]) })
  const next = (await versions.restoreVersion(tab, entry()))!
  expect(next.title).toBe(tab.title)
  expect(next.file?.name).toBe('Draft.docx')
  expect(next.renamed).toBe(true)
  expect(next.asks?.saveAsFirst).toBe(true)
  await workspace.mountInPage(next, document.createElement('div'), async () => ({
    mountEditor: async () =>
      ({ save: vi.fn(async () => ({ ...saved, name: 'Draft.docx' })), dispose: vi.fn() }) as never,
  }))
  expect(await workspace.saveTab(next)).toBe(true)
  expect(f.files.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ name: 'Draft.docx' }),
    expect.objectContaining({ saveAs: true }),
  )
})

it('Restore is disabled for a version in another format', async () => {
  const tab = await mounted()
  expect(versions.canRestore(tab, entry())).toBe(true)
  expect(versions.canRestore(tab, entry('Report.md'))).toBe(false)
  expect(await versions.restoreVersion(tab, entry('Report.md'))).toBeUndefined()
  expect(workspace.workspace.tabs.includes(tab)).toBe(true)
  expect(f.store.read).not.toHaveBeenCalled()
})

it('Restore is disabled in a window where the file is read-only', async () => {
  // another window edits the file: a restore here would replace that window's recovery copy
  const tab = await mounted()
  tab.openElsewhere = true
  expect(versions.canRestore(tab, entry())).toBe(false)
  expect(await versions.restoreVersion(tab, entry())).toBeUndefined()
  expect(f.store.read).not.toHaveBeenCalled()
  tab.openElsewhere = false
  expect(versions.canRestore(tab, entry())).toBe(true)
})

it('Inspect document is offered for Word, Excel and PowerPoint files in their editors', async () => {
  // docs/spec/office-hidden-data.md, Editors: the shell names the row and opens its dialog
  const offer = async (kind: EditorKind, name: string) =>
    workspace.fileMenuState(await mounted(kind, { ...source, id: name, name })).inspectDocument
  expect(await offer('docs', 'Report.docx')).toBe('inspectDocumentMenu')
  expect(await offer('docs', 'Macros.docm')).toBe('inspectDocumentMenu')
  expect(await offer('sheets', 'Budget.xlsm')).toBe('inspectDocumentMenu')
  expect(await offer('slides', 'Deck.pptx')).toBe('inspectDocumentMenu')
  // a file the editor saves in another format, or another editor of the format: none
  expect(await offer('docs', 'Notes.odt')).toBeUndefined()
  expect(await offer('sheets', 'Sales.csv')).toBeUndefined()
  expect(await offer('slides', 'Old.ppt')).toBeUndefined()
  expect(await offer('code', 'Data.xlsx')).toBeUndefined()
  const tab = workspace.workspace.tabs[0]!
  // an editor frame's runtime sends the command (the page editors' request type lacks it)
  contexts[0]!.request!('inspect-document' as never)
  expect(f.ui.inspectDocument).toBe(tab.id)
  delete f.ui.inspectDocument
  contexts[4]!.request!('inspect-document' as never)
  expect(f.ui.inspectDocument).toBeUndefined()
})

it('Publish as article hands the open document of Docs to the content manager', async () => {
  // docs/spec/site-content.md, 12: saved or not, and only for a document
  const { handed } = await import('../src/lib/handed-article.svelte')
  const tab = await mounted('docs', { ...source, name: 'Rye bread.odt' })
  expect(workspace.fileMenuState(tab).publishArticle).toBe('publishArticleMenu')
  const sheet = await mounted('sheets', { ...source, id: 'b', name: 'Budget.xlsx' })
  expect(workspace.fileMenuState(sheet)).not.toHaveProperty('publishArticle')
  contexts[0]!.request!('publish-article' as never)
  await vi.waitFor(() => expect(location.hash).toBe('#/content'))
  expect(handed.file?.name).toBe('Rye bread.docx')
  expect(new Uint8Array(await handed.file!.arrayBuffer())).toEqual(saved.bytes)
})

it("Inspect document waits for a new document's first save, in every editor that offers it", async () => {
  // docs/spec/office-hidden-data.md, Editors: not before a new document's first save, even when
  // the background copy the shell keeps of it has taken the place of its (absent) file
  for (const [kind, name] of [
    ['docs', 'Untitled.docx'],
    ['sheets', 'Untitled.xlsx'],
    ['slides', 'Untitled.pptx'],
  ] as const) {
    const written = { ...source, id: `new-${kind}`, name }
    const tab = workspace.createTab(kind)
    await workspace.mountInPage(tab, document.createElement('div'), async () => ({
      mountEditor: async () =>
        ({ save: vi.fn(async (): Promise<EditorCapture> => written), dispose: vi.fn() }) as never,
    }))
    expect(tab.mounted).toBe(true)
    tab.file = { ...written, id: `recovery-${kind}` }
    expect(workspace.fileMenuState(tab).inspectDocument, `${kind} before the first save`).toBe(
      undefined,
    )
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(workspace.fileMenuState(tab).inspectDocument, `${kind} after it`).toBe(
      'inspectDocumentMenu',
    )
  }
  // a tab restored with its file is offered it as an opened file is
  const restored = workspace.createTab(
    'docs',
    { ...source, id: 'again' },
    { id: 'restored', kind: 'docs', fileId: 'again', title: 'Report.docx', dirty: false },
  )
  expect(workspace.fileMenuState(restored).inspectDocument).toBe('inspectDocumentMenu')
})

it('a file that carries the unsaved changes reopens the tab in its place without asking', async () => {
  const { askClose } = await import('../src/lib/dialogs.svelte')
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const tab = await mounted()
  tab.dirty = true
  const next = await reopenUnsaved(tab, { ...saved, bytes: new Uint8Array([8]) }, { carried: true })
  expect(askClose).not.toHaveBeenCalled()
  expect(workspace.workspace.tabs).toEqual([next])
  expect(next!.file).toMatchObject({ id: 'report', name: 'Report.docx' })
  expect([...next!.file!.bytes]).toEqual([8])
  expect(next!.dirty).toBe(true)
  expect(f.files.save).not.toHaveBeenCalled()
})

it('an edit that lands while the recovery copy is replaced keeps the tab open', async () => {
  const { platform } = await import('@gladoffice/platform')
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const tab = await mounted()
  tab.dirty = true
  tab.copy = { file: { ...saved, id: 'recovery-report' }, rev: 0 }
  const rev = tab.editRev
  vi.mocked(platform.autosave.put).mockImplementationOnce(async () => {
    tab.editRev = rev + 1
  })
  const next = await reopenUnsaved(
    tab,
    { ...saved, bytes: new Uint8Array([8]) },
    { carried: true, canClose: () => tab.editRev <= rev },
  )
  expect(next).toBeUndefined()
  expect(workspace.workspace.tabs).toEqual([tab])
  expect(tab.closing).toBe(false)
})
