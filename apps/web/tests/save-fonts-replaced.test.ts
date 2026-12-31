// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Fonts that will be replaced (docs/spec/font-embedding.md, 10): the user's Save As names
// them before anything is written; a plain Save and an AI's save never ask.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type {
  EditorCapture,
  EditorHandle,
  EditorSaveOptions,
  OfficeFile,
  SaveFormat,
} from '@gladoffice/platform'
import type { EmbedFontRow, FontEmbedState } from '@gladoffice/platform/font-embed'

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
  },
  askSaveFormat: vi.fn(),
  askConfirm: vi.fn(async () => true),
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
  askConfirm: f.askConfirm,
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
  askSaveFormat: f.askSaveFormat,
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({
  t: (key: string, params?: Record<string, string>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
  currentLang: () => 'en',
}))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
const docx: SaveFormat = { id: 'docx', extensions: ['docx'], mimeType: 'application/docx' }
const pdf: SaveFormat = { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' }
const source: OfficeFile = {
  id: 'report',
  name: 'Report.docx',
  bytes: new Uint8Array([80, 75]),
  mimeType: 'application/docx',
  lastModified: 1,
}
const row = (family: string, status: EmbedFontRow['status'], standIn?: string): EmbedFontRow => ({
  family,
  status,
  selectable: false,
  checked: false,
  star: false,
  styles: ['regular'],
  ...(standIn ? { standIn } : {}),
})
const stateOf = (...rows: EmbedFontRow[]): FontEmbedState => ({
  rows,
  setting: { embed: false, scope: 'characters', families: null },
})
let save: ReturnType<typeof vi.fn<(options?: EditorSaveOptions) => Promise<EditorCapture>>>
let fontEmbedding: ReturnType<typeof vi.fn<() => Promise<FontEmbedState>>>

async function mounted(kind: 'docs' | 'pdf' = 'docs') {
  const file =
    kind === 'pdf' ? { ...source, name: 'Report.pdf', mimeType: 'application/pdf' } : source
  save.mockImplementation(async () => ({ ...file }))
  const tab = workspace.createTab(kind, file)
  await workspace.mountInPage(tab, document.createElement('div'), async () => ({
    mountEditor: async (): Promise<EditorHandle> => ({
      save,
      saveFormats: () => [docx, pdf],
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
  save = vi.fn(async () => ({ ...source }))
  fontEmbedding = vi.fn(async () =>
    stateOf(
      row('Lora', 'hosted'),
      row('Calibri', 'metric-only'),
      row('Foo Sans', 'missing'),
      row('Bar Serif', 'missing', 'Noto Serif'),
    ),
  )
  workspace = await import('../src/lib/workspace.svelte')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  vi.unstubAllGlobals()
})

it('Save As asks before writing when fonts will be replaced, and Cancel writes nothing', async () => {
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValue(pdf)
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await workspace.saveTab(tab, true)).toBe(false)
  expect(f.askConfirm).toHaveBeenCalledExactlyOnceWith({
    title: 'saveAs',
    message: `fontsReplacedAsk ${JSON.stringify({
      fonts: 'Foo Sans → fontNoticeSimilarFont, Bar Serif → Noto Serif',
    })}`,
    confirm: 'fontsReplacedContinue',
  })
  expect(save).not.toHaveBeenCalled()
  expect(f.files.save).not.toHaveBeenCalled()
  // Continue writes
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(save).toHaveBeenCalledOnce()
})

it('Save As does not ask when every font is available, nor for a plain Save or an AI save', async () => {
  const tab = await mounted()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(await workspace.saveTab(tab, true, { agent: true })).toBe(true)
  expect(await workspace.saveTab(tab, true, { format: 'pdf' })).toBe(true)
  expect(f.askConfirm).not.toHaveBeenCalled()
  f.askSaveFormat.mockResolvedValue(pdf)
  fontEmbedding.mockResolvedValue(stateOf(row('Lora', 'hosted'), row('Calibri', 'metric-only')))
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(fontEmbedding).toHaveBeenCalled()
  expect(f.askConfirm).not.toHaveBeenCalled()
})

it('Save As to a format that keeps font names asks nothing and reads no font list', async () => {
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValue(docx)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(fontEmbedding).not.toHaveBeenCalled()
  expect(f.askConfirm).not.toHaveBeenCalled()
})

it("the PDF editor's plain Save asks once per set of replaced fonts", async () => {
  const tab = await mounted('pdf')
  f.askSaveFormat.mockResolvedValue(pdf)
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await workspace.saveTab(tab)).toBe(false)
  expect(save).not.toHaveBeenCalled()
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(2)
  // the same fonts: no second question
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(2)
  // another font falls back: asked again
  fontEmbedding.mockResolvedValue(stateOf(row('Foo Sans', 'missing'), row('New Sans', 'missing')))
  expect(await workspace.saveTab(tab)).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(3)
  // an AI's save never asks
  fontEmbedding.mockResolvedValue(stateOf(row('Other Sans', 'missing')))
  expect(await workspace.saveTab(tab, false, { agent: true })).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(3)
})

it("Save As and an editor's Export share one answer per open document", async () => {
  const { replacedFontsAgreed } = await import('../src/lib/workspace/fonts')
  const tab = await mounted('pdf')
  f.askSaveFormat.mockResolvedValue(pdf)
  const exportNaming = (...fonts: string[]) =>
    replacedFontsAgreed(tab, fonts, { message: fonts.join(), confirm: 'Continue' })
  // Cancel remembers nothing
  f.askConfirm.mockResolvedValueOnce(false)
  expect(await exportNaming('Foo Sans', 'Bar Serif')).toBe(false)
  expect(await exportNaming('Foo Sans', 'Bar Serif')).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(2)
  // the same fonts, in any order, or fewer of them: no further question
  expect(await exportNaming('Bar Serif', 'foo sans')).toBe(true)
  expect(await exportNaming('Foo Sans')).toBe(true)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(f.askConfirm).toHaveBeenCalledTimes(2)
  // a new one asks again, naming all
  expect(await exportNaming('Foo Sans', 'New Sans')).toBe(true)
  expect(f.askConfirm).toHaveBeenLastCalledWith({
    message: 'Foo Sans,New Sans',
    confirm: 'Continue',
  })
  expect(f.askConfirm).toHaveBeenCalledTimes(3)
  // another document asks for itself
  const other = workspace.createTab('docs')
  await replacedFontsAgreed(other, ['Foo Sans'], { message: 'Foo Sans', confirm: 'Continue' })
  expect(f.askConfirm).toHaveBeenCalledTimes(4)
})

it("a frame's font question is answered at once after Continue", async () => {
  const { connect } = await import('../src/lib/workspace/editor')
  const tab = workspace.createTab('docs')
  tab.frame = document.body.appendChild(document.createElement('iframe'))
  connect(tab)
  const sent = vi.fn()
  tab.send = sent
  const question = { type: 'confirm', message: 'Fonts', button: 'Continue', fonts: ['Foo Sans'] }
  for (const requestId of ['1', '2']) {
    tab.channel!.onmessage!(new MessageEvent('message', { data: { ...question, requestId } }))
    await vi.waitFor(() =>
      expect(sent).toHaveBeenCalledWith({ type: 'confirmed', requestId, yes: true }),
    )
  }
  expect(f.askConfirm).toHaveBeenCalledExactlyOnceWith({ message: 'Fonts', confirm: 'Continue' })
  // a question that names no fonts is always asked
  const { fonts: _fonts, ...plain } = question
  for (const requestId of ['3', '4'])
    tab.channel!.onmessage!(new MessageEvent('message', { data: { ...plain, requestId } }))
  expect(f.askConfirm).toHaveBeenCalledTimes(3)
})

it('a failing font check never stops the save', async () => {
  const tab = await mounted()
  f.askSaveFormat.mockResolvedValue(pdf)
  fontEmbedding.mockResolvedValue({ rows: [null], setting: stateOf().setting } as never)
  expect(await workspace.saveTab(tab, true)).toBe(true)
  expect(fontEmbedding).toHaveBeenCalled()
  expect(f.askConfirm).not.toHaveBeenCalled()
  expect(save).toHaveBeenCalledOnce()
})
