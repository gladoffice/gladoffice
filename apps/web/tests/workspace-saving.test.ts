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
/**
 * Answers the Save's capture with `file`, then the recovery copy an unsaved tab asks for at
 * the save's end (`finish` cleared first, so the copy's request is the one answered)
 */
function answerSave(file: EditorCapture) {
  const save = finish!
  finish = undefined
  save(file)
}
async function answerRecovery() {
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source })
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

it('a delivered copy is asked for as bytes for elsewhere and changes nothing in the tab', async () => {
  // agent-rpc.md, A capture is a copy; the editor leaves the user's open dialog alone
  const saved = vi.fn()
  const tab = await mounted(saved)
  editorContext!.onDirty(true)
  const send = vi.spyOn(tab, 'send')
  const copying = workspace.captureTab(tab, undefined, true)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes: new Uint8Array([4, 5, 6]) })
  expect([...(await copying).bytes]).toEqual([4, 5, 6])
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ type: 'serialize', copy: true }))
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'saved' }))
  expect(saved).not.toHaveBeenCalled()
  expect(tab).toMatchObject({ title: 'Report.docx', dirty: true, file: source })
  expect(f.files.save).not.toHaveBeenCalled()
})

it('the editor gets the saved file after a capture that timed out answered late', async () => {
  // Codex r8: the shell gave up on a capture; its late answer replaced what the host keeps,
  // so the saved file carries its bytes
  const saved = vi.fn()
  const tab = await mounted(saved)
  const send = vi.spyOn(tab, 'send')
  vi.useFakeTimers()
  const later = workspace.captureTab(tab).catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(0)
  expect(finish).toBeDefined()
  await vi.advanceTimersByTimeAsync(120_001)
  expect(await later).toBeInstanceOf(Error)
  const late = finish!
  vi.useRealTimers()
  finish = undefined
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes: new Uint8Array([4, 5, 6]) })
  // the late answer arrives after the Save's capture, before the shell's `saved`
  late({ ...source, bytes: new Uint8Array([7]) })
  expect(await saving).toBe(true)
  expect(saved).toHaveBeenCalledOnce()
  expect([...saved.mock.calls[0]![0].bytes]).toEqual([4, 5, 6])
  // Codex r13 P2: nothing names the late capture, so its host lets it go at once
  const asked = send.mock.calls.map(([m]) => m).filter((m) => m.type === 'serialize')
  expect(send).toHaveBeenCalledWith({
    type: 'release-capture',
    capture: (asked[0] as { requestId: string }).requestId,
  })
})

it('an edit during a Save keeps the tab unsaved', async () => {
  // the user edits while the old recovery copy is being removed, the save's last await
  const tab = await mounted(vi.fn())
  editorContext!.onDirty(true)
  tab.recoveryFile = { ...source, id: 'recovery' }
  let removed!: () => void
  f.autosave.remove.mockImplementationOnce(() => new Promise<void>((done) => (removed = done)))
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, bytes: new Uint8Array([4]) })
  await vi.waitFor(() => expect(removed).toBeDefined())
  editorContext!.onDirty(true)
  finish = undefined
  removed()
  expect(await saving).toBe(true)
  expect(tab.dirty).toBe(true)
  // the edit is copied for recovery again
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source })
})

it("the tab is unsaved while its editor's counter is not the saved capture's", async () => {
  // agent-rpc.md, One save contract: the editor's counter, not its clean/dirty turns
  const saved = vi.fn()
  const tab = await mounted(saved)
  editorContext!.onDirty(true, 1)
  const first = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  finish!({ ...source, revision: 1 })
  expect(await first).toBe(true)
  expect(tab.dirty).toBe(false)
  expect(saved.mock.calls[0]![1]).toBe(1)
  // the capture's counter never reaches the stored file
  expect(tab.file).not.toHaveProperty('revision')

  // a change reported while the next save writes, still dirty all along
  editorContext!.onDirty(true, 2)
  finish = undefined
  const second = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  editorContext!.onDirty(true, 3)
  answerSave({ ...source, revision: 2 })
  expect(await second).toBe(true)
  expect(tab.dirty).toBe(true)
  expect(saved.mock.calls[1]![1]).toBe(2)
  await answerRecovery()
})

it('a Save As written to disk whose storage failed keeps the tab unsaved on its file', async () => {
  // Codex r10 P1.6: the platform wrote B, then IndexedDB refused the stored copy and the
  // handle went back to A's; the tab keeps A, unsaved, and asks for Save As next time
  const saved = vi.fn()
  const tab = await mounted(saved)
  editorContext!.onDirty(true)
  const { SavePersistenceError } = await import('@gladoffice/platform')
  const written: OfficeFile = { ...source, name: 'B.docx' }
  f.files.save.mockImplementationOnce(async () => {
    throw new SavePersistenceError(
      { file: written, method: 'file-system', persistedLocally: false },
      new DOMException('full', 'QuotaExceededError'),
    )
  })
  tab.recoveryFile = { ...source, id: 'recovery' }
  const saving = workspace.saveTab(tab, true)
  await vi.waitFor(() => expect(finish).toBeDefined())
  answerSave({ ...source })
  expect(await saving).toBe(false)
  expect(tab).toMatchObject({ title: 'Report.docx', dirty: true, asksWhere: true })
  expect(tab.file).toMatchObject({ id: 'report', name: 'Report.docx' })
  expect(saved).not.toHaveBeenCalled()
  expect(f.autosave.remove).not.toHaveBeenCalled()
  const notices = f.notify.mock.calls.map(([message]) =>
    typeof message === 'function' ? message() : message,
  )
  expect(notices).toContain('savedButNoRecovery')
  await answerRecovery()
})

it('a download whose storage failed keeps the tab unsaved', async () => {
  // Codex r10 P1.5: a download is never confirmed written, and its stored copy failed
  const saved = vi.fn()
  const tab = await mounted(saved)
  editorContext!.onDirty(true)
  tab.recoveryFile = { ...source, id: 'recovery' }
  const { SavePersistenceError } = await import('@gladoffice/platform')
  f.files.save.mockImplementationOnce(async () => {
    throw new SavePersistenceError(
      { file: source, method: 'download', persistedLocally: false },
      new DOMException('full', 'QuotaExceededError'),
    )
  })
  const saving = workspace.saveTab(tab)
  await vi.waitFor(() => expect(finish).toBeDefined())
  answerSave({ ...source })
  expect(await saving).toBe(false)
  expect(tab.dirty).toBe(true)
  expect(saved).not.toHaveBeenCalled()
  expect(f.autosave.remove).not.toHaveBeenCalled()
  expect(tab.recoveryFile).toMatchObject({ id: 'recovery' })
  await answerRecovery()
})

it('a second Save of a linked tab while the first starts does nothing', async () => {
  // Codex r9 P2.4: both calls came before the linked-tabs module loaded
  const host = await mounted()
  const tab = workspace.createTab('docs', { ...source, id: 'part', name: 'Part.docx' })
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save: () => new Promise((resolve) => (finish = resolve)),
      dispose: vi.fn(),
    }),
  }))
  tab.link = { hostId: host.id, linkId: 'l1', label: 'Part' }
  const send = vi.spyOn(tab, 'send')
  const hostSend = vi.spyOn(host, 'send')
  const first = workspace.saveTab(tab)
  expect(tab.saveRunning).toBe(true)
  expect(await workspace.saveTab(tab)).toBe(false)
  await vi.waitFor(() => expect(finish).toBeDefined())
  expect(send.mock.calls.filter(([message]) => message.type === 'serialize')).toHaveLength(1)
  finish!({ ...source })
  // the host closes while it writes the part: the first save ends there
  await vi.waitFor(() =>
    expect(hostSend).toHaveBeenCalledWith(expect.objectContaining({ type: 'linked-save' })),
  )
  host.dirty = false
  await workspace.closeTab(host)
  expect(await first).toBe(false)
})
