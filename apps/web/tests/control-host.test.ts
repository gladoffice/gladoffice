// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The workspace control over the real shell workspace (docs/spec/agent-rpc.md,
// Workspace control): saving, closing, creating and the editor's own history.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorHandle, EditorSaveOptions, OfficeFile, SaveFormat } from '@gladoffice/platform'

const f = vi.hoisted(() => ({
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
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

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
    saveAs: true,
    extensions: ['md'],
  })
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

it('the shell control marks a tab saved from delivered bytes and keeps later edits unsaved', async () => {
  const tab = await mounted()
  tab.dirty = true
  tab.recoveryFile = { ...source, name: 'recovery' }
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
  tab.dirty = true
  tab.generation += 1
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
    await control.call('file_open', { name: 'Setup.exe', bytesBase64: btoa('MZ') }),
  ).toMatchObject({ ok: false, code: 'unsupported' })
  expect(f.files.fromFile).toHaveBeenCalledTimes(1)
})
