// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A viewer's tab in the shell (docs/spec/viewers.md, The viewer frame and Shell): Save As
// converts without leaving the original, no recovery copies, no new document, and choosing
// a viewer asks for a file of its formats.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(async () => undefined),
    list: vi.fn(async () => []),
  },
  files: {
    open: vi.fn(async (): Promise<OfficeFile[]> => []),
    save: vi.fn(async (file: OfficeFile) => ({ ...file, id: `saved-${file.name}` })),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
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
  askConfirm: vi.fn(async () => false),
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: { viewers: false } }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, values?: Record<string, string>) =>
    values ? `${key} ${Object.values(values).join(' ')}` : key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

/** the save's phase reports to the tab (docs/spec/shell.md, Saving shows on the tab) */
const phases = {
  onPick: expect.any(Function),
  onWrite: expect.any(Function),
  // the file as the tab read it (docs/spec/shell.md, A file changed on disk)
  base: expect.any(Uint8Array),
}
let workspace: typeof import('../src/lib/workspace.svelte')
const formats: SaveFormat[] = [
  { id: 'epub', extensions: ['epub'], mimeType: 'application/epub+zip' },
  { id: 'azw3', extensions: ['azw3'], mimeType: 'application/vnd.amazon.ebook' },
]
const book: OfficeFile = {
  id: 'moby',
  name: 'Moby Dick.mobi',
  bytes: new Uint8Array([1, 2, 3]),
  mimeType: 'application/x-mobipocket-ebook',
  lastModified: 1,
}
let contexts: EditorContext[]
const save = vi.fn(async (options?: { format?: string }): Promise<EditorCapture> =>
  options?.format
    ? {
        ...book,
        name: `Moby Dick.${options.format}`,
        mimeType: options.format,
        bytes: new Uint8Array([9]),
      }
    : book,
)
async function mounted(file = book) {
  const tab = workspace.createTab('ebook', file)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      contexts.push(context)
      return { save, saveFormats: () => formats, dispose: vi.fn() }
    },
  }))
  expect(tab.mounted).toBe(true)
  return tab
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  contexts = []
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

it('closing a tab while its editor mounts tells the editor, whose refusal is no failure', async () => {
  const tab = workspace.createTab('ebook', book)
  let mounting = () => {}
  const started = new Promise<void>((resolve) => (mounting = resolve))
  const opening = workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: (_container: HTMLElement, { closed }: EditorContext) =>
      new Promise<EditorHandle>((_, reject) => {
        closed!.addEventListener('abort', () => reject(closed!.reason))
        mounting()
      }),
  }))
  await started
  await workspace.closeTab(tab)
  await opening
  expect(tab.failure).toBeUndefined()
  expect(tab.mounted).toBe(false)
})

it("a viewer's Save As keeps the tab on the original file", async () => {
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ format: 'azw3' }))
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Moby Dick.azw3' }),
    { ...phases, saveAs: true, extensions: ['azw3'], startFrom: 'moby' },
  )
  // the shell says where it went; the tab stays on the book it opened
  expect(f.notify).toHaveBeenCalledWith('savedName Moby Dick.azw3')
  await Promise.resolve()
  expect(workspace.workspace.tabs).toEqual([tab])
  expect(tab.file).toMatchObject({ id: 'moby', name: 'Moby Dick.mobi' })
  expect(tab.title).toBe('Moby Dick.mobi')
  expect(tab.dirty).toBe(false)
  // Save (Ctrl+S) in a viewer is Save As: it always asks for the type, even in its own format;
  // called as the shortcut calls it (shell-keys.test: Ctrl+S saves the active tab)
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, false)).toBe(true)
  expect(f.askSaveFormat).toHaveBeenCalledTimes(2)
  expect(f.files.save).toHaveBeenLastCalledWith(expect.anything(), {
    ...phases,
    saveAs: true,
    extensions: ['epub'],
    startFrom: 'moby',
  })
  expect(tab.file?.id).toBe('moby')
})

it('a save picker that aborts at once falls back to a download and says so', async () => {
  // a viewer's Save As (Video, Audio's conversions…): the platform downloaded the file
  // because the browser's save dialog never opened (docs/spec/shell.md, Saving)
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  f.files.lastSaveResult.mockReturnValueOnce({ method: 'download', pickerFailed: true })
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('pickerFailedDownload Moby Dick.azw3')
})

it('a viewer keeps no recovery copy and makes no new document', async () => {
  vi.useFakeTimers()
  // an entry opened from an archive exists nowhere else, yet a viewer has nothing to recover
  const tab = await mounted({ ...book, id: 'from-archive' })
  await vi.advanceTimersByTimeAsync(5000)
  await workspace.autosave(tab)
  expect(f.autosave.put).not.toHaveBeenCalled()
  // File › New in a viewer (its menu has none) and the New key make nothing
  await workspace.fileMenuNew(tab, false)
  expect(workspace.workspace.tabs).toEqual([tab])
  // an entry no editor opens never becomes a tab of the viewer that held it
  contexts[0]!.openNew!({ ...book, id: 'entry', name: 'setup.bin', mimeType: '' })
  expect(workspace.workspace.tabs).toEqual([tab])
  // a book inside it opens in its own viewer, never unsaved
  contexts[0]!.openNew!({ ...book, id: 'entry-2', name: 'Inside.epub' })
  expect(workspace.workspace.tabs.at(-1)).toMatchObject({ kind: 'ebook', dirty: false })
  // the shell tells a viewer what it can open, by name and type only
  expect(contexts[0]!.canOpen!('notes.md')).toBe(true)
  expect(contexts[0]!.canOpen!('setup.bin', 'application/octet-stream')).toBe(false)
  expect(contexts[0]!.canOpen!('README', 'text/plain')).toBe(true)
})

it('the hex viewer saves its edits into the file and keeps a recovery copy', async () => {
  const opened = { ...book, id: 'raw', name: 'raw.bin' }
  const tab = workspace.createTab('hex', opened)
  let context!: EditorContext
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, given: EditorContext): Promise<EditorHandle> => {
      context = given
      return {
        save: async () => ({ ...opened, bytes: new Uint8Array([1, 2, 9]), rev: 1 }),
        saveFormats: () => [],
        dispose: vi.fn(),
      }
    },
  }))
  expect(tab.dirty).toBe(false)
  context.onEdit!(1)
  expect(tab.dirty).toBe(true)
  await workspace.autosave(tab)
  expect(f.autosave.put).toHaveBeenCalledTimes(1)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  const [saved] = f.files.save.mock.calls[0]!
  expect(saved).toMatchObject({ id: 'raw', name: 'raw.bin' })
  expect([...saved.bytes]).toEqual([1, 2, 9])
  expect(tab.dirty).toBe(false)
})

it('choosing a viewer asks for a file of its formats; cancelling leaves things as they were', async () => {
  f.files.open.mockRejectedValueOnce(new DOMException('canceled', 'AbortError'))
  await workspace.openFilesIn('font')
  expect(f.files.open).toHaveBeenCalledWith({
    accept: ['.ttf', '.otf', '.woff', '.woff2', '.ttc', '.otc'],
    multiple: true,
  })
  expect(workspace.workspace.tabs).toEqual([])
  expect(f.notify).not.toHaveBeenCalled()
  // a video chosen on the page opens in the Video viewer, even where Audio was remembered
  localStorage.setItem('gladoffice.shell.openWith:video', 'audio')
  const clip: OfficeFile = { ...book, id: 'clip', name: 'clip.mp4', mimeType: 'video/mp4' }
  f.files.open.mockResolvedValueOnce([clip])
  await workspace.openFilesIn('video')
  expect(workspace.workspace.tabs.map((tab) => [tab.kind, tab.file?.id])).toEqual([
    ['video', 'clip'],
  ])
})

it('choosing DjVu & XPS or Calendar & Contacts asks for their formats and opens the file there', async () => {
  const report: OfficeFile = {
    ...book,
    id: 'report',
    name: 'report.xps',
    mimeType: 'application/vnd.ms-xpsdocument',
  }
  f.files.open.mockResolvedValueOnce([report])
  await workspace.openFilesIn('paged')
  expect(f.files.open).toHaveBeenLastCalledWith({
    accept: ['.djvu', '.djv', '.xps', '.oxps'],
    multiple: true,
  })
  const people: OfficeFile = { ...book, id: 'people', name: 'people.vcf', mimeType: 'text/vcard' }
  f.files.open.mockResolvedValueOnce([people])
  await workspace.openFilesIn('calendar')
  expect(f.files.open).toHaveBeenLastCalledWith({ accept: ['.ics', '.vcf'], multiple: true })
  expect(workspace.workspace.tabs.map((tab) => [tab.kind, tab.file?.id])).toEqual([
    ['paged', 'report'],
    ['calendar', 'people'],
  ])
})

it('choosing Hex asks for any file and opens it as hex whatever its type', async () => {
  // a PNG and a text file: Image and Code & Text would open them, the choice was hex
  const png: OfficeFile = { ...book, id: 'png', name: 'shot.png', mimeType: 'image/png' }
  const notes: OfficeFile = { ...book, id: 'notes', name: 'notes.txt', mimeType: 'text/plain' }
  f.files.open.mockResolvedValueOnce([png, notes])
  await workspace.openFilesIn('hex')
  expect(f.files.open).toHaveBeenCalledWith({ accept: [], multiple: true })
  expect(workspace.workspace.tabs.map((tab) => [tab.kind, tab.file?.id])).toEqual([
    ['hex', 'png'],
    ['hex', 'notes'],
  ])
  // the viewer is told the user chose it, so it says nothing of a format it cannot open
  expect(workspace.workspace.tabs.every((tab) => tab.chosen)).toBe(true)
})

it("a viewer's new link asks for a file of its formats and makes no document", async () => {
  const { openNewLink } = await import('../src/lib/new-link.svelte')
  f.files.open.mockRejectedValueOnce(new DOMException('canceled', 'AbortError'))
  history.replaceState(null, '', '#/new/notebook')
  await openNewLink({ category: 'notebook' })
  expect(f.files.open).toHaveBeenCalledWith({ accept: ['.ipynb'], multiple: true })
  expect(workspace.workspace.tabs).toEqual([])
  expect(workspace.workspace.active).toBe('home')
  expect(location.hash).toBe('#/home')
})
