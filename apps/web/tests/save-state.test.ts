// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's save state (docs/spec/shell.md, Saving › Save state): revisions, the tab's own
// file apart from its recovery copy and its seed, the target decided before the capture, and
// captures named by id.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  SaveRefusedError,
  type EditorCapture,
  type EditorContext,
  type EditorHandle,
  type EditorKind,
  type EditorSaveOptions,
  type OfficeFile,
  type SaveFormat,
} from '@gladoffice/platform'
import { createCaptureKeeper } from '../src/capture-editor'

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
    save: vi.fn(async (file: unknown, _options?: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async (_id: string): Promise<unknown> => undefined),
    rename: vi.fn(async (): Promise<string> => 'none'),
    canSaveFolders: vi.fn(() => false),
    forget: vi.fn(async () => {}),
  },
  store: { record: vi.fn(async () => {}), forget: vi.fn(async () => {}) },
  askSaveFormat: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/versions/store', () => ({ versionStore: () => f.store }))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: f.notify }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: vi.fn(async () => 'discard'),
  askConfirm: vi.fn(async () => true),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
// every test takes its recovery copies itself (autosave): the copy an edit schedules once input
// rests would start a capture in the middle of a later test, or after the file's window is gone
vi.mock('../src/idle', () => ({
  scheduleIdle: vi.fn(),
  whenInputRests: () => new Promise<void>(() => {}),
  noteInput: vi.fn(),
  watchInput: vi.fn(),
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const docFormats: SaveFormat[] = [
  { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
  { id: 'odt', extensions: ['odt'], mimeType: 'application/odt' },
]
const pictureFormats: SaveFormat[] = [
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'jpeg', extensions: ['jpg'], mimeType: 'image/jpeg', notice: 'lossy' },
]
const file = (id: string, name: string, bytes = [1]): OfficeFile => ({
  id,
  name,
  bytes: new Uint8Array(bytes),
  mimeType: 'application/octet-stream',
  lastModified: 1,
})

/** the captures a save asked for, not a recovery copy's */
const saves = (editor: { asked: (EditorSaveOptions | undefined)[] }) =>
  editor.asked.filter((options) => !options?.background)

/**
 * An in-page editor on revisions: `rev` is its document's revision, `capture` answers a save
 * (by default at once, with the revision it read before any await).
 */
async function mounted(
  opened: OfficeFile | undefined,
  { kind = 'docs' as EditorKind, formats = docFormats, seed = false } = {},
) {
  const tab = workspace.createTab(kind, opened)
  if (seed) tab.seedFromFile()
  // the file the editor captures as: the one it opened, then the one each `saved` names
  let current = opened ?? file('new', 'Untitled.docx')
  const editor = {
    rev: 0,
    context: undefined as unknown as EditorContext,
    saved: vi.fn<(file: OfficeFile, rev?: number) => void>((written) => {
      current = { ...current, id: written.id, name: written.name }
    }),
    capture: undefined as
      ((options?: EditorSaveOptions) => Promise<EditorCapture> | EditorCapture) | undefined,
    asked: [] as (EditorSaveOptions | undefined)[],
    edit() {
      editor.rev += 1
      editor.context.onEdit!(editor.rev)
    },
  }
  const save = async (options?: EditorSaveOptions): Promise<EditorCapture> => {
    editor.asked.push(options)
    if (editor.capture) return editor.capture(options)
    const rev = editor.rev
    return { ...current, bytes: new Uint8Array([rev]), rev }
  }
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      editor.context = context
      return { save, saved: editor.saved, saveFormats: () => formats, dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return { tab, editor }
}

/** a write the test finishes: `finish()` resolves the platform's save with what it was given */
function pendingWrite() {
  let finish!: () => void
  f.files.save.mockImplementationOnce(
    (written: unknown) => new Promise((resolve) => (finish = () => resolve(written))),
  )
  return () => finish()
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  vi.useRealTimers()
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it('unsaved is only an edit revision past the saved one', async () => {
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  expect(tab.dirty).toBe(false)
  editor.edit()
  expect([tab.editRev, tab.savedRev, tab.dirty]).toEqual([1, 0, true])
  // a legacy clean report (a capture, an undo) marks nothing saved
  editor.context.onDirty(false)
  expect(tab.dirty).toBe(true)
  // an old revision reported late never goes back
  editor.context.onEdit!(0)
  expect(tab.editRev).toBe(1)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect([tab.savedRev, tab.dirty]).toEqual([1, false])
})

it("an editor's revert to the tab's file marks the tab saved, but not a document in no file", async () => {
  const { tab, editor } = await mounted(file('prices', 'Prices.csv'))
  editor.edit()
  editor.context.onReverted!()
  expect([tab.savedRev, tab.dirty]).toEqual([1, false])
  const fresh = await mounted(undefined)
  fresh.editor.edit()
  fresh.editor.context.onReverted!()
  expect(fresh.tab.dirty).toBe(true)
})

it('reverting to the saved file clears the discarded recovery copy', async () => {
  const { tab, editor } = await mounted(file('prices', 'Prices.csv', [0]), { kind: 'sheets' })
  editor.edit()
  await workspace.autosave(tab)
  const copy = tab.copy!.file
  editor.context.onReverted!()
  await vi.waitFor(() => expect(tab.copy).toBeUndefined())
  expect(f.autosave.remove).toHaveBeenCalledWith('prices', copy)
  expect(tab.dirty).toBe(false)
})

it('an edit made while a save writes keeps the tab unsaved', async () => {
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  editor.edit()
  const finish = pendingWrite()
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(f.files.save).toHaveBeenCalled())
  editor.edit()
  finish()
  expect(await saving).toBe(true)
  expect([tab.editRev, tab.savedRev, tab.dirty]).toEqual([2, 1, true])
  expect(editor.saved).toHaveBeenCalledWith(expect.objectContaining({ id: 'report' }), 1)
})

it('an undo back to the saved state while a save writes keeps the tab unsaved', async () => {
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  editor.edit()
  const finish = pendingWrite()
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(f.files.save).toHaveBeenCalled())
  // the undo is a change of its own: the document is back at revision 0's text as revision 2
  editor.edit()
  finish()
  expect(await saving).toBe(true)
  expect(tab.dirty).toBe(true)
  expect(workspace.hasUnsavedWork()).toBe(true)
})

it('a tab whose closing would lose work it reports as busy counts as unsaved work', async () => {
  // Code & Text's edited project files (editors/code-text.md, Project folder): the window and
  // the app ask before closing, as they do for a dirty tab
  const { tab } = await mounted(file('report', 'Report.docx'))
  expect(workspace.hasUnsavedWork()).toBe(false)
  tab.busy = '1 project file has unsaved changes.'
  expect(workspace.hasUnsavedWork()).toBe(true)
  tab.busy = null
  expect(workspace.hasUnsavedWork()).toBe(false)
})

it('a save marks saved only the revision its capture holds', async () => {
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  editor.edit()
  editor.edit()
  // the editor read revision 2, then an edit landed while it encoded
  editor.capture = (options) => {
    const rev = editor.rev
    // the recovery copy taken after the save for that edit changes nothing
    if (!options?.background) editor.edit()
    return { ...file('report', 'Report.docx', [rev]), rev }
  }
  expect(await workspace.saveTab(tab)).toBe(true)
  expect([tab.editRev, tab.savedRev, tab.dirty]).toEqual([3, 2, true])
  expect(editor.saved).toHaveBeenCalledExactlyOnceWith(expect.anything(), 2)
})

it('a late answer to a capture the shell gave up on is dropped', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  editor.edit()
  let late!: (capture: EditorCapture) => void
  editor.capture = () => new Promise((resolve) => (late = resolve))
  const first = workspace.saveTab(tab)
  await vi.waitFor(() => expect(editor.asked).toHaveLength(1))
  await vi.advanceTimersByTimeAsync(120_000)
  expect(await first).toBe(false)
  vi.useRealTimers()
  editor.capture = undefined
  editor.edit()
  const second = workspace.saveTab(tab)
  await vi.waitFor(() => expect(editor.asked).toHaveLength(2))
  // the first capture answers while the second save writes: neither kept nor marked saved
  late({ ...file('report', 'Report.docx', [7]), rev: 1 })
  expect(await second).toBe(true)
  expect(editor.saved).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ bytes: new Uint8Array([2]) }),
    2,
  )
  expect([tab.savedRev, tab.dirty]).toEqual([2, false])
})

it('the target own, copy or adopt is decided before the editor is asked', async () => {
  // another format while the tab has its own file: a copy, the editor told so
  const own = await mounted(file('report', 'Report.docx'))
  own.editor.edit()
  expect(await workspace.saveTab(own.tab, false, { format: 'odt' })).toBe(true)
  expect(saves(own.editor).at(-1)).toMatchObject({ format: 'odt', copy: true })
  expect(f.files.save.mock.calls.at(-1)![0]).not.toMatchObject({ id: 'report' })
  expect(own.tab.file?.id).toBe('report')
  expect(own.tab.dirty).toBe(true)
  // the same format: its own file
  expect(await workspace.saveTab(own.tab, false, { format: 'docx' })).toBe(true)
  expect(saves(own.editor).at(-1)).not.toHaveProperty('copy')
  expect(own.tab.dirty).toBe(false)
  // a picture with no file of its own adopts the file in place, never reopening
  const blank = await mounted(undefined, { kind: 'image', formats: pictureFormats })
  blank.editor.capture = () => ({ ...file('pic', 'Untitled.jpg'), rev: 0 })
  expect(await workspace.saveTab(blank.tab, true, { format: 'jpeg' })).toBe(true)
  expect(saves(blank.editor).at(-1)).not.toHaveProperty('copy')
  expect(blank.tab.file?.id).toBe('pic')
  expect(workspace.workspace.tabs).toContain(blank.tab)
})

it('a recovery copy never becomes the file a Save As or Open with reads', async () => {
  const { tab, editor } = await mounted(file('data', 'Data.csv'), { kind: 'sheets' })
  editor.edit()
  editor.capture = () => ({ ...file('data', 'Data.xlsx', [5]), rev: editor.rev })
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenCalledWith(expect.objectContaining({ name: 'Data.xlsx' }))
  expect(tab.copy?.file.name).toBe('Data.xlsx')
  expect(tab.file?.name).toBe('Data.csv')
  expect(tab.copy?.rev).toBe(1)
  // a rename derives the name from the tab's own file
  await workspace.renameTab(tab, 'Budget')
  expect(tab.file?.name).toBe('Budget.csv')
})

it("a seeded tab's first Save asks where and adopts the file", async () => {
  const { tab } = await mounted(file('piece', 'Ode.gladmusic'), { seed: true })
  expect(tab.file).toBeUndefined()
  expect(tab.seed?.id).toBe('piece')
  f.files.save.mockImplementationOnce(async (written) => ({
    ...(written as OfficeFile),
    id: 'mine',
  }))
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save.mock.calls[0]![1]).toMatchObject({ saveAs: true })
  expect([tab.file?.id, tab.seed]).toEqual(['mine', undefined])
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save.mock.calls[1]![1]).toMatchObject({ saveAs: false })
})

it('a rename the file cannot follow never makes a media Save As adopt a flattened copy', async () => {
  const { tab, editor } = await mounted(file('photo', 'Photo.png'), {
    kind: 'image',
    formats: pictureFormats,
  })
  f.files.rename.mockResolvedValueOnce('save-as')
  await workspace.renameTab(tab, 'Holiday')
  editor.capture = () => ({ ...file('photo', 'Holiday.jpg'), rev: 0 })
  expect(await workspace.saveTab(tab, true, { format: 'jpeg' })).toBe(true)
  expect(editor.asked.at(-1)).toMatchObject({ copy: true })
  expect(tab.file).toMatchObject({ id: 'photo', name: 'Holiday.png' })
})

it('a linked tab whose host closes while it encodes neither waits forever nor clears its own dirty flag', async () => {
  const host = await mounted(file('report', 'Report.docx'))
  const { tab, editor } = await mounted(file('picture', 'photo.png', [2]), { kind: 'image' })
  tab.link = { hostId: host.tab.id, linkId: 'p1', label: 'photo.png' }
  editor.edit()
  let encoded!: () => void
  editor.capture = () =>
    new Promise((resolve) => (encoded = () => resolve({ ...file('picture', 'photo.png'), rev: 1 })))
  // the linked save is a lazy module: loaded here, the wait below never races its transform
  await import('../src/lib/linked-tabs.svelte')
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(saves(editor)).toHaveLength(1))
  await workspace.closeTab(host.tab)
  encoded()
  expect(await saving).toBe(false)
  expect(tab.dirty).toBe(true)
  expect(editor.saved).not.toHaveBeenCalled()
})

it('the capture keeper names only a capture its host still keeps', () => {
  const keeper = createCaptureKeeper()
  const bytes = (value: number) => ({ ...file('doc', 'doc'), bytes: new Uint8Array([value]) })
  const meta = { id: 'doc', name: 'doc', mimeType: 'x', lastModified: 1 }
  // a timed-out Save: the shell drops it, and its late answer is not kept
  keeper.ask('first', false)
  keeper.drop('first')
  keeper.keep('first', false, bytes(1))
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'first', clean: true })).toBe(
    undefined,
  )
  // an older Save answering after a newer one was asked never replaces the newer one's bytes
  keeper.ask('second', false)
  keeper.ask('third', false)
  keeper.keep('third', false, bytes(3))
  keeper.keep('second', false, bytes(2))
  expect(
    keeper.savedFile({ type: 'saved', file: meta, capture: 'third', clean: true })?.bytes,
  ).toEqual(new Uint8Array([3]))
  // a recovery capture is never kept
  keeper.ask('copy', true)
  keeper.keep('copy', true, bytes(4))
  expect(keeper.savedFile({ type: 'saved', file: meta, capture: 'copy', clean: true })).toBe(
    undefined,
  )
})

it("a loss warning's choice of the document's own type writes its own file, not a copy", async () => {
  const formats: SaveFormat[] = [
    docFormats[0]!,
    { id: 'txt', extensions: ['txt'], mimeType: 'text/plain', export: true },
  ]
  const { tab, editor } = await mounted(undefined, { formats })
  editor.edit()
  editor.capture = () => ({ ...file('new', 'Untitled.docx'), rev: 1, saveAsFormat: 'docx' })
  expect(await workspace.saveTab(tab, true, { format: 'txt' })).toBe(true)
  expect(f.files.save.mock.calls.at(-1)![0]).toMatchObject({ id: 'new' })
  expect([tab.file?.id, tab.dirty]).toEqual(['new', false])
})

it('a seeded tab offers Open with on the file it started from', async () => {
  const notes = await mounted(file('notes', 'Notes.md'), { kind: 'code', seed: true })
  expect(workspace.fileMenuState(notes.tab).openWith.length).toBeGreaterThan(1)
})

it("a duplicated Audio project's Save As starts on its project, not a flat WAV", async () => {
  const formats: SaveFormat[] = [
    { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' },
    { id: 'gladaudio', extensions: ['gladaudio'], mimeType: 'application/zip', project: true },
  ]
  const { tab } = await mounted(file('copy', 'Interview.gladaudio'), { kind: 'audio', seed: true })
  tab.saveFormats = formats
  tab.title = 'Interview (copy)'
  expect(workspace.currentTabFormat(tab)?.id).toBe('gladaudio')
})

it("an outside tool's late save of an older revision leaves the tab unsaved", async () => {
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  editor.edit()
  const older = await workspace.captureTab(tab)
  editor.edit()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(tab.dirty).toBe(false)
  ;(f.files as Record<string, unknown>).fromFile = vi.fn(async () => file('outside', 'Report.docx'))
  await workspace.markTabSaved(tab, older, 1)
  expect(tab.dirty).toBe(true)
})

/** a PowerPoint the Slides editor imported: its first Save asks where */
async function importedDeck() {
  const opened = await mounted(file('deck', 'Deck.pptx'), { kind: 'slides' })
  opened.editor.context.onImportReport!({ unsupported: [] } as never)
  opened.tab.fromFile = true
  return opened
}

it('Inspect document › Remove on an imported PowerPoint removes the notes', async () => {
  const { tab } = await importedDeck()
  const { hiddenDataKind, reopenUnsaved } = await import('../src/lib/workspace/tabs')
  expect(hiddenDataKind(tab)).toBe('pptx')
  const cleaned = await reopenUnsaved(tab, file('cleaned', 'Deck.pptx', [9]), { carried: true })
  expect(cleaned?.file).toMatchObject({ id: 'deck', bytes: new Uint8Array([9]) })
  expect([cleaned?.dirty, cleaned?.asks?.saveAsFirst]).toEqual([true, 'opened'])
})

it('the first save of an imported file keeps the version it overwrites', async () => {
  const original = file('deck', 'Deck.pptx', [7])
  f.files.get.mockResolvedValue(original)
  const { tab, editor } = await importedDeck()
  editor.edit()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save.mock.calls[0]![1]).toMatchObject({ saveAs: true })
  await vi.waitFor(() => expect(f.store.record).toHaveBeenCalled())
  expect(await (f.store.record.mock.calls[0] as unknown[])[1]).toBe(original)
})

it("Remove from list keeps an open deck's versions", async () => {
  await importedDeck()
  await workspace.forgetRecent(file('deck', 'Deck.pptx'))
  expect(f.files.forget).not.toHaveBeenCalled()
  expect(f.store.forget).not.toHaveBeenCalled()
})

it("an import whose editor gives the document a new id goes by its recovery copy's id", async () => {
  const { tab, editor } = await mounted(file('song', 'Song.mid'), { kind: 'music' })
  editor.edit()
  editor.capture = () => ({ ...file('score', 'Song.gladmusic', [3]), rev: editor.rev })
  await workspace.autosave(tab)
  expect([tab.docId, tab.file?.id]).toEqual(['score', 'song'])
})

it('an adopt left for an edit made while it was written: the written form has its own id, and the next Save writes the source in place', async () => {
  // a package's ZIP file saved as its folder outside a git folder: its own target
  f.files.canSaveFolders.mockReturnValueOnce(true)
  const formats: SaveFormat[] = [
    { id: 'gladdoc', extensions: ['gladdoc'], mimeType: 'application/zip' },
    { id: 'gladdoc_folder', extensions: ['gladdoc'], mimeType: 'application/zip', folder: true },
  ]
  const { tab, editor } = await mounted(file('report', 'Report.gladdoc'), { formats })
  editor.edit()
  const finish = pendingWrite()
  const saving = workspace.saveTab(tab, true, { format: 'gladdoc_folder' })
  await vi.waitFor(() => expect(f.files.save).toHaveBeenCalled())
  editor.edit()
  finish()
  expect(await saving).toBe(true)
  expect(workspace.workspace.tabs).toContain(tab)
  expect(tab.dirty).toBe(true)
  // Recent keeps the source under its id and lists the written folder under its own
  const call = (at: number) => f.files.save.mock.calls.at(at) as [OfficeFile, { saveAs: boolean }]
  expect(call(0)[0].id).not.toBe('report')
  expect(await workspace.saveTab(tab)).toBe(true)
  expect([call(-1)[0].id, call(-1)[1].saveAs]).toEqual(['report', false])
})

it('a recovery copy does not stop a new picture adopting its first file in another format', async () => {
  const { tab, editor } = await mounted(undefined, { kind: 'image', formats: pictureFormats })
  editor.edit()
  editor.capture = () => ({ ...file('pic', 'Untitled.png'), rev: editor.rev })
  await workspace.autosave(tab)
  expect(tab.copy?.file.id).toBe('pic')
  editor.capture = () => ({ ...file('pic', 'Untitled.jpg'), rev: editor.rev })
  expect(await workspace.saveTab(tab, true, { format: 'jpeg' })).toBe(true)
  expect(saves(editor).at(-1)).not.toHaveProperty('copy')
  expect([tab.file?.id, tab.dirty]).toEqual(['pic', false])
})

it("a linked save never reports an older copy's name", async () => {
  const host = await mounted(file('report', 'Report.docx'))
  const { tab, editor } = await mounted(file('picture', 'photo.png', [2]), {
    kind: 'image',
    formats: pictureFormats,
  })
  tab.link = { hostId: host.tab.id, linkId: 'p1', label: 'photo.png' }
  editor.edit()
  expect(await workspace.saveTab(tab, true, { format: 'jpeg' })).toBe(true)
  expect(tab.savedCopy).toBeDefined()
  editor.edit()
  // a host that has gone answers the linked save at once
  host.tab.closed = true
  await workspace.saveTab(tab)
  expect(tab.savedCopy).toBeUndefined()
})

it("a cross-format Save As cancelled at a linked host's question keeps the tab on its own file", async () => {
  const host = await mounted(undefined)
  const picture = await mounted(file('picture', 'photo.png', [2]), {
    kind: 'image',
    formats: pictureFormats,
  })
  picture.tab.link = { hostId: host.tab.id, linkId: 'p1', label: 'photo.png' }
  picture.editor.edit()
  host.editor.edit()
  const dialogs = await import('../src/lib/dialogs.svelte')
  vi.mocked(dialogs.askConfirm).mockResolvedValueOnce(false)
  expect(await workspace.saveTab(host.tab, true, { format: 'odt' })).toBe(true)
  expect(dialogs.askConfirm).toHaveBeenCalledOnce()
  expect(workspace.workspace.tabs).toContain(host.tab)
  expect([host.tab.file, host.tab.dirty, host.tab.closed]).toEqual([undefined, true, false])
  expect(host.tab.savedCopy).toBeDefined()
  // Close anyway: the host reopens on the file, asked once
  expect(await workspace.saveTab(host.tab, true, { format: 'odt' })).toBe(true)
  await vi.waitFor(() => expect(host.tab.closed).toBe(true))
  expect(dialogs.askConfirm).toHaveBeenCalledTimes(2)
})

it("a copy's capture is let go once the copy is written", async () => {
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  editor.edit()
  const sent = vi.spyOn(tab, 'send')
  expect(await workspace.saveTab(tab, false, { format: 'odt' })).toBe(true)
  const asked = sent.mock.calls
    .map(([message]) => message)
    .find((message) => message.type === 'serialize' && !message.background)
  expect(sent).toHaveBeenCalledWith({
    type: 'capture-dropped',
    requestId: (asked as { requestId: string }).requestId,
  })
})

it("a background capture never takes over an agent capture's id", async () => {
  const { tab, editor } = await mounted(file('drawing', 'Drawing.svg'))
  editor.edit()
  // an editor that answers every capture of an unchanged document with the same bytes
  const same = { ...file('drawing', 'Drawing.svg', [4]), rev: 1 }
  editor.capture = () => same
  const taken = await workspace.captureTab(tab, undefined, true)
  await workspace.autosave(tab)
  ;(f.files as Record<string, unknown>).fromFile = vi.fn(async () => file('outside', 'Drawing.svg'))
  await workspace.markTabSaved(tab, taken, 1)
  expect(editor.saved).toHaveBeenCalledOnce()
})

it('a derived document has no file of its own, so its first Save As adopts the file', async () => {
  const source = await mounted(file('report', 'Report.docx'))
  source.editor.context.openNew!(file('derived', 'Report.docx'))
  const derived = workspace.workspace.tabs.at(-1)!
  expect([derived.file, derived.seed?.id, derived.dirty]).toEqual([undefined, 'derived', true])
})

it('a tab that stays open once its recovery copy was removed gets one again', async () => {
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const { tab, editor } = await mounted(file('report', 'Report.docx'))
  editor.edit()
  await workspace.autosave(tab)
  // a Restore given up while its Discard removes the copy
  let given = false
  f.autosave.remove.mockImplementationOnce(async () => void (given = true))
  f.autosave.put.mockClear()
  const canClose = () => !given
  expect(await reopenUnsaved(tab, file('v1', 'Report.docx', [9]), { canClose })).toBeUndefined()
  expect([tab.closed, tab.closing, tab.dirty]).toEqual([false, false, true])
  const copyOf = (rev: number) => expect.objectContaining({ bytes: new Uint8Array([rev]) })
  await vi.waitFor(() => expect(f.autosave.put).toHaveBeenLastCalledWith(copyOf(1)))
  editor.edit()
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenLastCalledWith(copyOf(2))
})

it('unsaved work that goes on in a reopened tab is in a recovery copy at every moment', async () => {
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const { tab, editor } = await mounted(file('deck', 'Deck.docx'))
  editor.edit()
  await workspace.autosave(tab)
  f.autosave.put.mockClear()
  // an edit made while the new copy is stored: the tab stays, and so does its work
  const rev = tab.editRev
  const canClose = () => tab.editRev <= rev
  f.autosave.put.mockImplementationOnce(async () => editor.edit())
  const cleaned = file('cleaned', 'Deck.docx', [9])
  expect(await reopenUnsaved(tab, cleaned, { carried: true, canClose })).toBeUndefined()
  await vi.waitFor(() =>
    expect(f.autosave.put).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'deck', bytes: new Uint8Array([2]) }),
    ),
  )
  const next = (await reopenUnsaved(tab, cleaned, { carried: true }))!
  expect(f.autosave.put).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: 'deck', name: 'Deck.docx', bytes: new Uint8Array([9]) }),
  )
  expect(f.autosave.remove).not.toHaveBeenCalled()
  expect([next.dirty, next.opens?.bytes]).toEqual([true, new Uint8Array([9])])
  // its own from now on: a Save removes it
  await workspace.mountInPage(next, document.createElement('div'), async () => ({
    mountEditor: async () => ({ save: async () => cleaned, dispose: vi.fn() }),
  }))
  expect(await workspace.saveTab(next)).toBe(true)
  expect(f.files.save.mock.calls.at(-1)![1]).toMatchObject({
    obsolete: [{ id: 'deck', bytes: new Uint8Array([9]) }],
  })
  expect(next.copy).toBeUndefined()
})

it('a Remove given up on a document without unsaved work leaves no recovery copy', async () => {
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const { askConfirm } = await import('../src/lib/dialogs.svelte')
  const host = await mounted(file('report', 'Report.docx'))
  const part = await mounted(file('photo', 'photo.png', [2]), { kind: 'image' })
  part.tab.link = { hostId: host.tab.id, linkId: 'p1', label: 'photo.png' }
  part.editor.edit()
  // Cancel at the question about the linked tab's unsaved changes
  vi.mocked(askConfirm).mockResolvedValueOnce(false)
  const cleaned = file('cleaned', 'Report.docx', [9])
  expect(await reopenUnsaved(host.tab, cleaned, { carried: true })).toBeUndefined()
  await vi.waitFor(() => expect(host.tab.copy).toBeUndefined())
  const put = f.autosave.put.mock.calls as unknown as [OfficeFile][]
  expect(f.autosave.remove).toHaveBeenLastCalledWith('report', put.at(-1)![0])
  expect([host.tab.closed, host.tab.dirty]).toEqual([false, false])
})

it("a read-only window's Remove leaves the editing window's recovery copy", async () => {
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const { tab } = await mounted(file('report', 'Report.docx'))
  tab.openElsewhere = true
  const cleaned = file('cleaned', 'Report.docx', [9])
  expect(await reopenUnsaved(tab, cleaned, { carried: true })).toBeUndefined()
  expect(f.autosave.put).not.toHaveBeenCalled()
  // nor does the tab become unsaved, which would copy it once the page is hidden
  expect([workspace.workspace.tabs.includes(tab), tab.dirty]).toEqual([true, false])
})

it("a linked tab's recovery copy goes only once its document has one with the edit", async () => {
  const host = await mounted(file('report', 'Report.docx'))
  const { tab, editor } = await mounted(file('picture', 'photo.png', [2]), { kind: 'image' })
  editor.edit()
  await workspace.autosave(tab)
  f.autosave.put.mockClear()
  host.editor.context.openLinked!(file('part', 'photo.png'), {
    label: 'photo.png',
    save: async () => {
      host.editor.edit()
      return 'saved'
    },
  })
  await vi.waitFor(() => expect(workspace.workspace.tabs).toHaveLength(3))
  tab.link = workspace.workspace.tabs[2]!.link
  // the document cannot be copied now: the picture's copy is all there is
  f.autosave.put.mockRejectedValueOnce(new Error('denied'))
  expect(await workspace.saveTab(tab)).toBe(true)
  await vi.waitFor(() => expect(f.autosave.put).toHaveBeenCalledOnce())
  expect(f.autosave.remove).not.toHaveBeenCalled()
  editor.edit()
  expect(await workspace.saveTab(tab)).toBe(true)
  await vi.waitFor(() => expect(f.autosave.remove).toHaveBeenCalledOnce())
  expect(f.autosave.put).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'report' }))
})

it('a refused save keeps the file and its notice offers Save As', async () => {
  const { tab, editor } = await mounted(file('book', 'Book.docx'))
  editor.edit()
  editor.capture = () => {
    throw new SaveRefusedError('This workbook uses XML features GladOffice can’t safely rewrite')
  }
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
  expect(tab.dirty).toBe(true)
  const [message, error, action] = f.notify.mock.calls.at(-1)!
  expect(message()).toBe('saveFailed')
  expect(error).toBeInstanceOf(Error)
  expect(action.label()).toBe('saveAs')
  // the offer is a Save As; refused again, its notice offers nothing more
  f.notify.mockClear()
  action.run()
  await vi.waitFor(() => expect(saves(editor)).toHaveLength(2))
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalled())
  expect(f.notify.mock.calls.at(-1)![2]).toBeUndefined()
  expect(f.files.save).not.toHaveBeenCalled()
  // any other failure offers nothing
  f.notify.mockClear()
  editor.capture = () => {
    throw new Error('Cannot save')
  }
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(f.notify.mock.calls.at(-1)![2]).toBeUndefined()
})
