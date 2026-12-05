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
/** the mounted editor's context: its onDirty reports an edit to the shell */
let editorContext: EditorContext | undefined
async function mounted(saved?: EditorHandle['saved']) {
  const tab = workspace.createTab('docs', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      editorContext = context
      return {
        save: () => new Promise((resolve) => (finish = resolve)),
        dispose: vi.fn(),
        ...(saved ? { saved } : {}),
      }
    },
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

/** An outside tool's capture of the tab in its own format, answered with `bytes`. */
async function outsideCapture(tab: Tab, bytes: Uint8Array) {
  finish = undefined
  const capturing = workspace.captureForOutside(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes })
  return capturing
}
/** The tool wrote the capture as B.docx and reports it (`document_mark_saved`). */
function markOutside(tab: Tab, taken: Awaited<ReturnType<typeof outsideCapture>>) {
  const stored: OfficeFile = {
    ...source,
    id: 'outside',
    name: 'B.docx',
    bytes: taken.file.bytes.slice(),
  }
  f.files.fromFile.mockResolvedValueOnce(stored)
  return workspace.markTabSaved(tab, taken.file, taken.token, taken.revision)
}
type Tab = Awaited<ReturnType<typeof mounted>>

it("an outside tool's save of a capture hands the editor that capture's own bytes", async () => {
  // agent-rpc.md, document_mark_saved: the editor marks saved the revision it captured,
  // never the one it has when the tool reports the write
  const saved = vi.fn()
  const tab = await mounted(saved)
  const send = vi.spyOn(tab, 'send')
  const bytes = new Uint8Array([4, 5, 6])
  const taken = await outsideCapture(tab, bytes)
  // bytes for elsewhere: the editor leaves the user's open dialog alone (image-editor.md, Busy)
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'serialize', copy: true }))
  expect(await markOutside(tab, taken)).toBeUndefined()
  expect(saved).toHaveBeenCalledOnce()
  expect(saved.mock.calls[0]![0]).toMatchObject({ id: 'outside' })
  expect(saved.mock.calls[0]![0].bytes).toBe(bytes)
  expect(saved.mock.calls[0]![1]).toBe(taken.token)
})

it('the editor learns an outside save after a later capture of the same bytes', async () => {
  // Codex r7 and r8: a Duplicate or an export between the tool's capture and its mark, even
  // one that answers with the very same array (a clean picture's original bytes)
  const saved = vi.fn()
  const tab = await mounted(saved)
  const bytes = new Uint8Array([4, 5, 6])
  const taken = await outsideCapture(tab, bytes)
  finish = undefined
  const later = workspace.captureTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes })
  await later
  expect(await markOutside(tab, taken)).toBeUndefined()
  expect(saved).toHaveBeenCalledOnce()
  expect(saved.mock.calls[0]![0]).toMatchObject({ id: 'outside', name: 'B.docx' })
  expect([...saved.mock.calls[0]![0].bytes]).toEqual([4, 5, 6])
  expect(saved.mock.calls[0]![1]).toBe(taken.token)
})

it('the editor learns an outside save after a capture that timed out answers late', async () => {
  // Codex r8: the shell gave up on a capture; its late answer replaced what the host keeps
  const saved = vi.fn()
  const tab = await mounted(saved)
  const taken = await outsideCapture(tab, new Uint8Array([4, 5, 6]))
  finish = undefined
  vi.useFakeTimers()
  const later = workspace.captureTab(tab).catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(0)
  expect(finish).toBeDefined()
  await vi.advanceTimersByTimeAsync(120_001)
  expect(await later).toBeInstanceOf(Error)
  finish!({ ...source, bytes: new Uint8Array([7]) })
  await vi.advanceTimersByTimeAsync(0)
  vi.useRealTimers()
  expect(await markOutside(tab, taken)).toBeUndefined()
  expect(saved).toHaveBeenCalledOnce()
  expect(saved.mock.calls[0]![0]).toMatchObject({ id: 'outside' })
  expect([...saved.mock.calls[0]![0].bytes]).toEqual([4, 5, 6])
})

it('document_mark_saved is refused after a user Save since the capture', async () => {
  // Codex r8: the user's Save landed between the tool's capture and its mark; the tab's file
  // stays the one the user saved, and nothing is guessed
  const saved = vi.fn()
  const tab = await mounted(saved)
  const bytes = new Uint8Array([4, 5, 6])
  const taken = await outsideCapture(tab, bytes)
  finish = undefined
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes })
  expect(await saving).toBe(true)
  expect(await markOutside(tab, taken)).toBe('stale')
  expect(tab.file?.id).toBe('report')
  expect(saved).toHaveBeenCalledOnce()
  expect(saved.mock.calls[0]![0]).toMatchObject({ id: 'report' })
})

it('an edit during document_mark_saved keeps the tab unsaved', async () => {
  // Codex r8: the user paints while the old recovery copy is being removed
  const tab = await mounted(vi.fn())
  editorContext!.onDirty(true)
  tab.recoveryFile = { ...source, id: 'recovery' }
  const taken = await outsideCapture(tab, new Uint8Array([4, 5, 6]))
  let removed!: () => void
  f.autosave.remove.mockImplementationOnce(() => new Promise<void>((done) => (removed = done)))
  const marking = markOutside(tab, taken)
  await vi.waitFor(() => expect(removed).toBeDefined())
  editorContext!.onDirty(true)
  finish = undefined
  removed()
  expect(await marking).toBeUndefined()
  expect(tab.file?.id).toBe('outside')
  expect(tab.dirty).toBe(true)
  // the edit is copied for recovery again
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source })
})

it('Save after an outside save never writes the file the tab opened', async () => {
  // Codex r7 and r8: an editor still naming the first file in its capture cannot send the
  // next Save there; the tab's file is the shell's
  const tab = await mounted(vi.fn())
  const taken = await outsideCapture(tab, new Uint8Array([4, 5, 6]))
  expect(await markOutside(tab, taken)).toBeUndefined()
  editorContext!.onDirty(true)
  finish = undefined
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes: new Uint8Array([8]) })
  expect(await saving).toBe(true)
  expect(f.files.save.mock.calls.at(-1)![0]).toMatchObject({ id: 'outside' })
})

it('an outside mark of bytes this shell did not capture is refused', async () => {
  const tab = await mounted(vi.fn())
  const send = vi.spyOn(tab, 'send')
  const stored: OfficeFile = { ...source, id: 'outside', bytes: new Uint8Array([9]) }
  expect(await workspace.markTabSaved(tab, stored, 'unknown', tab.generation)).toBe('stale')
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'saved' }))
  expect(tab.file?.id).toBe('report')
})
