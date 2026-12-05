// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Saving shows on the tab (docs/spec/shell.md, Tabs › Saving shows on the tab): a save
// that runs longer than 1 s tells the editor, which shows "Saving…" until it ends.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorCapture, EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'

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
    fromFile: vi.fn(),
  },
  askSaveFormat: vi.fn(),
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
const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/docx',
  lastModified: 1,
}
let finish: ((file: EditorCapture) => void) | undefined
async function mounted(saved?: EditorHandle['saved']) {
  const tab = workspace.createTab('docs', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: () => new Promise((resolve) => (finish = resolve)),
      dispose: vi.fn(),
      ...(saved ? { saved } : {}),
    }),
  }))
  expect(tab.mounted).toBe(true)
  return tab
}
/** the saving messages the tab sent its editor, in order */
function savingMessages(send: { mock: { calls: unknown[][] } }) {
  return send.mock.calls
    .map(([message]) => message as { type: string })
    .filter((message) => message.type === 'saving' || message.type === 'saved')
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  finish = undefined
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

it('a save longer than 1 s shows Saving in the editor until it ends', async () => {
  const tab = await mounted()
  const send = vi.spyOn(tab, 'send')
  vi.useFakeTimers()
  const start = Date.now()
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  expect(tab.saving).toBe(true)
  // the fake clock: 900 ms after the save began
  await vi.advanceTimersByTimeAsync(start + 900 - Date.now())
  // under a second: the tab's ring alone
  expect(savingMessages(send)).toEqual([])
  await vi.advanceTimersByTimeAsync(200)
  expect(savingMessages(send)).toEqual([{ type: 'saving', status: 'statusSaving' }])
  finish!({ ...source })
  expect(await saving).toBe(true)
  expect(tab.saving).toBe(false)
  // the editor adopts the saved file first, then its status line lets "Saving…" go
  expect(savingMessages(send)).toEqual([
    { type: 'saving', status: 'statusSaving' },
    expect.objectContaining({ type: 'saved' }),
    { type: 'saving' },
  ])
})

it('a save under 1 s sends the editor no saving status', async () => {
  const tab = await mounted()
  const send = vi.spyOn(tab, 'send')
  vi.useFakeTimers()
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source })
  expect(await saving).toBe(true)
  await vi.advanceTimersByTimeAsync(2000)
  expect(savingMessages(send)).toEqual([expect.objectContaining({ type: 'saved' })])
})

it('a second save is refused while the save type or the file picker is open', async () => {
  const tab = await mounted()
  tab.saveFormats = [
    { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
    { id: 'md', extensions: ['md'], mimeType: 'text/markdown' },
  ]
  let chooseType!: (format: unknown) => void
  f.askSaveFormat.mockImplementationOnce(() => new Promise((resolve) => (chooseType = resolve)))
  let pick!: () => void
  f.files.save.mockImplementationOnce(
    async (file: unknown, options?: { onPick?(): void; onWrite?(): void }) => {
      options?.onPick?.()
      await new Promise<void>((resolve) => (pick = resolve))
      options?.onWrite?.()
      return file
    },
  )
  const first = workspace.saveTab(tab, true)
  await vi.waitFor(() => expect(f.askSaveFormat).toHaveBeenCalledOnce())
  // the type dialog is open: no ring, but a save is running
  expect(tab.saving).toBe(false)
  expect(await workspace.saveTab(tab)).toBe(false)
  await workspace.closeTab(tab)
  expect(workspace.workspace.tabs).toContain(tab)
  chooseType(tab.saveFormats[0])
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source })
  await vi.waitFor(() => expect(pick).toBeDefined())
  // the file picker is open
  expect(tab.saving).toBe(false)
  expect(await workspace.saveTab(tab, true)).toBe(false)
  await workspace.closeTab(tab)
  expect(workspace.workspace.tabs).toContain(tab)
  pick()
  expect(await first).toBe(true)
  expect(f.askSaveFormat).toHaveBeenCalledOnce()
  expect(f.files.save).toHaveBeenCalledOnce()
})

/** a platform save that writes a copy under a new name, as the browser's does */
const writesCopy = (file: unknown) => {
  const written = file as OfficeFile
  return Promise.resolve({ ...written, name: 'Saved.docx', bytes: written.bytes.slice() })
}

it("a Save's saved message names the capture instead of sending its bytes", async () => {
  // docs/spec/quality.md, Saves and opens off the page: the editor's host keeps the bytes
  const tab = await mounted()
  const send = vi.spyOn(tab, 'send')
  f.files.save.mockImplementationOnce(writesCopy)
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes: new Uint8Array([1, 2, 3]) })
  expect(await saving).toBe(true)
  const saved = send.mock.calls.map(([message]) => message).find((m) => m.type === 'saved')
  expect(saved).toEqual({
    type: 'saved',
    file: { id: 'report', name: 'Saved.docx', mimeType: 'application/docx', lastModified: 1 },
    capture: expect.any(String),
    clean: true,
  })
})

it('an editor in the shell page gets its own captured bytes with the saved file', async () => {
  const saved = vi.fn()
  const tab = await mounted(saved)
  f.files.save.mockImplementationOnce(writesCopy)
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  const bytes = new Uint8Array([1, 2, 3])
  finish!({ ...source, bytes })
  expect(await saving).toBe(true)
  expect(saved).toHaveBeenCalledOnce()
  expect(saved.mock.calls[0]![0]).toMatchObject({ id: 'report', name: 'Saved.docx' })
  expect(saved.mock.calls[0]![0].bytes).toBe(bytes)
})

it("the shell clears a tab's unsaved state only for the editor's latest counter", async () => {
  // docs/spec/agent-rpc.md, One save contract: `saved` hands the editor the counter its
  // capture held, and a capture behind the editor's last reported counter leaves the tab unsaved
  let context: EditorContext | undefined
  const saved = vi.fn()
  const tab = workspace.createTab('docs', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_target: HTMLElement, ctx: EditorContext): Promise<EditorHandle> => {
      context = ctx
      return {
        // a recovery copy (the tab stays unsaved after the first save) answers at once
        save: (options) =>
          options?.background
            ? Promise.resolve({ ...source })
            : new Promise((resolve) => (finish = resolve)),
        dispose: vi.fn(),
        saved,
      }
    },
  }))
  context!.onDirty(true, 2)
  expect(tab.editorRevision).toBe(2)
  let saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, revision: 1 } as EditorCapture)
  expect(await saving).toBe(true)
  expect(tab.dirty).toBe(true)
  expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'report' }), 1)
  finish = undefined
  saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, revision: 2 } as EditorCapture)
  expect(await saving).toBe(true)
  expect(tab.dirty).toBe(false)
  expect(saved).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'report' }), 2)
})

it("an outside tool's save of a capture hands the editor that capture's own bytes", async () => {
  // agent-rpc.md, Workspace control: the editor marks saved the revision it captured,
  // never the one it has when the tool reports the write
  const saved = vi.fn()
  const tab = await mounted(saved)
  const send = vi.spyOn(tab, 'send')
  const capturing = workspace.captureTab(tab, undefined, true)
  await vi.waitFor(() => expect(finish).toBeDefined())
  // bytes for elsewhere: the editor leaves the user's open dialog alone (image-editor.md, Busy)
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'serialize', copy: true }))
  const bytes = new Uint8Array([4, 5, 6])
  finish!({ ...source, bytes })
  const captured = await capturing
  const stored: OfficeFile = { ...source, id: 'outside', bytes: bytes.slice() }
  f.files.fromFile.mockResolvedValueOnce(stored)
  await workspace.markTabSaved(tab, captured, tab.generation)
  expect(saved).toHaveBeenCalledOnce()
  expect(saved.mock.calls[0]![0]).toMatchObject({ id: 'outside' })
  expect(saved.mock.calls[0]![0].bytes).toBe(bytes)
})

it("an outside tool's save still sends its bytes", async () => {
  const tab = await mounted()
  const send = vi.spyOn(tab, 'send')
  const stored: OfficeFile = { ...source, id: 'outside', bytes: new Uint8Array([9]) }
  f.files.fromFile.mockResolvedValueOnce(stored)
  await workspace.markTabSaved(tab, stored, tab.generation)
  expect(send).toHaveBeenCalledWith({ type: 'saved', file: stored, clean: true })
})
