// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Save As › Embed fonts in the shell (docs/spec/font-embedding.md, 2): the dialog asks the
// editor for its fonts, the choice travels with the capture, and an AI's save asks nothing.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorCapture,
  EditorHandle,
  EditorSaveOptions,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'
import type { FontEmbedSetting, FontEmbedState } from '@gladoffice/platform/font-embed'
import type { SaveFontsChoice } from '../src/lib/dialogs.svelte'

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
  },
  askSaveFormat: vi.fn(),
  notify: vi.fn(),
  t: vi.fn((key: string, _params?: Record<string, string>) => key),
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
vi.mock('../src/i18n/runtime.svelte', () => ({ t: f.t, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const docx: SaveFormat = {
  id: 'docx',
  extensions: ['docx'],
  mimeType: 'application/docx',
  fonts: true,
}
const md: SaveFormat = { id: 'md', extensions: ['md'], mimeType: 'text/markdown' }
const glad: SaveFormat = {
  id: 'glad',
  extensions: ['glad'],
  mimeType: 'application/zip',
  fonts: true,
}
const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/docx',
  lastModified: 1,
}
const state: FontEmbedState = {
  rows: [
    {
      family: 'Lora',
      status: 'hosted',
      selectable: true,
      checked: true,
      star: false,
      styles: ['regular'],
    },
  ],
  setting: { embed: false, scope: 'characters', families: null },
}
let save: ReturnType<typeof vi.fn<(options?: EditorSaveOptions) => Promise<EditorCapture>>>
let fontEmbedding: ReturnType<typeof vi.fn<() => Promise<FontEmbedState>>>

async function mounted(formats: SaveFormat[]) {
  const tab = workspace.createTab('docs', source)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save,
      saveFormats: () => formats,
      fontEmbedding,
      dispose: vi.fn(),
    }),
  }))
  expect(tab.mounted).toBe(true)
  return tab
}

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  save = vi.fn(async (options?: EditorSaveOptions) => ({
    ...source,
    name: `Report.${options?.format ?? 'docx'}`,
  }))
  fontEmbedding = vi.fn(async () => state)
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it('the Save As font choice reaches the editor and is stored in the document', async () => {
  const tab = await mounted([docx, md])
  // the format list keeps `fonts`
  expect(tab.saveFormats).toEqual([docx, md])
  const chosen: FontEmbedSetting = { embed: true, scope: 'slices', families: ['Lora'] }
  let seen: FontEmbedState | undefined
  f.askSaveFormat.mockImplementationOnce(
    async (_name, _formats, _current, _kind, fonts: SaveFontsChoice) => {
      // the dialog reads the editor's list, then the user saves with a changed setting
      seen = await fonts.state()
      fonts.choose(chosen)
      return docx
    },
  )
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(fontEmbedding).toHaveBeenCalledOnce()
  expect(seen).toEqual(state)
  expect(save).toHaveBeenCalledExactlyOnceWith({
    background: false,
    format: 'docx',
    fonts: chosen,
    onProgress: expect.any(Function),
  })
  // a later Save follows the stored setting: nothing is sent
  save.mockClear()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(save).toHaveBeenCalledExactlyOnceWith({
    background: false,
    onProgress: expect.any(Function),
  })
})

it('Save As with one format that embeds fonts still shows the dialog; an unchanged row sends nothing', async () => {
  const tab = await mounted([glad])
  f.askSaveFormat.mockResolvedValueOnce(glad)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.askSaveFormat).toHaveBeenCalledWith(
    'Report.docx',
    [glad],
    glad,
    'docs',
    { state: expect.any(Function), choose: expect.any(Function) },
    'docs',
  )
  expect(save.mock.calls[0]![0]).not.toHaveProperty('fonts')
})

it('a cancelled Save As changes nothing', async () => {
  const tab = await mounted([docx, md])
  f.askSaveFormat.mockImplementationOnce(async (_n, _f, _c, _k, fonts: SaveFontsChoice) => {
    await fonts.state()
    throw new DOMException('Save canceled', 'AbortError')
  })
  expect(await workspace.saveTab(tab, true)).toBe(false)
  expect(save).not.toHaveBeenCalled()
})

it('an AI save follows the stored setting without a dialog', async () => {
  const tab = await mounted([glad])
  expect(await workspace.saveTab(tab, true, { agent: true })).toBe(true)
  expect(f.askSaveFormat).not.toHaveBeenCalled()
  expect(fontEmbedding).not.toHaveBeenCalled()
  expect(save).toHaveBeenCalledExactlyOnceWith({
    background: false,
    agent: true,
    onProgress: expect.any(Function),
  })
  // with several formats the AI names one; the type dialog never gets the fonts row
  const multi = await mounted([docx, md])
  f.askSaveFormat.mockResolvedValueOnce(md)
  await workspace.saveTab(multi, true, { agent: true })
  expect(f.askSaveFormat).toHaveBeenCalledWith(
    'Report.docx',
    [docx, md],
    docx,
    'docs',
    undefined,
    'docs',
  )
})

const drawn = (family: string, status: 'missing' | 'device' | 'metric-only') => ({
  ...state.rows[0]!,
  family,
  status,
})

it('Save As and an export name the fonts this device lacks, a plain Save and an AI do not', async () => {
  f.t.mockImplementation((key, params) => `${key} ${params?.fonts ?? ''}`)
  fontEmbedding.mockResolvedValue({
    ...state,
    // Calibri keeps its widths, Gone Sans is used no more, and Late Sans was installed since
    rows: [
      drawn('Foo Sans', 'missing'),
      drawn('aptos', 'metric-only'),
      drawn('Late Sans', 'device'),
    ],
  })
  const tab = await mounted([docx, md])
  tab.fontReport = [
    { family: 'Foo Sans', face: 'Noto Sans', sameWidths: false },
    { family: 'Aptos', face: null, sameWidths: false },
    { family: 'Late Sans', face: null, sameWidths: false },
    { family: 'Gone Sans', face: null, sameWidths: false },
    { family: 'Calibri', face: 'Carlito', sameWidths: true },
  ]
  const said = 'missingFontsShown Foo Sans → Noto Sans, Aptos'
  const times = () => f.notify.mock.calls.filter(([text]) => text === said).length

  f.askSaveFormat.mockResolvedValueOnce(docx)
  await workspace.saveTab(tab, true)
  await vi.waitFor(() => expect(times()).toBe(1))
  const odt = { name: 'Report.odt', bytes: new Uint8Array([1]), mimeType: 'text/plain' }
  await workspace.exportFromEditor(odt as OfficeFile, undefined, tab)
  await vi.waitFor(() => expect(times()).toBe(2))

  fontEmbedding.mockClear()
  f.notify.mockClear()
  await workspace.saveTab(tab)
  await workspace.saveTab(tab, true, { agent: true, format: 'docx' })
  // the question before a PDF named them (font-embedding.md, 10), and plain text has no fonts
  await workspace.exportFromEditor({ ...odt, name: 'Report.pdf' } as OfficeFile, undefined, tab)
  f.askSaveFormat.mockResolvedValueOnce(md)
  await workspace.saveTab(tab, true)
  await workspace.exportFromEditor(odt as OfficeFile)
  expect(times()).toBe(0)
})

it('a document whose fonts are all here asks the editor nothing about them', async () => {
  const tab = await mounted([docx, md])
  tab.fontReport = [{ family: 'Calibri', face: 'Carlito', sameWidths: true }]
  f.askSaveFormat.mockResolvedValueOnce(docx)
  await workspace.saveTab(tab, true)
  expect(fontEmbedding).not.toHaveBeenCalled()
})

it('a malformed font answer from an editor gives no list', async () => {
  fontEmbedding.mockResolvedValueOnce({ rows: [{ family: '' }], setting: {} } as never)
  const tab = await mounted([docx, md])
  const { askFontEmbedding } = await import('../src/lib/workspace/fonts')
  expect(await askFontEmbedding(tab)).toBeUndefined()
  fontEmbedding.mockRejectedValueOnce(new Error('no fonts'))
  expect(await askFontEmbedding(tab)).toBeUndefined()
  expect(await askFontEmbedding(tab)).toEqual(state)
})
