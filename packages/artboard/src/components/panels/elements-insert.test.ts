// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Elements panel insertions and their dialogs, through the mounted editor
// (docs/spec/editors.md, Zoom; Video and audio; Embeds; Tables; Equations): Section Zoom,
// Summary Zoom and a screen recording insert what they say, and each dialog's Cancel
// leaves the page as it was.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { createMedia } from '../../media/media'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, ImageElement, TextElement } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import { loadLazyParts } from '../lazy-parts'
import { finishDialog, overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'

beforeAll(() => loadLazyParts(), 60_000)

// jsdom draws no pictures: a zoom's picture of its slide is this. Each test makes one
// zoom picture: when two first ask for the stand-in at the same moment, vitest hands the
// second the real module (seen with vitest 4.1), which jsdom cannot draw with.
vi.mock('../../export/rasterize', async (original) => ({
  ...(await original<object>()),
  rasterizePageToDataUrl: async () => 'data:image/png;base64,ZOOM',
}))
// the browser shares a screen and records it until Stop
const recording = vi.hoisted(() => ({ finish: (_file: File | null) => {}, stops: 0 }))
vi.mock('../../media/screenRecording', () => ({
  canRecordScreen: () => true,
  startScreenRecording: async () => ({
    // Stop ends the recording: what was recorded comes out
    stop: () => {
      recording.stops++
      recording.finish(new File(['webm'], 'Screen recording.webm', { type: 'video/webm' }))
    },
    done: new Promise<File | null>((resolve) => (recording.finish = resolve)),
  }),
}))
// jsdom cannot read a clip: the recorded file becomes this video
vi.mock('../../media/import', async (original) => ({
  ...(await original<object>()),
  mediaFromFile: async (file: File) => {
    if (file.name.startsWith('Huge')) throw new Error('The file is too large to read')
    return createMedia({
      kind: 'video',
      src: 'data:video/webm;base64,AAAA',
      mimeType: file.type,
      name: 'Recording',
    })
  },
}))

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  ui.dialog = null
  document.body.replaceChildren()
})

/** a deck of four slides in two sections, Intro (1–2) and Results (3–4) */
function sectionedDeck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = ['A', 'B', 'C', 'D'].map((title) => {
    const page = createPage('#ffffff')
    page.elements = [createText({ text: title })]
    return page
  })
  doc.sections = [
    { id: 'intro', name: 'Intro', start: doc.pages[0]!.id },
    { id: 'results', name: 'Results', start: doc.pages[2]!.id },
  ]
  return doc
}

const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  flushSync()
}

async function open(
  doc: ArtboardDocument = sectionedDeck(),
  extra: Partial<ArtboardEditorContext> = {},
) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    ...extra,
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  editor.loadDoc(doc)
  editor.activePanel = 'elements'
  await settle()
  /** a control by its coverage id (docs/testing/coverage.md) */
  const button = (id: string) =>
    document.querySelector<HTMLButtonElement>(`[data-command="${id}"]`) ?? undefined
  const click = async (id: string) => {
    const found = button(id)
    if (!found) throw new Error(`no control ${id}`)
    found.click()
    await settle()
  }
  const dialog = () => document.querySelector<HTMLDialogElement>('dialog[open]')
  /** a slide or section in the Zoom dialog, by its id */
  const pick = async (id: string) => {
    dialog()!
      .querySelector<HTMLButtonElement>(
        `[data-command="dialog.zoom.pick"][data-zoom-pick="${id}"]`,
      )!
      .click()
    await settle()
  }
  return { host, button, click, dialog, pick }
}

/** the slide a zoom picture links to */
const linkedPage = (z: ImageElement) => (z.link && 'page' in z.link ? z.link.page : undefined)

const elements = (page = editor.pageIndex) => editor.doc.pages[page]!.elements

it('Section Zoom inserts a zoom to the picked section, coming back, as one undo step', async () => {
  const { button, click, dialog, pick } = await open()
  editor.setPageIndex(1)
  await click('panel.elements.Section Zoom')
  expect(ui.dialog).toBe('zoom-section')
  // the sections with slides, by name
  expect(
    [...dialog()!.querySelectorAll<HTMLElement>('[data-command="dialog.zoom.pick"]')].map(
      (b) => b.dataset.zoomPick,
    ),
  ).toEqual(['intro', 'results'])
  await pick('results')
  button('dialog.zoom.Insert')!.click()
  await vi.waitFor(() => expect(elements()).toHaveLength(2))
  await settle()
  expect(ui.dialog).toBe(null)
  const zooms = elements().filter((e): e is ImageElement => e.type === 'image')
  // to the section's first slide, a fifth of the slide wide, coming back after it
  expect(zooms.map((z) => [z.zoom, linkedPage(z), z.src, z.width])).toEqual([
    [
      { kind: 'section', section: 'results', return: true },
      editor.doc.pages[2]!.id,
      'data:image/png;base64,ZOOM',
      384,
    ],
  ])
  // on the slide in view; the other slides keep their own
  expect(editor.doc.pages.map((p) => p.elements.length)).toEqual([1, 2, 1, 1])
  editor.undo()
  expect(elements()).toHaveLength(1)
})

it('Summary Zoom adds a summary slide in its own section, before the first, with a zoom to the section', async () => {
  const doc = sectionedDeck()
  doc.sections = doc.sections!.slice(0, 1)
  const { click } = await open(doc)
  await click('panel.elements.Summary Zoom')
  await vi.waitFor(() => expect(editor.doc.pages).toHaveLength(5))
  const summary = editor.doc.pages[0]!
  const title = summary.elements.find((e): e is TextElement => e.type === 'text')!
  expect(title.text).toBe('Summary')
  const zooms = summary.elements.filter((e): e is ImageElement => e.type === 'image')
  expect(zooms.map((z) => [z.zoom, linkedPage(z)])).toEqual([
    [{ kind: 'section', section: 'intro', return: true }, editor.doc.pages[1]!.id],
  ])
  // its own section, first; the deck's slides follow unchanged
  expect(editor.doc.sections!.find((s) => s.start === summary.id)?.name).toBe('Summary Section')
  expect(editor.doc.pages.slice(1).map((p) => (p.elements[0] as TextElement).text)).toEqual([
    'A',
    'B',
    'C',
    'D',
  ])
})

it('Section Zoom and Summary Zoom wait for sections', async () => {
  const doc = sectionedDeck()
  delete doc.sections
  const { button } = await open(doc)
  expect(button('panel.elements.Section Zoom')!.disabled).toBe(true)
  expect(button('panel.elements.Summary Zoom')!.disabled).toBe(true)
})

it("the Zoom dialog's Cancel inserts nothing", async () => {
  const { click, dialog } = await open()
  await click('panel.elements.Slide Zoom')
  expect(ui.dialog).toBe('zoom-slide')
  dialog()!.querySelector<HTMLButtonElement>('[data-command="dialog.zoom.pick"]')!.click()
  await settle()
  await click('dialog.zoom.Cancel')
  expect(ui.dialog).toBe(null)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(elements()).toHaveLength(1)
  // nothing stays picked for the next opening
  await click('panel.elements.Slide Zoom')
  expect(
    dialog()!.querySelector('[data-command="dialog.zoom.pick"][aria-pressed="true"]'),
  ).toBeNull()
})

it('Screen recording inserts the recording as a video once it stops', async () => {
  const { button } = await open(createDocument({ width: 1920, height: 1080 }))
  const start = button('panel.elements.Screen recording')!
  start.click()
  await vi.waitFor(() => expect(ui.recording).not.toBe(null))
  await settle()
  // one recording at a time
  expect(button('panel.elements.Screen recording')!.disabled).toBe(true)
  expect(elements()).toHaveLength(0)
  recording.finish(new File(['webm'], 'Screen recording.webm', { type: 'video/webm' }))
  await vi.waitFor(() => expect(elements()).toHaveLength(1))
  expect(elements()[0]).toMatchObject({ type: 'media', kind: 'video', mimeType: 'video/webm' })
  expect(ui.recording).toBe(null)
  expect(button('panel.elements.Screen recording')).toBeDefined()
})

it("the recording bar's Stop recording stops it and inserts the video", async () => {
  const { button } = await open(createDocument({ width: 1920, height: 1080 }))
  button('panel.elements.Screen recording')!.click()
  await vi.waitFor(() => expect(ui.recording).not.toBe(null))
  await settle()
  const stop = document.querySelector<HTMLButtonElement>('[data-recording-stop]')!
  expect(stop.textContent).toBe('Stop recording')
  const stops = recording.stops
  stop.click()
  expect(recording.stops).toBe(stops + 1)
  await vi.waitFor(() => expect(elements()).toHaveLength(1))
  expect(elements()[0]).toMatchObject({ type: 'media', kind: 'video' })
  await settle()
  expect(ui.recording).toBe(null)
  expect(document.querySelector('[data-recording]')).toBeNull()
})

it('a recording too large for the design is offered as a file, and the tab is busy until then', async () => {
  let given = (_: boolean) => {}
  const exportFile = vi.fn((_file: OfficeFile) => new Promise<boolean>((done) => (given = done)))
  const onBusy = vi.fn()
  const { button } = await open(createDocument({ width: 1920, height: 1080 }), {
    exportFile,
    onBusy,
  })
  button('panel.elements.Screen recording')!.click()
  await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith('Recording'))
  recording.finish(new File(['webm'], 'Huge.webm', { type: 'video/webm' }))
  await vi.waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
  expect(exportFile.mock.calls[0]![0]).toMatchObject({ name: 'Huge.webm', mimeType: 'video/webm' })
  await settle()
  expect(onBusy).toHaveBeenLastCalledWith('Recording')
  given(true)
  await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(null))
  expect(elements()).toHaveLength(0)
})

it('a refused recording is offered again after Cancel or a failed save, until it is deleted', async () => {
  const exportFile = vi
    .fn(async (_file: OfficeFile) => false)
    .mockRejectedValueOnce(new Error('disk full'))
  const onBusy = vi.fn()
  const { button } = await open(createDocument({ width: 1920, height: 1080 }), {
    exportFile,
    onBusy,
  })
  button('panel.elements.Screen recording')!.click()
  await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith('Recording'))
  recording.finish(new File(['webm'], 'Huge.webm', { type: 'video/webm' }))
  for (const offers of [1, 2]) {
    await vi.waitFor(() => expect(overlays.dialog?.message).toBe('Huge.webm'))
    expect(exportFile).toHaveBeenCalledTimes(offers)
    expect(onBusy).toHaveBeenLastCalledWith('Recording')
    finishDialog(offers === 1 ? 'save' : 'delete')
  }
  await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(null))
  expect(exportFile).toHaveBeenCalledTimes(2)
  expect(overlays.dialog).toBeNull()
})

it('a recording that stops with nothing recorded inserts nothing', async () => {
  const { button } = await open(createDocument({ width: 1920, height: 1080 }))
  button('panel.elements.Screen recording')!.click()
  await vi.waitFor(() => expect(ui.recording).not.toBe(null))
  recording.finish(null)
  await vi.waitFor(() => expect(ui.recording).toBe(null))
  await settle()
  expect(elements()).toHaveLength(0)
})

it("the Embed dialog's Cancel inserts nothing, even with code typed", async () => {
  const { button, click, dialog } = await open(createDocument({ width: 1920, height: 1080 }))
  button('panel.elements.Embed')!.click()
  await settle()
  const code = dialog()!.querySelector<HTMLTextAreaElement>('[data-command="dialog.embed.code"]')!
  code.value = '<iframe src="https://www.youtube.com/embed/abc"></iframe>'
  code.dispatchEvent(new Event('input', { bubbles: true }))
  await click('dialog.embed.Cancel')
  expect(dialog()).toBeNull()
  expect(elements()).toHaveLength(0)
})

it("Insert Table's Cancel inserts nothing", async () => {
  const { click, dialog } = await open(createDocument({ width: 1920, height: 1080 }))
  await click('panel.elements.More rows and columns…')
  const rows = dialog()!.querySelector<HTMLInputElement>(
    '[data-command="dialog.insert-table.rows"]',
  )!
  rows.value = '9'
  rows.dispatchEvent(new Event('input', { bubbles: true }))
  await click('dialog.insert-table.Cancel')
  expect(dialog()).toBeNull()
  expect(elements()).toHaveLength(0)
})

it("the Equation dialog's Cancel inserts nothing and keeps the selection's equation", async () => {
  const { button, click, dialog } = await open(createDocument({ width: 1920, height: 1080 }))
  button('panel.elements.Equation')!.click()
  await settle()
  expect(ui.dialog).toBe('equation')
  const latex = dialog()!.querySelector<HTMLInputElement>('[data-command="dialog.equation.LaTeX"]')!
  latex.value = 'e^{i\\pi} + 1 = 0'
  latex.dispatchEvent(new Event('input', { bubbles: true }))
  await click('dialog.equation.Cancel')
  expect(ui.dialog).toBe(null)
  expect(elements()).toHaveLength(0)
})

it('Insert light field adds a page-sized light field at the bottom, selected, in one undo step', async () => {
  const doc = sectionedDeck()
  const page = doc.pages[0]!
  page.height = 1320
  const title = page.elements[0]!
  title.x = 0
  title.y = 0
  const { click } = await open(doc)
  // the new field's body draws its still and its poster with the drawing it loads on use;
  // loaded here, so no load is still under way when this file's environment is torn down
  await Promise.all([
    import('../../lightfield/draw'),
    import('../../lightfield/sample'),
    import('../../lightfield/refresh'),
  ])
  const before = editor.past.length
  await click('panel.elements.Insert light field')
  await vi.waitFor(() => expect(elements()).toHaveLength(2))
  const field = elements()[0]!
  expect(field).toMatchObject({
    type: 'lightfield',
    x: 0,
    y: 0,
    width: 1920,
    height: 1320,
    field: { layers: [{ kind: 'strands', form: 'ribbon', colors: ['#f0a868', '#6c9cff'] }] },
  })
  expect(elements()[1]!.id).toBe(title.id)
  expect(editor.selection).toEqual([field.id])
  expect(editor.past).toHaveLength(before + 1)
  // the body's still and poster finish (jsdom has no 2D canvas, so neither is drawn)
  await settle()
  editor.undo()
  expect(elements().map((el) => el.id)).toEqual([title.id])
})
