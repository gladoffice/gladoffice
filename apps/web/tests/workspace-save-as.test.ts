// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Save As › Save as type in the shell (docs/spec/shell.md): the type is chosen before
// the editor serializes, travels in the capture and restricts the picker; a save in another
// format writes a copy, or is adopted by a tab with no file of its own (Save state).
import { zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorCapture,
  EditorContext,
  EditorKind,
  EditorHandle,
  EditorSaveOptions,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'

const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async (_copy: unknown) => {}),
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
  },
  askSaveFormat: vi.fn(),
  askConfirm: vi.fn(),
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
  askConfirm: f.askConfirm,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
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
  { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
  { id: 'md', extensions: ['md', 'markdown'], mimeType: 'text/markdown', notice: 'lossy' },
]
const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/docx',
  lastModified: 1,
}
let save: ReturnType<typeof vi.fn<(options?: EditorSaveOptions) => Promise<EditorCapture>>>
let contexts: EditorContext[]
function loader() {
  return async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      contexts.push(context)
      return { save, saveFormats: () => formats, dispose: vi.fn() }
    },
  })
}
async function mounted(file: OfficeFile | null = source, kind: EditorKind = 'docs') {
  const tab = workspace.createTab(kind, file ?? undefined)
  await workspace.mountInPage(tab, document.createElement('div'), loader())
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
  save = vi.fn(async (options?: EditorSaveOptions) => {
    const format = options?.format ?? 'docx'
    return {
      ...source,
      name: `Report.${format}`,
      mimeType: format,
      bytes: Uint8Array.from(new TextEncoder().encode(format)),
    }
  })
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

it('an editor format list reaches the tab once mounted', async () => {
  const tab = await mounted()
  expect(tab.saveFormats).toEqual(formats)
})

// a tab with its own file writes another format as a copy (owner decision, 2026-12-05)
it('a cross-format Save As writes a copy and the tab stays on its own file', async () => {
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.askSaveFormat).toHaveBeenCalledWith(
    'Report.docx',
    formats,
    formats[0],
    'docs',
    undefined,
    'docs',
  )
  expect(save).toHaveBeenCalledExactlyOnceWith({
    background: false,
    format: 'md',
    copy: true,
    onProgress: expect.any(Function),
  })
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Report.md', id: expect.not.stringMatching(/^report$/) }),
    { ...phases, saveAs: true, extensions: ['md', 'markdown'], startFrom: source.id },
  )
  expect(workspace.workspace.tabs).toContain(tab)
  expect(tab.file?.id).toBe(source.id)
  expect(tab.file?.name).toBe('Report.docx')
  expect(tab.title).toBe('Report.docx')
})

it('a never-saved document’s cross-format Save As reopens the tab on the saved file', async () => {
  const tab = await mounted(null)
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Report.md' }),
    { ...phases, base: undefined, saveAs: true, extensions: ['md', 'markdown'] },
  )
  await vi.waitFor(() => expect(workspace.workspace.tabs.includes(tab)).toBe(false))
  const reopened = workspace.workspace.tabs.find((other) => other.file?.name === 'Report.md')!
  expect(reopened.kind).toBe('docs')
  expect(reopened.title).toBe('Report.md')
  expect(reopened.dirty).toBe(false)
  expect(workspace.workspace.active).toBe(reopened.id)
})

it('a file opened as a new copy in another format is not the tab’s own: its cross-format Save As reopens the tab', async () => {
  // Sheets edits an .xlsb as a new .xlsx copy; the .xlsb is never written
  const binary: OfficeFile = { ...source, id: 'binary', name: 'Report.xlsb', mimeType: '' }
  const tab = workspace.createTab('docs', binary)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      context.onTitle('Report.docx')
      context.onOpenedAsCopy?.()
      return { save, saveFormats: () => formats, dispose: vi.fn() }
    },
  }))
  expect(tab.file).toBeUndefined()
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(save).toHaveBeenCalledWith(expect.not.objectContaining({ copy: true }))
  await vi.waitFor(() => expect(workspace.workspace.tabs.includes(tab)).toBe(false))
  expect(workspace.workspace.tabs.some((other) => other.file?.name === 'Report.md')).toBe(true)
})

it('a save names unembedded fonts only when the set changes', async () => {
  const tab = await mounted()
  const write = async (unembedded: string[], agent = false) => {
    save.mockResolvedValueOnce({ ...source, unembedded })
    expect(await workspace.saveTab(tab, false, { agent })).toBe(true)
  }
  await write(['A', 'B'], true)
  await write(['A', 'B'])
  await write(['B', 'A'])
  await write(['B'])
  await write([])
  await write(['B'])
  const warning = (fonts: string) =>
    `Saved. Other devices may show different fonts because ${fonts} could not be embedded.`
  expect(f.notify.mock.calls.flat().filter((text) => text.includes('embedded'))).toEqual([
    warning('A, B'),
    warning('B'),
    warning('B'),
  ])
})

it('the notes a cross-format capture carries are shown once the file is written', async () => {
  const tab = await mounted()
  save.mockImplementationOnce(async () => ({
    ...source,
    name: 'Report.md',
    notices: ['Comments are not kept in Markdown.'],
  }))
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.notify).toHaveBeenCalledWith('Comments are not kept in Markdown.')
  expect(f.files.save).toHaveBeenCalledWith(
    expect.not.objectContaining({ notices: expect.anything() }),
    expect.anything(),
  )
})

it('a Save As in an export format writes the file and leaves the tab as it was', async () => {
  const tab = await mounted()
  tab.dirty = true
  const icon: SaveFormat = {
    id: 'ico',
    extensions: ['ico'],
    mimeType: 'image/x-icon',
    export: true,
  }
  f.askSaveFormat.mockResolvedValueOnce(icon)
  tab.saveFormats = [...formats, icon]
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Report.ico' }),
    {
      ...phases,
      saveAs: true,
      extensions: ['ico'],
      startFrom: source.id,
    },
  )
  // no reopen; the tab keeps its file, name and unsaved state
  expect(workspace.workspace.tabs.includes(tab)).toBe(true)
  expect(tab.mounted).toBe(true)
  expect(tab.file?.name).toBe('Report.docx')
  expect(tab.title).toBe('Report.docx')
  expect(tab.dirty).toBe(true)
})

it.each(['image', 'audio', 'music'] as const)(
  'an Image, Audio or Music Save As in another format writes a copy and the tab keeps its document (%s)',
  async (kind) => {
    const tab = await mounted(source, kind)
    tab.dirty = true
    f.askSaveFormat.mockResolvedValueOnce(formats[1])
    expect(await workspace.saveTab(tab, true)).toBe(true)
    expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: 'Report.md' }),
      { ...phases, saveAs: true, extensions: ['md', 'markdown'], startFrom: source.id },
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    // not reopened: the same mounted editor, its file, name and unsaved state
    expect(workspace.workspace.tabs.includes(tab)).toBe(true)
    expect(tab.mounted).toBe(true)
    expect(tab.file?.name).toBe('Report.docx')
    expect(tab.title).toBe('Report.docx')
    expect(tab.dirty).toBe(true)
  },
)

it.each(['image', 'audio', 'music'] as const)(
  'an Image, Audio or Music Save As in another format writes its copy under a new id, so the tab’s next Save writes its own file (%s)',
  async (kind) => {
    const tab = await mounted(source, kind)
    f.askSaveFormat.mockResolvedValueOnce(formats[1])
    expect(await workspace.saveTab(tab, true)).toBe(true)
    const [copy] = f.files.save.mock.calls[0] as [OfficeFile]
    expect(copy.name).toBe('Report.md')
    expect(copy.id).not.toBe(source.id)
    // the tab's own file is untouched and its next Save writes it under its own id
    expect(tab.file?.id).toBe(source.id)
    expect(await workspace.saveTab(tab)).toBe(true)
    const [own] = f.files.save.mock.calls[1] as [OfficeFile]
    expect(own).toMatchObject({ id: source.id, name: 'Report.docx' })
  },
)

it('a copy’s Save As asks the dialog to start beside the tab’s own file', async () => {
  // docs/spec/desktop.md, Dialog start folder
  const tab = await mounted(source, 'image')
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  const options = (call: number) => (f.files.save.mock.calls[call] as unknown[])[1]
  expect(options(0)).toMatchObject({ startFrom: source.id })
  // a Save As that is no copy names no other file
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(options(1)).not.toHaveProperty('startFrom')
})

it('an Audio Save As in its own project format takes the written project as the tab’s own without reopening', async () => {
  const project: SaveFormat = {
    id: 'gladaudio',
    extensions: ['gladaudio'],
    mimeType: 'application/vnd.gladoffice.audio+zip',
    project: true,
  }
  const tab = await mounted(source, 'audio')
  tab.saveFormats = [...formats, project]
  tab.dirty = true
  f.askSaveFormat.mockResolvedValueOnce(project)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  const [written] = f.files.save.mock.calls[0] as [OfficeFile]
  expect(written).toMatchObject({ id: source.id, name: 'Report.gladaudio' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  // the same mounted editor, now on the project: its name and saved state
  expect(workspace.workspace.tabs.includes(tab)).toBe(true)
  expect(tab.mounted).toBe(true)
  expect(tab.file?.name).toBe('Report.gladaudio')
  expect(tab.title).toBe('Report.gladaudio')
  expect(tab.dirty).toBe(false)
})

it('a linked Audio tab’s Save As in its project drops the link: its next Save writes the project, not the host’s clip', async () => {
  const project: SaveFormat = {
    id: 'gladaudio',
    extensions: ['gladaudio'],
    mimeType: 'application/vnd.gladoffice.audio+zip',
    project: true,
  }
  const tab = await mounted(source, 'audio')
  tab.saveFormats = [...formats, project]
  tab.link = { hostId: 'host', linkId: 'clip1', label: 'Voice' }
  tab.dirty = true
  // the host's document, open in its own tab: what the linked tab sends it is recorded
  const host = await mounted({ ...source, id: 'host', name: 'Host.docx' })
  expect(host).not.toBe(tab)
  const toHost: unknown[] = []
  host.send = (message) => void toHost.push(message)
  tab.link = { hostId: host.id, linkId: 'clip1', label: 'Voice' }
  f.askSaveFormat.mockResolvedValueOnce(project)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(tab.file?.name).toBe('Report.gladaudio')
  expect(tab.link).toBeUndefined()
  // the next Save writes the project where Save As put it, and nothing reaches the host
  f.files.save.mockClear()
  save.mockImplementation(async () => ({ ...source, name: 'Report.gladaudio' }))
  tab.dirty = true
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id: source.id, name: 'Report.gladaudio' }),
    { ...phases, saveAs: false },
  )
  expect(toHost).not.toContainEqual(expect.objectContaining({ type: 'linked-save' }))
})

it('a folder Save As asks the user before writing into an existing package folder it was not given', async () => {
  // docs/spec/gladdoc.md, Folder form: the platform resolves the picked folder, the shell asks
  const tab = await mounted()
  const folder: SaveFormat = {
    id: 'gladdoc_folder',
    extensions: ['gladdoc'],
    mimeType: 'application/vnd.gladoffice.document+zip',
    folder: true,
  }
  tab.saveFormats = [...formats, folder]
  f.askSaveFormat.mockResolvedValueOnce(folder)
  const answers: boolean[] = []
  f.files.save.mockImplementationOnce(async (file: unknown, options?: unknown) => {
    const { replaceFolder } = options as { replaceFolder: (name: string) => Promise<boolean> }
    answers.push(await replaceFolder('Report.gladdoc'))
    return file
  })
  f.askConfirm.mockResolvedValueOnce(false)
  await workspace.saveTab(tab, true)
  expect(f.askConfirm).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ message: 'replaceFolderConfirm', confirm: 'replaceFolder' }),
  )
  expect(answers).toEqual([false])
})

/** an Audio project's formats: a flat sound first, then the project as a file and a folder */
const audioFormats: SaveFormat[] = [
  { id: 'wav', extensions: ['wav'], mimeType: 'audio/wav' },
  {
    id: 'gladaudio',
    extensions: ['gladaudio'],
    mimeType: 'application/vnd.gladoffice.audio+zip',
    project: true,
  },
  {
    id: 'gladaudio_folder',
    extensions: ['gladaudio'],
    mimeType: 'application/vnd.gladoffice.audio+zip',
    folder: true,
    project: true,
  },
]

/** what Audio's editor sends once more than one track holds sound: a sound file is a copy */
const tracksFormats = audioFormats.map((format) =>
  format.project ? format : { ...format, export: true as const },
)

it('Save of a sound with more than one track asks for the project first, and a sound file leaves the tab unsaved', async () => {
  const wav: OfficeFile = { ...source, id: 'take', name: 'Take.wav', mimeType: 'audio/wav' }
  const tab = await mounted(wav, 'audio')
  save.mockImplementation(async (options) => {
    const type = options?.format ?? 'wav'
    return { ...wav, name: `Take.${type}`, bytes: Uint8Array.from([type.length]) }
  })
  contexts[0]!.onSaveFormats!(audioFormats)
  contexts[0]!.onEdit!(1)
  // one track: Save writes the WAV as before
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  expect(tab.dirty).toBe(false)
  // a second track
  contexts[0]!.onSaveFormats!(tracksFormats)
  contexts[0]!.onEdit!(2)
  f.askSaveFormat.mockResolvedValueOnce(tab.saveFormats![0])
  expect(await workspace.saveTab(tab)).toBe(true)
  expect((f.askSaveFormat.mock.calls[0] as unknown[])[2]).toMatchObject({ id: 'gladaudio' })
  expect(tab.file).toMatchObject({ id: 'take', name: 'Take.wav' })
  expect(tab.dirty).toBe(true)
  // the project holds it all
  f.askSaveFormat.mockResolvedValueOnce(tab.saveFormats!.find((entry) => entry.project))
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(tab.file?.name).toBe('Take.gladaudio')
  expect(tab.dirty).toBe(false)
})

it('Duplicate and an outside tool take a sound with more than one track as its project', async () => {
  const tab = await mounted({ ...source, name: 'Take.wav', mimeType: 'audio/wav' }, 'audio')
  contexts[0]!.onSaveFormats!(tracksFormats)
  expect(workspace.currentTabFormat(tab)?.id).toBe('gladaudio')
  await workspace.duplicateTab(tab)
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ format: 'gladaudio' }))
})

/** the first bytes of a `.gladaudio` package: a ZIP whose first entry is its stored `mimetype` */
function audioProjectBytes(): Uint8Array {
  const name = new TextEncoder().encode('mimetype')
  const body = new TextEncoder().encode('application/vnd.gladoffice.audio+zip')
  const header = new Uint8Array(30)
  const view = new DataView(header.buffer)
  view.setUint32(0, 0x04034b50, true)
  view.setUint16(4, 20, true)
  view.setUint32(18, body.length, true)
  view.setUint32(22, body.length, true)
  view.setUint16(26, name.length, true)
  return Uint8Array.from([...header, ...name, ...body])
}

for (const [label, file, own] of [
  [
    'an Audio project named like a sound (Interview.wav)',
    { name: 'Interview.wav', mimeType: 'audio/wav' },
    'gladaudio',
  ],
  [
    'an Audio project folder named without an extension (Interview)',
    { name: 'Interview', mimeType: '', form: 'folder' as const },
    'gladaudio_folder',
  ],
] as const)
  it(`Save As judges the format by the document's bytes, not its name: ${label} preselects the project, and Save As WAV writes a copy`, async () => {
    const project: OfficeFile = { ...source, ...file, id: 'interview', bytes: audioProjectBytes() }
    const tab = await mounted(project, 'audio')
    tab.saveFormats = audioFormats
    tab.dirty = true
    // the editor's own capture (Save and recovery copies) is the project, or the flat sound
    save.mockImplementation(async (options) =>
      options?.format === 'wav'
        ? { ...project, name: 'Interview.wav', mimeType: 'audio/wav', bytes: new Uint8Array([1]) }
        : project,
    )
    f.askSaveFormat.mockResolvedValueOnce(audioFormats[0])
    expect(await workspace.saveTab(tab, true)).toBe(true)
    expect(f.askSaveFormat).toHaveBeenCalledWith(
      file.name,
      audioFormats,
      audioFormats.find((format) => format.id === own),
      'audio',
      undefined,
      'audio',
    )
    // the flattened sound is a copy under its own id: the tab keeps its project
    const [copy] = f.files.save.mock.calls[0] as [OfficeFile]
    expect(copy.id).not.toBe(project.id)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(workspace.workspace.tabs.includes(tab)).toBe(true)
    expect(tab.file).toMatchObject({ id: project.id, name: file.name })
    expect(tab.dirty).toBe(true)
  })

it('a music-library piece’s first Save As in another format takes the written file as the tab’s own', async () => {
  // a library piece opens on a seeded file that was never saved (music-library.svelte.ts)
  const tab = await mounted(source, 'music')
  tab.seedFromFile()
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(workspace.workspace.tabs.includes(tab)).toBe(true)
  expect(tab.file?.name).toBe('Report.md')
  expect(tab.title).toBe('Report.md')
  expect(tab.seed).toBeUndefined()
})

it('a duplicated picture’s first Save As in another format takes the written file as the tab’s own', async () => {
  const tab = await mounted(source, 'image')
  const copy = (await workspace.duplicateTab(tab))!
  await workspace.mountInPage(copy, document.createElement('div'), loader())
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(copy, true)).toBe(true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  // the copy's own name ("… (copy)") in the written format
  expect(copy.file?.name).toMatch(/\.md$/)
  expect(copy.title).toBe(copy.file?.name)
  expect(copy.dirty).toBe(false)
})

it('a never-saved picture’s Save As in another format names the tab without reopening it', async () => {
  const tab = await mounted(null, 'image')
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(workspace.workspace.tabs.includes(tab)).toBe(true)
  expect(tab.mounted).toBe(true)
  expect(tab.file?.name).toBe('Report.md')
  expect(tab.title).toBe('Report.md')
  expect(sent).toContainEqual(expect.objectContaining({ type: 'saved' }))
})

/** Sheets' text types are export formats (docs/spec/shell.md, A workbook keeps its sheets) */
const csv: SaveFormat = {
  id: 'csv',
  extensions: ['csv'],
  mimeType: 'text/csv',
  notice: 'lossy',
  export: true,
}

it('a Sheets Save As in a text type writes a copy and the tab keeps its workbook', async () => {
  const book = { ...source, id: 'book', name: 'Book.xlsx', mimeType: 'application/xlsx' }
  const tab = await mounted(book, 'sheets')
  tab.saveFormats = [{ id: 'xlsx', extensions: ['xlsx'], mimeType: 'application/xlsx' }, csv]
  tab.dirty = true
  // the workbook's own capture (Save and recovery copies), or the CSV text
  save.mockImplementation(async (options) =>
    options?.format === 'csv' ? { ...book, name: 'Book.csv', mimeType: 'text/csv' } : book,
  )
  f.askSaveFormat.mockResolvedValueOnce(csv)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Book.csv' }),
    { ...phases, saveAs: true, extensions: ['csv'], startFrom: book.id },
  )
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(workspace.workspace.tabs.includes(tab)).toBe(true)
  expect(tab.mounted).toBe(true)
  expect(tab.file?.name).toBe('Book.xlsx')
  expect(tab.title).toBe('Book.xlsx')
  expect(tab.dirty).toBe(true)
  // the next Save writes the workbook's own format, in place
  f.files.save.mockClear()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Book.xlsx' }),
    { ...phases, saveAs: false, obsolete: [expect.objectContaining({ id: book.id })] },
  )
})

it('a never-saved workbook saved as CSV stays an unsaved workbook', async () => {
  const tab = await mounted(null, 'sheets')
  tab.saveFormats = [{ id: 'xlsx', extensions: ['xlsx'], mimeType: 'application/xlsx' }, csv]
  tab.dirty = true
  const title = tab.title
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  f.askSaveFormat.mockResolvedValueOnce(csv)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Report.csv' }),
    // a never-saved tab has no file whose folder the dialog could start in
    {
      ...phases,
      base: undefined,
      saveAs: true,
      extensions: ['csv'],
      startFrom: expect.any(String),
    },
  )
  await new Promise((resolve) => setTimeout(resolve, 20))
  // not reopened, not named after the copy, still unsaved
  expect(workspace.workspace.tabs.includes(tab)).toBe(true)
  expect(tab.mounted).toBe(true)
  expect(tab.title).toBe(title)
  expect(tab.named).toBe(false)
  expect(tab.file?.name).not.toBe('Report.csv')
  expect(tab.dirty).toBe(true)
  expect(sent).not.toContainEqual(expect.objectContaining({ type: 'saved' }))
})

/** Docs' text types and Code & Text's lossy conversions are export formats too
 * (docs/spec/shell.md, A lossy Save As writes a copy) */
for (const [name, kind, own, lossy, file] of [
  [
    'a Docs Save As in a text type writes a copy and the tab keeps its document',
    'docs',
    { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
    { ...formats[1]!, export: true },
    source,
  ],
  [
    'a Code & Text lossy conversion writes a copy and the tab keeps its file',
    'code',
    { id: 'json', extensions: ['json'], mimeType: 'application/json' },
    { id: 'csv', extensions: ['csv'], mimeType: 'text/csv', export: true },
    { ...source, name: 'Report.json', mimeType: 'application/json' },
  ],
] as const satisfies [string, EditorKind, SaveFormat, SaveFormat, OfficeFile][])
  it(name, async () => {
    const tab = await mounted(file, kind)
    tab.saveFormats = [own, lossy]
    tab.dirty = true
    // the tab's own capture (Save and recovery copies), or the lossy text
    save.mockImplementation(async (options) =>
      options?.format === lossy.id
        ? { ...file, name: `Report.${lossy.id}`, mimeType: lossy.mimeType }
        : file,
    )
    const sent: unknown[] = []
    const send = tab.send.bind(tab)
    tab.send = (message) => {
      sent.push(message)
      send(message)
    }
    f.askSaveFormat.mockResolvedValueOnce(lossy)
    expect(await workspace.saveTab(tab, true)).toBe(true)
    expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: `Report.${lossy.id}` }),
      { ...phases, saveAs: true, extensions: [...lossy.extensions], startFrom: file.id },
    )
    // stored under its own id, never over the tab's file
    expect(f.files.save.mock.calls[0]![0]).not.toHaveProperty('id', file.id)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(workspace.workspace.tabs.includes(tab)).toBe(true)
    expect(tab.mounted).toBe(true)
    expect(tab.file?.name).toBe(file.name)
    expect(tab.title).toBe(file.name)
    expect(tab.dirty).toBe(true)
    expect(sent).not.toContainEqual(expect.objectContaining({ type: 'saved' }))
    // the next Save writes the tab's own format, in place
    f.files.save.mockClear()
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: file.name }),
      { ...phases, saveAs: false, obsolete: [expect.objectContaining({ id: file.id })] },
    )
  })

it('a same-format Save As keeps the mounted editor', async () => {
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(save).toHaveBeenCalledExactlyOnceWith({
    background: false,
    format: 'docx',
    onProgress: expect.any(Function),
  })
  expect(f.files.save).toHaveBeenCalledWith(expect.anything(), {
    ...phases,
    saveAs: true,
    extensions: ['docx'],
  })
  await Promise.resolve()
  expect(workspace.workspace.tabs).toContain(tab)
})

it('Save never asks for a type and a closed chooser cancels without serializing', async () => {
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  expect(save).toHaveBeenCalledExactlyOnceWith({
    background: false,
    onProgress: expect.any(Function),
  })
  expect(f.files.save).toHaveBeenCalledWith(expect.anything(), { ...phases, saveAs: false })
  save.mockClear()
  f.askSaveFormat.mockRejectedValueOnce(new DOMException('Save canceled', 'AbortError'))
  expect(await workspace.saveTab(tab, true)).toBe(false)
  expect(save).not.toHaveBeenCalled()
  expect(f.notify).toHaveBeenCalledTimes(1) // only the earlier "saved" notice
})

it('an edit during a cross-format Save As leaves the tab on its own file, id and handle', async () => {
  const tab = await mounted()
  // the edit starts the 3 s input-rest timer; a real one would fire in whatever file this
  // worker runs next, where a node environment has no window for its idle callback; fake
  // timers that keep pace with the clock end with the test
  vi.useFakeTimers({ shouldAdvanceTime: true })
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  save.mockImplementationOnce(async (options) => {
    contexts[0].onDirty(true)
    return { ...source, name: `Report.${options!.format}`, bytes: new Uint8Array([1]) }
  })
  expect(await workspace.saveTab(tab, true)).toBe(true)
  await Promise.resolve()
  expect(workspace.workspace.tabs).toContain(tab)
  expect(tab.dirty).toBe(true)
  expect(tab.file).toMatchObject({ id: source.id, name: 'Report.docx' })
  expect(tab.title).toBe('Report.docx')
})

it('a never-saved document edited during a cross-format save stays mounted and unsaved', async () => {
  const tab = await mounted(null)
  // fake timers that keep pace with the clock end the edit's input-rest timer with the test
  vi.useFakeTimers({ shouldAdvanceTime: true })
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  save.mockImplementationOnce(async (options) => {
    contexts[0].onDirty(true)
    return { ...source, name: `Report.${options!.format}`, bytes: new Uint8Array([1]) }
  })
  expect(await workspace.saveTab(tab, true)).toBe(true)
  await Promise.resolve()
  expect(workspace.workspace.tabs).toContain(tab)
  expect(tab.dirty).toBe(true)
})

it('a slow save that keeps reporting progress outlives the capture timeout', async () => {
  const tab = await mounted()
  vi.useFakeTimers()
  let progress!: () => void
  let finish!: (file: OfficeFile) => void
  save.mockImplementationOnce(
    (options) =>
      new Promise<OfficeFile>((resolve) => {
        progress = options!.onProgress!
        finish = resolve
      }),
  )
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  const saving = workspace.saveTab(tab, true)
  await vi.waitFor(() => expect(save).toHaveBeenCalled())
  for (let step = 0; step < 3; step++) {
    await vi.advanceTimersByTimeAsync(100_000)
    progress()
  }
  await vi.advanceTimersByTimeAsync(100_000)
  finish({ ...source, bytes: new Uint8Array([1]) })
  expect(await saving).toBe(true)
  expect(f.files.save).toHaveBeenCalledOnce()
})

it('a save that stops reporting progress still times out', async () => {
  const tab = await mounted()
  vi.useFakeTimers()
  let progress!: () => void
  save.mockImplementationOnce(
    (options) =>
      new Promise<OfficeFile>(() => {
        progress = options!.onProgress!
      }),
  )
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  const saving = workspace.saveTab(tab, true)
  await vi.waitFor(() => expect(save).toHaveBeenCalled())
  await vi.advanceTimersByTimeAsync(100_000)
  progress()
  await vi.advanceTimersByTimeAsync(120_000)
  expect(await saving).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
})

it('Save As preselects the format the editor’s title names', async () => {
  // an editor that opened its file as a copy in another format (Sheets' .xlsx of an .xls)
  const tab = await mounted()
  contexts[0]!.onTitle('Report.md')
  f.askSaveFormat.mockResolvedValueOnce(formats[1])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.askSaveFormat).toHaveBeenCalledWith(
    'Report.md',
    formats,
    formats[1],
    'docs',
    undefined,
    'docs',
  )
  // the editor already writes that format: the tab stays mounted
  await Promise.resolve()
  expect(workspace.workspace.tabs).toContain(tab)
})

it('Save As starts its type list on the type a search entry asked for', async () => {
  // docs/spec/command-search.md, Save as and export types: the type is the dialog's first
  // choice only; the person may change it, and an id the tab does not offer is ignored
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true, { preselect: 'md' })).toBe(true)
  expect(f.askSaveFormat).toHaveBeenLastCalledWith(
    'Report.docx',
    formats,
    formats[1],
    'docs',
    undefined,
    'docs',
  )
  // the dialog chose the file's own type: the tab stays on it, as for any Save As
  expect(workspace.workspace.tabs).toContain(tab)
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true, { preselect: 'nope' })).toBe(true)
  expect(f.askSaveFormat).toHaveBeenLastCalledWith(
    'Report.docx',
    formats,
    formats[0],
    'docs',
    undefined,
    'docs',
  )
})

it('an in-page editor’s Save as type request opens Save As on that type', async () => {
  const tab = await mounted()
  workspace.startWorkspace()
  f.askSaveFormat.mockRejectedValueOnce(new DOMException('Save canceled', 'AbortError'))
  window.dispatchEvent(new CustomEvent('gladoffice-save-as-request', { detail: { format: 'md' } }))
  await vi.waitFor(() =>
    expect(f.askSaveFormat).toHaveBeenCalledWith(
      'Report.docx',
      formats,
      formats[1],
      'docs',
      undefined,
      'docs',
    ),
  )
  expect(workspace.workspace.tabs).toContain(tab)
})

it('a tab reopened after a cross-format Save As saves in place', async () => {
  // Slides reports what opening a PowerPoint file found: an opened file's first save asks
  // where. A tab reopened on the file Slides just wrote was already asked.
  const deck: OfficeFile = { ...source, id: 'talk', name: 'Talk.ppt', mimeType: 'ppt' }
  const pptFormats: SaveFormat[] = [
    { id: 'pptx', extensions: ['pptx'], mimeType: 'pptx' },
    { id: 'ppt', extensions: ['ppt'], mimeType: 'ppt', notice: 'converter' },
  ]
  const slides = () => async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      context.onImportReport?.({ compat: [], items: [] })
      return { save, saveFormats: () => pptFormats, dispose: vi.fn() }
    },
  })
  save.mockImplementation(async (options?: EditorSaveOptions) => ({
    ...deck,
    name: `Talk.${options?.format ?? 'ppt'}`,
  }))
  // a deck with no file of its own adopts the file in another format (an import keeps its own)
  const tab = workspace.createTab('slides', deck)
  tab.seedFromFile()
  await workspace.mountInPage(tab, document.createElement('div'), slides())
  f.askSaveFormat.mockResolvedValueOnce(pptFormats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  await vi.waitFor(() => expect(workspace.workspace.tabs.includes(tab)).toBe(false))
  // the written file has its own id: the opened deck keeps its own (shell.md, Save state)
  const reopened = workspace.workspace.tabs.find((other) => other.file?.name === 'Talk.pptx')!
  expect(reopened.file?.id).not.toBe('talk')
  await workspace.mountInPage(reopened, document.createElement('div'), slides())
  expect(reopened.asks?.saveAsFirst).toBeUndefined()
  f.files.save.mockClear()
  expect(await workspace.saveTab(reopened)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    ...phases,
    saveAs: false,
  })
})

// docs/spec/shell.md, A file that must not be saved over (a newer GladOffice's .gladdoc)
const newerLoader = () => async () => ({
  mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
    contexts.push(context)
    context.onSaveAsFirst?.()
    return { save, saveFormats: () => formats, dispose: vi.fn() }
  },
})

it('an editor that reports save-as-first makes the first Save a Save As', async () => {
  const tab = workspace.createTab('docs', source)
  await workspace.mountInPage(tab, document.createElement('div'), newerLoader())
  expect(tab.asks?.saveAsFirst).toBe('opened')
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    ...phases,
    saveAs: true,
  })
  expect(tab.asks?.saveAsFirst).toBeUndefined()
})

it.each([
  ['drops the macros', { macros: true as const }],
  ['goes through the converter', { notice: 'converter' as const }],
])(
  "a first Save whose own type %s says so before it asks where; an AI's save does not",
  async (_what, caution) => {
    const dropping = formats.map((format) => ({ ...format, ...caution }))
    const losing = () => async () => ({
      mountEditor: async (
        _container: HTMLElement,
        context: EditorContext,
      ): Promise<EditorHandle> => {
        context.onSaveAsFirst?.()
        return { save, saveFormats: () => dropping, dispose: vi.fn() }
      },
    })
    const tab = workspace.createTab('docs', source)
    await workspace.mountInPage(tab, document.createElement('div'), losing())
    f.askSaveFormat.mockResolvedValueOnce(dropping[0])
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(f.askSaveFormat).toHaveBeenCalledOnce()
    expect(f.files.save).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ saveAs: true }),
    )
    // the user chose where: the next Save asks nothing
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(f.askSaveFormat).toHaveBeenCalledOnce()
    const other = workspace.createTab('docs', { ...source, id: 'other' })
    await workspace.mountInPage(other, document.createElement('div'), losing())
    expect(await workspace.saveTab(other, false, { agent: true })).toBe(true)
    expect(f.askSaveFormat).toHaveBeenCalledOnce()
  },
)

// docs/spec/conversions.md, 11, A signed file
const signedFile = (): OfficeFile => ({
  ...source,
  bytes: zipSync({ '_xmlsignatures/origin.sigs': new Uint8Array() }),
})

it.each(['docs', 'sheets', 'slides'] as const)(
  'the first Save of an edited signed file says its signature ends and asks where (%s)',
  async (kind) => {
    const tab = await mounted(signedFile(), kind)
    tab.dirty = true
    f.askSaveFormat.mockImplementationOnce(async (_name, list: SaveFormat[]) => list[0])
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(f.askSaveFormat).toHaveBeenCalledOnce()
    expect(f.askSaveFormat.mock.calls[0]![1]).toEqual(
      formats.map((format) => ({ ...format, signed: true })),
    )
    expect(f.files.save).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ saveAs: true }),
    )
    // what was written holds no signature: the next Save is an ordinary one
    tab.dirty = true
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(f.askSaveFormat).toHaveBeenCalledOnce()
    expect(f.files.save).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ saveAs: false }),
    )
  },
)

it('the first Save of an edited protected file whose package is signed says so, once', async () => {
  const tab = workspace.createTab('sheets', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext): Promise<EditorHandle> => {
      context.onSigned?.()
      return { save, saveFormats: () => formats, dispose: vi.fn() }
    },
  }))
  // nobody edited it: its own bytes, its signature kept
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  expect((f.files.save.mock.calls[0]![0] as OfficeFile).bytes).toEqual(source.bytes)
  f.askSaveFormat.mockImplementationOnce(async (_name, list: SaveFormat[]) => list[0])
  for (let edit = 0; edit < 2; edit++) {
    tab.dirty = true
    expect(await workspace.saveTab(tab)).toBe(true)
    expect(f.askSaveFormat).toHaveBeenCalledOnce()
  }
  expect(f.askSaveFormat.mock.calls[0]![1]).toEqual(
    formats.map((format) => ({ ...format, signed: true })),
  )
})

it('a signed file reopened on other bytes, its hidden data removed or an earlier version, still says so', async () => {
  const { reopenUnsaved } = await import('../src/lib/workspace/tabs')
  const tab = await mounted(signedFile())
  const next = await reopenUnsaved(tab, { ...source, bytes: zipSync({ a: new Uint8Array() }) })
  await workspace.mountInPage(next!, document.createElement('div'), loader())
  f.askSaveFormat.mockImplementationOnce(async (_name, list: SaveFormat[]) => list[0])
  expect(await workspace.saveTab(next!)).toBe(true)
  expect(f.askSaveFormat.mock.calls[0]?.[1]).toEqual(
    formats.map((format) => ({ ...format, signed: true })),
  )
  expect(f.files.save).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ saveAs: true }),
  )
})

it('a protected file whose package is signed still says so when its recovery copy is restored', async () => {
  const mountSigned = (tab: ReturnType<typeof workspace.createTab>) =>
    workspace.mountInPage(tab, document.createElement('div'), async () => ({
      mountEditor: async (_container: HTMLElement, context: EditorContext) => {
        // the copy the editor saved holds no signature
        if (context.file!.bytes === tab.file?.bytes) context.onSigned?.()
        return { save, saveFormats: () => formats, dispose: vi.fn() }
      },
    }))
  const tab = workspace.createTab('sheets', source)
  await mountSigned(tab)
  tab.dirty = true
  await workspace.autosave(tab)
  const copy = f.autosave.put.mock.calls.at(-1)![0] as OfficeFile
  const { restoredFrom } = await import('../src/lib/workspace/save')
  tab.dirty = false
  await workspace.closeTab(tab)
  const restored = workspace.createTab('sheets', source, {
    id: 'restored',
    kind: 'sheets',
    fileId: source.id,
    title: source.name,
    dirty: true,
  })
  restoredFrom(restored, copy)
  await mountSigned(restored)
  f.askSaveFormat.mockImplementationOnce(async (_name, list: SaveFormat[]) => list[0])
  expect(await workspace.saveTab(restored)).toBe(true)
  expect(f.askSaveFormat.mock.calls[0]?.[1]).toEqual(
    formats.map((format) => ({ ...format, signed: true })),
  )
  // what it wrote is not signed, nor are its later copies
  restored.dirty = true
  await workspace.autosave(restored)
  expect(f.autosave.put.mock.calls.at(-1)![0]).not.toHaveProperty('signedInside')
})

it('a signed file nobody edited is saved as its own bytes, its signature kept', async () => {
  const file = signedFile()
  const tab = await mounted(file)
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  const [written, options] = f.files.save.mock.calls[0] as unknown as [OfficeFile, object]
  expect(written.bytes).toEqual(file.bytes)
  expect(options).toMatchObject({ saveAs: false })
})

it('a signed file its editor writes as another type never puts its own bytes under that name', async () => {
  const signed = { 'META-INF/documentsignatures.xml': new Uint8Array() }
  const tab = await mounted({ ...source, name: 'Report.odt', bytes: zipSync(signed) })
  expect(await workspace.saveTab(tab)).toBe(true)
  const [written, options] = f.files.save.mock.calls[0] as unknown as [OfficeFile, object]
  expect(new TextDecoder().decode(written.bytes)).toBe('docx')
  expect(options).toMatchObject({ saveAs: true })
})

it('a tab reopened after a cross-format Save As ignores save-as-first', async () => {
  const tab = workspace.createTab('docs', source)
  tab.asks = null
  await workspace.mountInPage(tab, document.createElement('div'), newerLoader())
  expect(tab.asks).toBeNull()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    ...phases,
    saveAs: false,
  })
})

it('a cross-format Save As writes a copy also when both formats share an extension', async () => {
  // a 24-bit WAV saved as a 16-bit one; only a package's ZIP and folder forms are one format
  const tab = await mounted()
  tab.saveFormats = [
    { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' },
    { id: 'docx16', extensions: ['docx'], mimeType: 'application/docx' },
  ]
  expect(await workspace.saveTab(tab, true, { format: 'docx16' })).toBe(true)
  expect((f.files.save.mock.calls[0]![0] as OfficeFile).id).not.toBe(source.id)
  expect(tab.file).toEqual(source)
})

it('an editor-selected format uses Save As and writes a copy beside the tab', async () => {
  const tab = await mounted()
  save.mockResolvedValueOnce({
    ...source,
    name: 'Report.md',
    mimeType: 'text/markdown',
    saveAsFormat: 'md',
  })
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  expect(f.files.save).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Report.md' }),
    { ...phases, saveAs: true, extensions: ['md', 'markdown'], startFrom: source.id },
  )
  expect(workspace.workspace.tabs).toContain(tab)
  expect(tab.file?.id).toBe(source.id)
  expect(tab.title).toBe('Report.docx')
})

// docs/spec/shell.md, Focus: the dialogs and the picker left Docs and Sheets without it
it('a Save As that leaves the focus on the page hands it back to the editor', async () => {
  const tab = await mounted()
  workspace.activate(tab.id)
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  ;(document.activeElement as HTMLElement | null)?.blur()
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(sent).toContainEqual({ type: 'focus' })
})

it('a Save As hands the focus back before the file is written', async () => {
  const tab = await mounted()
  workspace.activate(tab.id)
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  ;(document.activeElement as HTMLElement | null)?.blur()
  let focusedBeforeWrite = false
  f.files.save.mockImplementationOnce(async (file: unknown) => {
    focusedBeforeWrite = sent.some((message) => (message as { type: string }).type === 'focus')
    return file
  })
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(focusedBeforeWrite).toBe(true)
})

it('a Save As whose closed dialog still holds the focus hands it back to the editor', async () => {
  const tab = await mounted()
  workspace.activate(tab.id)
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  const dialog = document.body.appendChild(document.createElement('dialog'))
  const button = dialog.appendChild(document.createElement('button'))
  f.askSaveFormat.mockImplementationOnce(async () => {
    button.focus()
    return formats[0]
  })
  let focusedBeforeWrite = false
  f.files.save.mockImplementationOnce(async (file: unknown) => {
    focusedBeforeWrite = sent.some((message) => (message as { type: string }).type === 'focus')
    return file
  })
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(document.activeElement).toBe(button)
  expect(focusedBeforeWrite).toBe(true)
  dialog.remove()
})

it("a Save As that leaves the focus on its frame's own page hands it back to the editor", async () => {
  // Firefox gives the focus back to the editor's frame, but to the page inside it
  const tab = await mounted()
  workspace.activate(tab.id)
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  const frame = document.body.appendChild(document.createElement('iframe'))
  tab.frame = frame
  frame.focus()
  expect(document.activeElement).toBe(frame)
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(sent).toContainEqual({ type: 'focus' })
  frame.remove()
})

it("a Save As leaves a focus on a control in the editor's frame where it is", async () => {
  const tab = await mounted()
  workspace.activate(tab.id)
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  const frame = document.body.appendChild(document.createElement('iframe'))
  tab.frame = frame
  const button = frame.contentDocument!.body.appendChild(
    frame.contentDocument!.createElement('button'),
  )
  frame.focus()
  button.focus()
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(sent).not.toContainEqual({ type: 'focus' })
  frame.remove()
})

it('a Save As leaves a focus that is somewhere else where it is', async () => {
  const tab = await mounted()
  workspace.activate(tab.id)
  const sent: unknown[] = []
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    sent.push(message)
    send(message)
  }
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  f.askSaveFormat.mockResolvedValueOnce(formats[0])
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(sent).not.toContainEqual({ type: 'focus' })
  field.remove()
})
