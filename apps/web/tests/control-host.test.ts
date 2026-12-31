// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The workspace control over the real shell workspace (docs/spec/agent-rpc.md,
// Workspace control): saving, closing, creating and the editor's own history.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorContext,
  EditorHandle,
  EditorSaveOptions,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async (_key: string, _value: unknown) => {}),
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
    fromFile: vi.fn(async (file: File) => ({
      id: `stored-${file.name}`,
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      mimeType: file.type,
      lastModified: 2,
    })),
    forget: vi.fn(async () => {}),
  },
  askSaveFormat: vi.fn(),
  askClose: vi.fn(async () => 'cancel'),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: f.askClose,
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
const shell = vi.hoisted(() => ({ lang: 'en' }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => shell.lang,
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

/** the save's phase reports to the tab (docs/spec/shell.md, Saving shows on the tab) */
const phases = { onPick: expect.any(Function), onWrite: expect.any(Function) }
let workspace: typeof import('../src/lib/workspace.svelte')
let host: typeof import('../src/lib/control-host.svelte')
const formats: SaveFormat[] = [
  { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
  { id: 'md', extensions: ['md'], mimeType: 'text/markdown', notice: 'lossy' },
]
const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/docx',
  lastModified: 1,
}
let handle: Partial<EditorHandle>
function loader() {
  return async () => ({
    mountEditor: async (): Promise<EditorHandle> =>
      ({
        save: vi.fn(async (options?: EditorSaveOptions) => ({
          ...source,
          name: `Report.${options?.format ?? 'docx'}`,
        })),
        saveFormats: () => formats,
        dispose: vi.fn(),
        ...handle,
      }) as EditorHandle,
  })
}
async function mounted(file: OfficeFile | undefined = source, kind: 'docs' | 'code' = 'docs') {
  const tab = workspace.createTab(kind, file)
  await workspace.mountInPage(tab, document.createElement('div'), loader())
  expect(tab.mounted).toBe(true)
  return tab
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  handle = {}
  shell.lang = 'en'
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
  host = await import('../src/lib/control-host.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it('the shell control saves in the chosen format without the type dialog', async () => {
  const tab = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  const reply = await control.call('document_save_as', { tabId: tab.id, format: 'md' })
  expect(reply).toMatchObject({ ok: true, value: { saved: true, name: 'Report.md' } })
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  expect(f.files.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Report.md' }), {
    ...phases,
    saveAs: true,
    base: source.bytes,
    extensions: ['md'],
    startFrom: source.id,
    // a file in the cloud refuses an AI's save (docs/spec/cloud-storage.md)
    agent: true,
  })
  // the copy is named, the tab stays on its own file (docs/spec/shell.md, Save state)
  expect(tab.title).toBe('Report.docx')
})

it('a live Save As names the Info fields the file could not hold, through the real save flow', async () => {
  // review r10: the result had saved, name and method only; the dropped keywords were lost
  handle = {
    save: vi.fn(async (options?: EditorSaveOptions) => ({
      ...source,
      name: `Report.${options?.format ?? 'docx'}`,
      infoDropped: ['keywords'],
      notices: ['This format cannot hold keywords.'],
    })),
  }
  const tab = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  const reply = await control.call('document_save_as', { tabId: tab.id, format: 'md' })
  expect(reply).toMatchObject({ ok: true, value: { saved: true, infoDropped: ['keywords'] } })
  // never written into the file the shell stores
  expect(f.files.save).toHaveBeenCalledWith(
    expect.not.objectContaining({ infoDropped: expect.anything() }),
    expect.anything(),
  )
})

it("an AI save, Save As or export tells the editor it is the AI's", async () => {
  const save = vi.fn(async (options?: EditorSaveOptions) => ({
    ...source,
    name: `Report.${options?.format ?? 'docx'}`,
  }))
  handle = { save }
  const tab = await mounted()
  f.files.export.mockResolvedValue('download')
  const control = host.createShellControl({ caller: 'bridge' })
  // a save in another format reopens the tab: that one comes last
  const replies = [
    await control.call('document_save', { tabId: tab.id }),
    await control.call('document_save_as', { tabId: tab.id, format: 'md', deliver: 'bytes' }),
    await control.call('document_export', { tabId: tab.id, format: 'md', deliver: 'bytes' }),
    await control.call('document_export', { tabId: tab.id, format: 'md' }),
    await control.call('document_save_as', { tabId: tab.id, format: 'md' }),
  ]
  for (const reply of replies) expect(reply).toMatchObject({ ok: true })
  expect(save.mock.calls.length).toBe(5)
  for (const [options] of save.mock.calls) expect(options).toMatchObject({ agent: true })
})

it('the shell control closes a tab with unsaved changes only when told to discard', async () => {
  const tab = await mounted()
  tab.dirty = true
  const control = host.createShellControl({ caller: 'bridge' })
  expect(await control.call('tab_close', { tabId: tab.id })).toMatchObject({
    ok: false,
    code: 'forbidden',
  })
  expect(workspace.workspace.tabs).toContain(tab)
  expect(await control.call('tab_close', { tabId: tab.id, discard: true })).toEqual({
    ok: true,
    value: { closed: true },
  })
  expect(f.askClose).not.toHaveBeenCalled()
  expect(workspace.workspace.tabs).not.toContain(tab)
})

it('the shell control creates a document in the background and waits for its editor', async () => {
  const first = await mounted()
  const control = host.createShellControl({ caller: 'dock', tabId: first.id })
  const pending = control.call('document_new', { kind: 'code' })
  const created = await vi.waitFor(() => {
    const tab = workspace.workspace.tabs.find((other) => other !== first)
    if (!tab) throw new Error('not yet')
    return tab
  })
  expect(workspace.workspace.active).toBe(first.id)
  await workspace.mountInPage(created, document.createElement('div'), loader())
  expect(await pending).toEqual({
    ok: true,
    value: { tabId: created.id, kind: 'code', title: 'untitled_code' },
  })
  expect(workspace.workspace.active).toBe(first.id)
})

it('the shell control creates an SVG drawing as Home does', async () => {
  const control = host.createShellControl({ caller: 'bridge' })
  const pending = control.call('document_new', { kind: 'svg' })
  const created = await vi.waitFor(() => {
    const tab = workspace.workspace.tabs.find((other) => other.kind === 'svg')
    if (!tab) throw new Error('not yet')
    return tab
  })
  await workspace.mountInPage(created, document.createElement('div'), loader())
  expect(await pending).toEqual({
    ok: true,
    value: { tabId: created.id, kind: 'svg', title: 'untitled_svg' },
  })
})

it("the shell control creates a video, a picture and a sound as Home's cards do", async () => {
  const control = host.createShellControl({ caller: 'bridge' })
  for (const [kind, tabKind, title] of [
    ['video', 'design', 'untitled_movie'],
    ['image', 'image', 'untitled_image'],
    ['audio', 'audio', 'untitled_audio'],
    ['subtitles', 'subtitles', 'untitled_subtitles'],
  ] as const) {
    const before = new Set(workspace.workspace.tabs)
    const pending = control.call('document_new', { kind })
    const created = await vi.waitFor(() => {
      const tab = workspace.workspace.tabs.find((other) => !before.has(other))
      if (!tab) throw new Error('not yet')
      return tab
    })
    expect(created.kind).toBe(tabKind)
    await workspace.mountInPage(created, document.createElement('div'), loader())
    expect(await pending).toEqual({
      ok: true,
      value: { tabId: created.id, kind: tabKind, title },
    })
  }
})

it('the shell control names a new document as a rename of its tab', async () => {
  const rename = vi.fn()
  handle = { rename }
  const first = await mounted()
  const control = host.createShellControl({ caller: 'dock', tabId: first.id })
  const pending = control.call('document_new', { kind: 'code', name: 'test_inventory.py' })
  const created = await vi.waitFor(() => {
    const tab = workspace.workspace.tabs.find((other) => other !== first)
    if (!tab) throw new Error('not yet')
    return tab
  })
  await workspace.mountInPage(created, document.createElement('div'), loader())
  expect(await pending).toEqual({
    ok: true,
    value: { tabId: created.id, kind: 'code', title: 'test_inventory.py' },
  })
  expect(created.renamed).toBe(true)
  // the editor takes the whole name: its extension picks the syntax and the Save name
  expect(rename).toHaveBeenLastCalledWith('test_inventory.py')
  expect(await control.call('document_new', { kind: 'docs', name: 'notes.txt' })).toMatchObject({
    ok: false,
    code: 'invalid',
  })
  expect(workspace.workspace.tabs).toHaveLength(2)
})

it("the shell control reaches an in-page editor's own undo and navigation", async () => {
  const navigateAgentLink = vi.fn()
  handle = { undo: vi.fn(() => true), navigateAgentLink }
  const tab = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  expect(await control.call('undo', { tabId: tab.id })).toEqual({
    ok: true,
    value: { changed: true },
  })
  expect(handle.undo).toHaveBeenCalledTimes(1)
  expect(await control.call('redo', { tabId: tab.id })).toMatchObject({
    ok: false,
    code: 'unsupported',
  })
  expect(await control.call('navigate', { tabId: tab.id, cell: 'Data!B2' })).toEqual({
    ok: true,
    value: { moved: true },
  })
  expect(navigateAgentLink).toHaveBeenCalledWith('sheetnav://Data!B2')
  expect(await control.call('navigate', { tabId: tab.id, page: 2 })).toMatchObject({
    ok: false,
    code: 'unsupported',
  })
})

it("the shell control lists a tab's playback and drives the editor's own transport", async () => {
  // docs/spec/shell.md, Playback control on the tab: what the speaker does, the AI does
  let onPlaying: ((playing: boolean, detail?: object) => void) | undefined
  const playback = vi.fn()
  const tab = workspace.createTab('docs', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_root: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      onPlaying = context.onPlaying
      return { save: vi.fn(), saveFormats: () => formats, dispose: vi.fn(), playback }
    },
  }))
  const control = host.createShellControl({ caller: 'bridge' })
  const listed = async () =>
    (
      (await control.call('tabs_list', {})) as unknown as {
        value: { tabs: { playback?: unknown }[] }
      }
    ).value.tabs[0]!.playback
  expect(await listed()).toBeUndefined()
  onPlaying!(true, { paused: false, position: 2, length: 8, seekable: true })
  expect(await listed()).toEqual({
    playing: true,
    paused: false,
    position: 2,
    length: 8,
    seekable: true,
    controls: true,
  })
  expect(await control.call('tab_playback', { tabId: tab.id, action: 'pause' })).toEqual({
    ok: true,
    value: { action: 'pause' },
  })
  expect(playback).toHaveBeenLastCalledWith({ action: 'pause' })
  await control.call('tab_playback', { tabId: tab.id, action: 'seek', position: 20 })
  // a seek past the length goes to its end
  expect(playback).toHaveBeenLastCalledWith({ action: 'seek', position: 8 })
  // a plain sound (an effect alone) is listed, but not controlled
  onPlaying!(true)
  expect(await listed()).toEqual({ playing: true, paused: false, seekable: false, controls: false })
  expect(await control.call('tab_playback', { tabId: tab.id, action: 'pause' })).toMatchObject({
    ok: false,
    code: 'unsupported',
  })
})

it('the shell control redoes what undo took back and says when nothing is left', async () => {
  let past = 1
  let future = 0
  handle = {
    undo: vi.fn(() => past > 0 && (past--, future++, true)),
    redo: vi.fn(async () => future > 0 && (future--, past++, true)),
  }
  const tab = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  const changed = async (tool: string) => {
    const reply = await control.call(tool, { tabId: tab.id })
    return reply.ok && (reply.value as { changed: boolean }).changed
  }
  expect(await changed('undo')).toBe(true)
  expect(await changed('undo')).toBe(false)
  expect(await changed('redo')).toBe(true)
  expect(await changed('redo')).toBe(false)
  expect(handle.redo).toHaveBeenCalledTimes(2)
})

it("the shell control exports through the editor's own export with progress, as a file or bytes", async () => {
  const exported = {
    id: 'export',
    name: 'Report.pdf',
    bytes: new Uint8Array([37, 80, 68, 70]),
    mimeType: 'application/pdf',
    lastModified: 3,
  }
  handle = {
    exportFormats: () => [{ id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' }],
    exportAs: vi.fn(async (_format, options) => {
      options?.onProgress?.({ done: 1, total: 2 })
      options?.onProgress?.({ done: 2, total: 2 })
      return exported
    }),
  }
  f.files.export.mockResolvedValue('download')
  const tab = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  expect(await control.call('document_export', { tabId: tab.id })).toEqual({
    ok: true,
    value: {
      formats: [
        { id: 'pdf', extensions: ['pdf'], via: 'export' },
        { id: 'md', via: 'convert' },
      ],
    },
  })
  const progress = vi.fn()
  const bytes = await control.call(
    'document_export',
    { tabId: tab.id, format: 'pdf', deliver: 'bytes' },
    { onProgress: progress },
  )
  expect(bytes).toMatchObject({
    ok: true,
    value: { file: { name: 'Report.pdf', mimeType: 'application/pdf', base64: 'JVBERg==' } },
  })
  // reports cross at most four times a second: the first one at once
  expect(progress).toHaveBeenCalledWith({ done: 1, total: 2 })
  // the export dialog's choices reach the editor's export
  await control.call('document_export', {
    tabId: tab.id,
    format: 'pdf',
    deliver: 'bytes',
    options: { bookmarks: false, bitrate: 128 },
  })
  expect(vi.mocked(handle.exportAs!).mock.lastCall![1]).toMatchObject({
    settings: { bookmarks: false, bitrate: 128 },
  })
  expect(
    await control.call('document_export', {
      tabId: tab.id,
      format: 'md',
      options: { quality: 50 },
    }),
  ).toMatchObject({ ok: false, code: 'invalid' })
  // the in-app dock's export goes through the shell's export path
  const dock = host.createShellControl({ caller: 'dock', tabId: tab.id })
  expect(await dock.call('document_export', { format: 'pdf' })).toEqual({
    ok: true,
    value: { exported: true, name: 'Report.pdf' },
  })
  expect(f.files.export).toHaveBeenCalledWith(expect.objectContaining({ name: 'Report.pdf' }))
})

it("the shell control searches templates as Home does, by a name in any language, shown in the UI's", async () => {
  const control = host.createShellControl({ caller: 'bridge' })
  const search = async (query: string) => {
    const reply = await control.call('templates_search', { query, limit: 5 })
    if (!reply.ok) throw new Error(reply.message)
    return (reply.value as { templates: { id: string; name: string; tags: string[] }[] }).templates
  }
  // the French name: none of these words is in the template's id or category
  const english = await search('salon écoute Accra')
  const found = english.find((entry) => entry.id === 'accra-vinyl-listening-astra150')
  expect(found).toMatchObject({ name: 'Accra Highlife Listening Room', category: 'social-post' })
  expect(found!.tags).toContain('vinyl')
  shell.lang = 'fr'
  expect((await search('Accra Highlife Listening Room'))[0]).toMatchObject({
    id: 'accra-vinyl-listening-astra150',
    name: 'Salon d’écoute highlife à Accra',
  })
}, 120_000)

it('the shell control marks a tab saved from delivered bytes and keeps later edits unsaved', async () => {
  const tab = await mounted()
  tab.dirty = true
  tab.copy = { file: { ...source, name: 'recovery' }, rev: 0 }
  const control = host.createShellControl({ caller: 'bridge' })
  const first = (await control.call('document_save', { tabId: tab.id, deliver: 'bytes' })) as {
    ok: true
    value: { file: { name: string }; revision: string }
  }
  expect(first.value.file.name).toBe('Report.docx')
  expect(tab.dirty).toBe(true)
  expect(
    await control.call('document_mark_saved', {
      tabId: tab.id,
      name: 'Final.docx',
      revision: first.value.revision,
    }),
  ).toEqual({ ok: true, value: { saved: true, name: 'Final.docx', dirty: false } })
  expect(f.files.fromFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'Final.docx' }))
  expect(tab).toMatchObject({
    title: 'Final.docx',
    named: true,
    dirty: false,
    saveMethod: 'file-system',
  })
  expect(tab.file).toMatchObject({ id: 'stored-Final.docx', name: 'Final.docx' })
  // the browser cannot write where the outside tool saved: the copy has no file handle
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.autosave.remove).toHaveBeenCalled()
  // an edit after the capture keeps the tab unsaved; the earlier copy leaves the recent list
  const second = (await control.call('document_save', { tabId: tab.id, deliver: 'bytes' })) as {
    ok: true
    value: { revision: string }
  }
  tab.editRev += 1
  expect(
    await control.call('document_mark_saved', {
      tabId: tab.id,
      name: 'Final 2.docx',
      revision: second.value.revision,
    }),
  ).toEqual({ ok: true, value: { saved: true, name: 'Final 2.docx', dirty: true } })
  expect(tab).toMatchObject({ title: 'Final 2.docx', dirty: true })
  expect(f.files.forget).toHaveBeenCalledWith(['stored-Final.docx'])
})

it('the shell control opens bytes in a new background tab and refuses unknown types', async () => {
  const first = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  const pending = control.call('file_open', {
    name: 'Notes.md',
    bytesBase64: btoa('# Hi'),
    activate: false,
  })
  const opened = await vi.waitFor(() => {
    const tab = workspace.workspace.tabs.find((other) => other !== first)
    if (!tab) throw new Error('not yet')
    return tab
  })
  await workspace.mountInPage(opened, document.createElement('div'), loader())
  expect(await pending).toEqual({
    ok: true,
    value: { tabId: opened.id, kind: opened.kind, title: 'Notes.md' },
  })
  expect(workspace.workspace.active).toBe(first.id)
  expect(new TextDecoder().decode(opened.file!.bytes)).toBe('# Hi')
  expect(f.files.fromFile).toHaveBeenCalledTimes(1)
  expect(
    await control.call('file_open', { name: 'Setup.exe', bytesBase64: btoa('MZ\0\0\x90') }),
  ).toMatchObject({ ok: false, code: 'unsupported' })
  expect(f.files.fromFile).toHaveBeenCalledTimes(1)
})

it('the shell control opens a file with another editor of its Open with choices', async () => {
  const first = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  const pending = control.call('file_open', {
    name: 'Notes.md',
    bytesBase64: btoa('# Hi'),
    editor: 'docs',
  })
  const opened = await vi.waitFor(() => {
    const tab = workspace.workspace.tabs.find((other) => other !== first)
    if (!tab) throw new Error('not yet')
    return tab
  })
  await workspace.mountInPage(opened, document.createElement('div'), loader())
  expect(await pending).toMatchObject({ ok: true, value: { kind: 'docs' } })
  // the file's open tab would be reused in its own editor: refused, never a wrong kind
  f.files.get.mockResolvedValueOnce(opened.file as never)
  expect(
    await control.call('file_open', { recentId: opened.file!.id, editor: 'code' }),
  ).toMatchObject({ ok: false, code: 'invalid', message: expect.stringContaining('open in docs') })
  expect(
    await control.call('file_open', { name: 'Notes.md', bytesBase64: btoa('#'), editor: 'sheets' }),
  ).toEqual({
    ok: false,
    code: 'invalid',
    message: 'Notes.md opens with code or docs.',
  })
  expect(
    await control.call('file_open', { name: 'Report.docx', bytesBase64: 'UEs=', editor: 'code' }),
  ).toMatchObject({ ok: false, code: 'invalid', message: 'Report.docx has no Open with choice.' })
})

it('two concurrent opens of one closed file in different editors refuse the second', async () => {
  const first = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  const notes: OfficeFile = { ...source, id: 'notes', name: 'Notes.md', mimeType: 'text/markdown' }
  f.files.get.mockResolvedValue(notes as never)
  const asDocs = control.call('file_open', { recentId: 'notes', editor: 'docs' })
  const asCode = control.call('file_open', { recentId: 'notes', editor: 'code' })
  const opened = await vi.waitFor(() => {
    const tab = workspace.workspace.tabs.find((other) => other !== first)
    if (!tab) throw new Error('not yet')
    return tab
  })
  await workspace.mountInPage(opened, document.createElement('div'), loader())
  const results = await Promise.all([asDocs, asCode])
  expect(results.filter((result) => result.ok)).toHaveLength(1)
  expect(results.find((result) => !result.ok)).toMatchObject({
    code: 'invalid',
    message: expect.stringContaining(`open in ${opened.kind}`),
  })
  expect(workspace.workspace.tabs.filter((tab) => tab.file?.id === 'notes')).toHaveLength(1)
})

it('recent_list answers the whole list while Home still builds it, or what can be read', async () => {
  const control = host.createShellControl({ caller: 'bridge' })
  const listed = (...names: string[]) =>
    names.map((name) => ({ id: name, name, mimeType: '', lastModified: 1, accessedAt: 1, size: 1 }))
  const names = async (reply: ReturnType<typeof control.call>) =>
    ((await reply) as unknown as { value: { files: { name: string }[] } }).value.files.map(
      ({ name }) => name,
    )
  let built!: () => void
  const building = new Promise<void>((resolve) => (built = resolve))
  let readable = true
  f.files.recent.mockImplementation((async (soFar?: (files: unknown[]) => void) => {
    soFar?.(listed('one.txt'))
    await building
    if (!readable) throw new Error('unreadable')
    return listed('one.txt', 'two.txt')
  }) as never)
  const answer = names(control.call('recent_list', {}))
  await vi.waitFor(() => expect(workspace.recent.files).toHaveLength(1))
  built()
  expect(await answer).toEqual(['one.txt', 'two.txt'])
  // a stored file the browser cannot read fails the whole list: the others are answered
  readable = false
  expect(await names(control.call('recent_list', {}))).toEqual(['one.txt'])
  f.files.recent.mockImplementation(async () => [])
})

it("a local agent's own run does not hold its tab against the agent's live tools", async () => {
  handle = { undo: vi.fn(() => true) }
  const tab = await mounted()
  const control = host.createShellControl({ caller: 'bridge' })
  const running = { snapshot: { status: 'running' } }
  // the in-app agent's run holds the tab: an outside client waits (docs/spec/agent-rpc.md)
  tab.agentSession = running as unknown as typeof tab.agentSession
  expect(await control.call('undo', { tabId: tab.id })).toMatchObject({ ok: false, code: 'busy' })
  // a local agent edits through these very tools (docs/spec/ai-acp.md, Runs and Undo)
  tab.agentSession = { ...running, local: true } as unknown as typeof tab.agentSession
  expect(await control.call('undo', { tabId: tab.id })).toEqual({
    ok: true,
    value: { changed: true },
  })
})

it('AI provider keys never cross the bridge: no message the page sends holds a configured key', async () => {
  // browser-bridge.md: the control has no access to settings. Every tool of the real
  // catalog is called over the real page bridge with a remembered key configured.
  const KEY = 'sk-bridge-sentinel-7f3a9c'
  const stored = new Map<string, unknown>()
  f.settings.get.mockImplementation(async (key: string, fallback: unknown) =>
    stored.has(key) ? stored.get(key) : fallback,
  )
  f.settings.set.mockImplementation(async (key: string, value: unknown) => {
    stored.set(key, value)
  })
  const ai = await import('@gladoffice/ai-web/settings')
  await ai.setConfiguration({
    provider: 'openai',
    apiKey: KEY,
    model: 'gpt-test',
    remember: true,
    verified: true,
  })
  expect(JSON.stringify([...stored.values()])).toContain(KEY)
  const tab = await mounted()
  const { createPageBridge } = await import('../src/page-bridge')
  const { parseMessage } = await import('@gladoffice/bridge-protocol')
  const sent: unknown[] = []
  let receive: ((result: ReturnType<typeof parseMessage>) => void) | undefined
  const bridge = createPageBridge({
    transport: {
      kind: 'web',
      send: (message) => void sent.push(structuredClone(message)),
      listen: (receiver) => void (receive = receiver),
    },
    version: '1.0.0',
    controlVersion: 1,
    createControl: () => host.createShellControl({ caller: 'bridge' }),
    ask: async () => true,
    onClients: () => {},
  })
  const deliver = (fields: Record<string, unknown>) => receive!(parseMessage({ v: 1, ...fields }))
  const of = (type: string) => sent.filter((m) => (m as { type?: string }).type === type)
  deliver({ type: 'hello', id: 'h', client: { name: 'outside', version: '1' } })
  await vi.waitFor(() => expect(of('welcome')).toHaveLength(1))
  deliver({ type: 'list_tools', id: 'l' })
  const tools = await vi.waitFor(() => {
    const listed = of('tools')[0] as { tools: { name: string }[] } | undefined
    if (!listed) throw new Error('no tools yet')
    return listed.tools.map((tool) => tool.name)
  })
  expect(tools.length).toBeGreaterThan(10)
  // read tools first, so a closing call cannot hide what the others answer
  const ordered = [
    ...tools.filter((t) => !/close/.test(t)),
    ...tools.filter((t) => /close/.test(t)),
  ]
  for (const [index, name] of ordered.entries())
    deliver({ type: 'call', id: `c${index}`, tool: name, input: { tabId: tab.id } })
  await vi.waitFor(() => expect(of('result')).toHaveLength(tools.length), { timeout: 10_000 })
  bridge.disconnect()
  expect(JSON.stringify(sent)).not.toContain(KEY)
  expect(JSON.stringify(sent)).not.toContain(KEY.slice(-8))
  await ai.forgetConfiguration()
})
