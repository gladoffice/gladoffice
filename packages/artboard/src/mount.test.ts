// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import type { OfficeFile, Platform } from '@gladoffice/platform'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { gladJsonEntries, readGlad, writeGlad } from './export/glad-package'
import {
  ConverterUnavailable,
  mountEditor,
  GLADOFFICE_MIME,
  type ArtboardEditorContext,
} from './mount'
import { editor } from './store/editorStore.svelte'
import { ui } from './components/uiState.svelte'
import { overlays } from './components/overlays.svelte'
import type { ArtboardDocument, CanvasElement, Page, Template } from './types'
import {
  createDocument,
  createFormControl,
  createGroup,
  createImage,
  createLine,
  createShape,
  createText,
  docFromTemplate,
} from './utils/factory'
import { createIconImage, createQrImage } from './utils/generated'
import { forEachElement } from './utils/pages'
import { restOf, sampleId } from './utils/sample'
import { createTable } from './utils/table'
import { keepInTemplate } from './utils/take-template'
import { halfEmMeasurer, posterTemplate } from './agent/test-deck'
import { keepContent } from './keep/apply'
import { createMedia } from './media/media'
import { PPTX_MIME } from './export/formats'
import { exportPdf } from './export/pdf'
import { createChart } from './chart/data'
import { loadChartRenderer } from './chart/render'
import { loadLazyParts } from './components/lazy-parts'
import { clearToast, lastToast } from '../dev/src/toasts'
import { editDuringSave } from '../../../tools/testing/edit-during-save.mjs'

// rendering pages needs a browser; the workspace control's export only hands them over
vi.mock('./export/pdf', () => ({
  exportPdf: vi.fn(async () => new Blob(['%PDF'], { type: 'application/pdf' })),
}))

// a font that cannot be downloaded, when a test says so
const retryDocumentFonts = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
vi.mock('./fonts/loader', async (original) => ({
  ...(await original<typeof import('./fonts/loader')>()),
  retryDocumentFonts,
}))

// the dialogs and panels load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts(), 120_000)

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  // jsdom has no layout observers and no matchMedia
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
  // nor scrolling (a deck's slide rail scrolls to the current slide)
  Element.prototype.scrollIntoView = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function context(over: Partial<ArtboardEditorContext> = {}) {
  const stored = new Map<string, unknown>()
  const platform = {
    settings: {
      get: async <T>(key: string, fallback: T) => (stored.get(key) as T) ?? fallback,
      set: async <T>(key: string, value: T) => void stored.set(key, value),
    },
  } as unknown as Platform
  return {
    platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...over,
  } satisfies ArtboardEditorContext
}

function container() {
  const el = document.createElement('div')
  el.style.height = '600px'
  document.body.appendChild(el)
  return el
}

/**
 * A minimal PowerPoint package standing for a writer's output: a save writes the Info into
 * it, so it must be a real Office ZIP. `payload` is what the test reads back (`pptxPayload`).
 */
function pptxStub(payload: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
    ),
    payload: strToU8(payload),
  })
}

function pptxPayload(bytes: Uint8Array): string {
  return strFromU8(unzipSync(bytes).payload!)
}

describe('mountEditor', () => {
  it('an edit made while a save writes keeps the tab unsaved', async () => {
    // the shell hears every edit, also one made while the design is already unsaved
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'one', text: 'One' })])
    flushSync()
    await handle.save()
    flushSync()
    vi.mocked(ctx.onDirty).mockClear()
    editor.addElements([createText({ id: 'two', text: 'Two' })])
    flushSync()
    expect(ctx.onDirty).toHaveBeenCalledWith(true)
    handle.dispose()
  })

  it('mounts a blank design, edits it and saves it as .glad bytes', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Flyer')
    expect(ctx.onDirty).not.toHaveBeenCalled()

    editor.addElements([createText({ id: 'hello', text: 'Hello' })])
    flushSync()
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)

    const file = await handle.save()
    flushSync()
    // saved once the host has written the file
    expect(editor.dirty).toBe(true)
    handle.saved?.(file)
    flushSync()
    expect(editor.dirty).toBe(false)
    expect(file.name).toBe('Flyer.glad')
    expect(file.mimeType).toBe(GLADOFFICE_MIME)
    const doc = await readGlad(file.bytes)
    expect(doc.width).toBe(800)
    expect(doc.pages[0].elements.map((e) => e.id)).toEqual(['hello'])
    handle.dispose()
  })

  it("the editor follows its tab's front signal until it closes", async () => {
    const { createFront } = await import('@gladoffice/platform/front')
    const front = createFront(false)
    const handle = await mountEditor(container(), context({ front: front.signal }))
    expect(ui.front).toBe(false)
    front.set(true)
    expect(ui.front).toBe(true)
    front.set(false)
    handle.dispose()
    expect(ui.front).toBe(true)
    front.set(true)
    front.set(false)
    expect(ui.front).toBe(true)
  })

  it('rename names the document without an undo step', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    handle.rename?.('Spring sale')
    flushSync()
    expect(editor.doc.name).toBe('Spring sale')
    expect(editor.past).toHaveLength(0)
    expect(ctx.onDirty).not.toHaveBeenCalled()
    const file = await handle.save()
    expect(file.name).toBe('Spring sale.glad')
    handle.dispose()
  })

  it('resized copies open as new documents in the host, and only when it can', async () => {
    const buttons = (host: HTMLElement) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')].map((b) => b.textContent?.trim())
    const plain = container()
    const without = await mountEditor(plain, context())
    ui.dialog = 'resize'
    flushSync()
    expect(buttons(document.body)).not.toContain('Create resized copies')
    without.dispose()

    const openNew = vi.fn()
    const host = container()
    const handle = await mountEditor(
      host,
      context({ openNew, blank: { width: 1080, height: 1080, name: 'Post' } }),
    )
    ui.dialog = 'resize'
    flushSync()
    const find = (text: string | RegExp) =>
      [...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? ''),
      )!
    find('Create resized copies').click()
    flushSync()
    // a square design starts on Portrait: the 16:9 size lists as 1080 × 1920
    find(/1080 × 1920 px/).click()
    flushSync()
    find(/Create copies \(1\)/).click()
    await vi.waitFor(() => expect(openNew).toHaveBeenCalledTimes(1))
    const file = openNew.mock.calls[0]![0] as OfficeFile
    expect(file.name).toMatch(/^Post — .+\.glad$/)
    expect(file.mimeType).toBe(GLADOFFICE_MIME)
    const copy = await readGlad(file.bytes)
    expect([copy.width, copy.height]).toEqual([1080, 1920])
    // the open design is untouched
    expect([editor.doc.width, editor.doc.height]).toEqual([1080, 1080])
    handle.dispose()
  })

  it('the shared File menu routes file actions and opens editor dialogs', async () => {
    const ctx = context()
    const host = container()
    const handle = await mountEditor(host, ctx)
    host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const items = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    // every editor's File menu starts with New (docs/spec/shell.md, New and Open with)
    expect(items.map((item) => item.querySelector('span')?.textContent)).toEqual([
      'New',
      'Open…',
      'Save',
      'Save As…',
      'Rename…',
      'Export design',
      'Print…',
      'Resize design',
      'Check design',
      'Document properties…',
      'Bulk create',
    ])
    const pick = (label: string) => {
      host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
      flushSync()
      ;[...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
        .find((item) => item.querySelector('span')?.textContent === label)!
        .click()
      flushSync()
    }
    // New asks the shell for a blank document of the tab's kind
    const asked = vi.fn()
    window.addEventListener('gladoffice-new-request', asked)
    items[0]!.click()
    flushSync()
    window.removeEventListener('gladoffice-new-request', asked)
    expect(asked).toHaveBeenCalledTimes(1)
    pick('Save As…')
    expect(ctx.request).toHaveBeenCalledWith('save-as')
    for (const [label, dialog] of [
      ['Export design', 'export'],
      ['Print…', 'print'],
      ['Resize design', 'resize'],
      ['Document properties…', 'document-properties'],
      ['Bulk create', 'bulk'],
    ] as const) {
      ui.dialog = null
      pick(label)
      expect(ui.dialog).toBe(dialog)
    }
    ui.dialog = null
    handle.dispose()
  })

  it('opens a saved file again and keeps its id and name', async () => {
    const first = await mountEditor(container(), context())
    editor.addElements([createText({ id: 'kept', text: 'Kept' })])
    const saved = await first.save()
    first.dispose()

    const file: OfficeFile = { ...saved, id: 'file-1', name: 'poster.glad' }
    const ctx = context({ file })
    const handle = await mountEditor(container(), ctx)
    expect(editor.doc.pages[0].elements.map((e) => e.id)).toEqual(['kept'])
    const again = await handle.save()
    expect(again.id).toBe('file-1')
    expect(again.name).toBe('poster.glad')
    handle.dispose()
  })

  describe('what opening a file and drawing it write is never an edit (template-semantics.md, Samples)', () => {
    /** the print of each page and element, as if it had come in just now */
    const prints = (doc: ArtboardDocument) => {
      const print = (of: Page | CanvasElement) => [of.id, sampleId(of, 'x')]
      const all = doc.pages.map(print)
      for (const page of doc.pages) forEachElement(page, (el) => all.push(print(el)))
      return Object.fromEntries(all) as Record<string, string>
    }
    /** saved, opened in the editor and every page shown, its pictures loaded */
    async function open(doc: ArtboardDocument): Promise<ArtboardDocument> {
      const bytes = await writeGlad(doc)
      const host = container()
      const file = { id: 'f', name: 'a.glad', bytes, mimeType: GLADOFFICE_MIME, lastModified: 0 }
      const handle = await mountEditor(host, context({ file }))
      for (const at of doc.pages.keys()) {
        editor.setPageIndex(at)
        flushSync()
        for (const img of host.querySelectorAll('img')) img.dispatchEvent(new Event('load'))
        await new Promise(requestAnimationFrame)
      }
      const opened = JSON.parse(JSON.stringify(editor.doc)) as ArtboardDocument
      handle.dispose()
      host.remove()
      return opened
    }
    beforeEach(() => {
      // jsdom loads no picture: each has loaded here, in a shape no file says
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(640)
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(90)
    })

    const TEMPLATES = join(__dirname, '../../templates/templates')
    // every template is too slow here: a spread sample, and two whose shapes have a sure kind
    const all = readdirSync(TEMPLATES).filter((f) => f.endsWith('.json'))
    const spread = all.sort().filter((_, i) => i % Math.ceil(all.length / 8) === 7)
    it.each([
      'mobile-app-nature-stage-programme-g6568.json',
      'presentation-a-bowl-your-way-g10181.json',
      ...spread,
    ])(
      '%s',
      async (name) => {
        const picture = '"data:image/webp;base64,UklGRg=="'
        const text = readFileSync(join(TEMPLATES, name), 'utf8').replace(/"asset:[^"]*"/g, picture)
        const doc = docFromTemplate(JSON.parse(text) as Template)
        const once = await open(doc)
        expect(prints(once)).toEqual(prints(doc))
        expect(prints(await open(once))).toEqual(prints(doc))
      },
      120_000,
    )

    it('every kind of thing a person puts on a page, and the page after it', async () => {
      const at = (i: number) => ({ x: 60 + (i % 3) * 320, y: 60 + Math.floor(i / 3) * 220 })
      const size = { width: 260, height: 160 }
      const png = 'data:image/png;base64,bWluZQ=='
      const video = {
        kind: 'video',
        src: 'data:video/mp4;base64,AA==',
        mimeType: 'video/mp4',
      } as const
      const kinds: ((o: { x: number; y: number }) => CanvasElement)[] = [
        (o) => createLine({ ...o, width: 260, height: 4 }),
        (o) => createLine({ ...o, width: 260, height: 4, endCap: 'arrow' }),
        (o) => createLine({ ...o, width: 260, height: 4, rotation: 30 }),
        (o) => createShape({ ...o, ...size, fill: '#eeeeee' }),
        (o) => createShape({ ...o, ...size, shapeId: 'arrow-right' }),
        (o) => createShape({ ...o, width: 24, height: 24, shapeId: 'ellipse' }),
        (o) => createShape({ ...o, ...size, path: 'M0 50 L100 40', ink: true }),
        (o) => createImage({ ...o, ...size, src: png }),
        (o) => createImage({ ...o, ...size, src: png, equation: 'x^2' }),
        (o) =>
          createIconImage(
            { name: 'star', markup: '<path d="M1 1h9"/>', color: '#112233', strokeWidth: 2 },
            o,
          ),
        (o) =>
          createQrImage(
            { text: 'https://mine.example', color: '#000000', background: '#ffffff' },
            o,
          ),
        (o) => createTable({ ...o, ...size, rows: 2, cols: 2 }),
        (o) => createChart({ ...o, ...size }),
        (o) => createMedia({ ...o, ...size, ...video }),
        (o) => createFormControl('text', o),
        (o) => createText({ ...o, text: '✦', fontSize: 40 }),
        (o) =>
          createGroup({ ...o, ...size, children: [createShape(size), createLine({ width: 90 })] }),
        (o) =>
          createText({
            ...o,
            text: 'Words of my own',
            width: 260,
            link: { url: 'https://a.example' },
          }),
      ]
      const doc: ArtboardDocument = {
        ...createDocument({ width: 1080, height: 1350 }),
        kind: 'deck',
      }
      doc.pages[0]!.elements = kinds.map((make, i) => make(at(i)))
      const { pages } = keepContent(doc, posterTemplate('b', 'B', '#003366'), {
        measurer: halfEmMeasurer,
      })
      keepInTemplate(doc, pages, 'b')
      expect(restOf(doc.pages, 0)).toHaveLength(1)
      const once = await open(doc)
      expect(prints(once)).toEqual(prints(doc))
      const twice = await open(once)
      expect(prints(twice)).toEqual(prints(doc))
      expect(restOf(twice.pages, 0)).toHaveLength(1)
    })
  })

  it('an untitled design that takes a template in place keeps its name', async () => {
    // docs/spec/shell.md, Names never come from a template (owner decision, 2026-11-25)
    const template: Template = {
      id: 'sewn-moments',
      name: 'Six Moments Sewn',
      category: 'poster',
      tags: [],
      width: 300,
      height: 400,
      palette: ['#000'],
      lang: 'en',
      pages: [{ id: 'p1', background: '#fff', elements: [createText({ text: 'Sewn' })] }],
    }
    const templates = {
      index: [template],
      loadCategory: async () => [template],
      load: async () => template,
    }
    // the shell's template library in insert mode opens the editor's own on its preview
    const ctx = context({
      blank: { width: 800, height: 600, name: 'Unbenanntes Design' },
      templates,
    })
    const handle = await mountEditor(container(), ctx)
    // a blank's own name is no real name: the shell keeps its "Untitled …"
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Unbenanntes Design')
    const item = { library: 'templates', id: template.id, lang: 'en' } as const
    expect(await deliverLibraryItem(handle, item, () => true)).toBe(true)
    expect(ui.templateLibrary).toMatchObject({ id: template.id, lang: 'en' })
    // its Use this template (an empty design) takes it whole
    const { useTemplate } = await import('./components/panels/templates')
    expect(await useTemplate(template, 'design')).toBe(true)
    flushSync()
    expect(editor.doc.pages[0]!.elements.map((e) => (e as { text?: string }).text)).toEqual([
      'Sewn',
    ])
    expect(editor.doc.name).toBe('Unbenanntes Design')
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Unbenanntes Design')
    expect(ctx.onTitle).not.toHaveBeenCalledWith('Six Moments Sewn', true)
    handle.dispose()
  })

  it('a document made from a template keeps the untitled name', async () => {
    // docs/spec/shell.md, Names never come from a template: the shell's "Untitled …" of the
    // template's kind comes as the blank's name
    const template: Template = {
      id: 'deck-t',
      name: 'Pitch template',
      category: 'presentation',
      tags: [],
      width: 1920,
      height: 1080,
      palette: ['#000'],
      pages: [{ id: 'p1', background: '#fff', elements: [createText({ text: 'Pitch' })] }],
    }
    const templates = {
      index: [template],
      loadCategory: async () => [template],
      load: async () => template,
    }
    const ctx = context({
      template: 'deck-t',
      templates,
      blank: { width: 1920, height: 1080, name: '未命名演示文稿' },
    })
    const handle = await mountEditor(container(), ctx)
    expect(editor.doc.name).toBe('未命名演示文稿')
    expect(ctx.onTitle).toHaveBeenLastCalledWith('未命名演示文稿')
    // the first save brings the first page's title for the shell's suggestion
    const saved = await handle.save()
    expect(saved).toMatchObject({ name: '未命名演示文稿.glad', firstTitle: 'Pitch' })
    // a recovery capture does not
    expect(await handle.save({ background: true })).not.toHaveProperty('firstTitle')
    handle.dispose()
  })

  it('a design file keeps its tab named as the file, and a later rename in the editor reaches it', async () => {
    // saved as Flyer.glad while the document inside still had its untitled name
    const bytes = await writeGlad(createDocument({ width: 300, height: 400 }))
    const file = { id: 'f', name: 'Flyer.glad', bytes, mimeType: '', lastModified: 1 }
    const ctx = context({ file })
    const handle = await mountEditor(container(), ctx)
    expect(ctx.onTitle).not.toHaveBeenCalled()
    editor.mapDocument((doc) => void (doc.name = 'Summer sale'))
    flushSync()
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Summer sale', true)
    handle.dispose()

    // a recovery copy of a named document: the tab only takes a name said to be real
    const named = await writeGlad(createDocument({ name: 'My plan', width: 300, height: 400 }))
    const again = context({ file: { ...file, bytes: named }, unsaved: true })
    const restored = await mountEditor(container(), again)
    editor.mapDocument((doc) => void (doc.name = 'My second plan'))
    flushSync()
    expect(again.onTitle).toHaveBeenLastCalledWith('My second plan', true)
    restored.dispose()
  })

  it('creates a design from a template id', async () => {
    const template: Template = {
      id: 'poster-x',
      name: 'Sale poster',
      category: 'poster',
      tags: [],
      width: 300,
      height: 400,
      palette: ['#000'],
      pages: [{ id: 'p1', background: '#fff', elements: [createText({ text: 'SALE' })] }],
    }
    const load = vi.fn(async () => template)
    const ctx = context({
      template: 'poster-x',
      templates: { index: [template], loadCategory: async () => [template], load },
    })
    const handle = await mountEditor(container(), ctx)
    // the library applies a translation for the reader's language when it has one
    expect(load).toHaveBeenCalledWith('poster-x', 'en')
    // never the template's name (docs/spec/shell.md, Names never come from a template)
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Untitled design')
    expect(editor.doc.width).toBe(300)
    // a copy: new ids, the template data stays untouched
    expect(editor.doc.pages[0].id).not.toBe('p1')
    handle.dispose()
  })

  it('creates a design with every page of a multi-page template', async () => {
    const page = (id: string, text: string) => ({
      id,
      background: '#fff',
      elements: [createText({ text })],
    })
    const template: Template = {
      id: 'deck-multi',
      name: 'Pitch',
      category: 'presentation',
      tags: [],
      width: 1920,
      height: 1080,
      palette: ['#000'],
      pages: [page('p1', 'Cover'), page('p2', 'Agenda'), page('p3', 'Thanks')],
    }
    const templates = {
      index: [template],
      loadCategory: async () => [template],
      load: async () => template,
    }
    const handle = await mountEditor(container(), context({ template: 'deck-multi', templates }))
    expect(
      editor.doc.pages.map((p) => (p.elements[0] as { text?: string } | undefined)?.text),
    ).toEqual(['Cover', 'Agenda', 'Thanks'])
    expect(editor.doc.pages.map((p) => p.id)).not.toContain('p2')
    handle.dispose()
  })

  it('a design from a template is unsaved until its first save, a plain blank is not', async () => {
    // docs/spec/shell.md, Quick access: a never-saved document with content counts as unsaved
    const template: Template = {
      id: 'poster-z',
      name: 'Sale poster',
      category: 'poster',
      tags: [],
      width: 300,
      height: 400,
      palette: ['#000'],
      pages: [{ id: 'p1', background: '#fff', elements: [createText({ text: 'SALE' })] }],
    }
    const templates = {
      index: [template],
      loadCategory: async () => [template],
      load: async () => template,
    }
    const handle = await mountEditor(container(), context({ template: 'poster-z', templates }))
    expect(editor.dirty).toBe(false)
    expect(editor.unsaved).toBe(true)
    handle.saved?.(await handle.save())
    expect(editor.unsaved).toBe(false)
    handle.dispose()
    const blank = await mountEditor(container(), context({ blank: { width: 800, height: 600 } }))
    expect(editor.unsaved).toBe(false)
    blank.dispose()
  })

  it('a design the shell counts as unsaved opens with Save on, until it is saved', async () => {
    // a tab restored with unsaved edits, or a resized copy (docs/spec/shell.md, Quick access)
    const file = {
      id: 'd',
      name: 'Card.glad',
      bytes: await writeGlad(createDocument({ width: 300, height: 400 })),
      mimeType: '',
      lastModified: 1,
    }
    const onDirty = vi.fn()
    const at = container()
    const handle = await mountEditor(at, context({ file, unsaved: true, onDirty }))
    flushSync()
    const state = () => at.querySelector('.save-state')?.textContent?.trim()
    expect(editor.unsaved).toBe(true)
    expect(state()).toBe('Unsaved changes')
    // the shell knows already: opening is no edit
    expect(onDirty).not.toHaveBeenCalled()
    handle.saved?.(await handle.save())
    flushSync()
    expect(editor.unsaved).toBe(false)
    expect(state()).toBe('Saved')
    handle.dispose()
    const kept = await mountEditor(container(), context({ file }))
    expect(editor.unsaved).toBe(false)
    kept.dispose()
  })

  it('creates a design from a template in the language its preview chose', async () => {
    const template: Template = {
      id: 'poster-y',
      name: 'Affiche',
      category: 'poster',
      tags: [],
      width: 300,
      height: 400,
      palette: ['#000'],
      pages: [{ id: 'p1', background: '#fff', elements: [createText({ text: 'SOLDES' })] }],
    }
    const load = vi.fn(async () => template)
    const ctx = context({
      template: 'poster-y',
      templateLang: 'fr',
      templates: { index: [template], loadCategory: async () => [template], load },
    })
    const handle = await mountEditor(container(), ctx)
    // the template's language, not the interface's (docs/spec/shell.md, Preview language)
    expect(load).toHaveBeenCalledWith('poster-y', 'fr')
    expect(editor.doc.pages[0]!.elements.map((e) => (e as { text?: string }).text)).toEqual([
      'SOLDES',
    ])
    handle.dispose()
  })

  it('rejects a file that is not a design', async () => {
    const bytes = new TextEncoder().encode('{"hello":1}')
    const file: OfficeFile = {
      id: 'x',
      name: 'x.glad',
      bytes,
      mimeType: GLADOFFICE_MIME,
      lastModified: 0,
    }
    await expect(mountEditor(container(), context({ file }))).rejects.toThrow('.glad')
  })

  it('a file of a newer minor reports newer to the shell, which keeps it read-only', async () => {
    const entries = gladJsonEntries(createDocument({ name: 'Later', width: 100, height: 100 }))
    const document = JSON.parse(entries.get('document.json')!)
    entries.set('document.json', JSON.stringify({ ...document, minor: 3, slideTimeline: [] }))
    const files: Zippable = { mimetype: [strToU8(GLADOFFICE_MIME), { level: 0 }] }
    for (const [path, text] of entries) files[path] = strToU8(text)
    const file: OfficeFile = {
      id: 'later',
      name: 'later.glad',
      bytes: zipSync(files),
      mimeType: GLADOFFICE_MIME,
      lastModified: 0,
    }
    const onImportReport = vi.fn()
    const handle = await mountEditor(container(), context({ file, onImportReport }))
    expect(onImportReport).toHaveBeenCalledWith({
      compat: [],
      items: [],
      newer: { schema: 6, minor: 3 },
    })
    handle.dispose()
    // a file of this version reports nothing
    onImportReport.mockClear()
    const same: OfficeFile = {
      ...file,
      bytes: await writeGlad(createDocument({ name: 'Now', width: 100, height: 100 })),
    }
    ;(await mountEditor(container(), context({ file: same, onImportReport }))).dispose()
    expect(onImportReport).not.toHaveBeenCalled()
  })

  it('switches language and theme live', async () => {
    const el = container()
    const handle = await mountEditor(el, context())
    expect(el.textContent).toContain('Export')
    await handle.setLang('fr')
    flushSync()
    expect(el.textContent).toContain('Exporter')
    await handle.setLang('de-AT')
    flushSync()
    expect(el.querySelector('.gladoffice-artboard')?.getAttribute('data-theme')).toBe('light')
    handle.setTheme('dark')
    flushSync()
    expect(el.querySelector('.gladoffice-artboard')?.getAttribute('data-theme')).toBe('dark')
    await handle.setLang('en')
    handle.setTheme('light')
    handle.dispose()
  })

  it('the editor root carries the kind of document for its accent and tells the host', async () => {
    for (const [kind, accent] of [
      ['site', 'site'],
      ['app', 'site'],
      ['deck', 'deck'],
      ['design', 'design'],
      // a video takes Video's accent (video.md, 2)
      ['video', 'video'],
    ] as const) {
      const el = container()
      const onDocKind = vi.fn()
      const handle = await mountEditor(
        el,
        context({ blank: { width: 1440, height: 1024, kind }, onDocKind }),
      )
      flushSync()
      expect(el.querySelector('.gladoffice-artboard')?.getAttribute('data-kind')).toBe(accent)
      expect(onDocKind).toHaveBeenLastCalledWith(kind)
      handle.dispose()
    }
  })

  it('a new website with a project has its standard pages on and the project set', async () => {
    const size = { width: 1440, height: 1024 }
    const open = async (kind: 'site' | 'app') => {
      const handle = await mountEditor(
        container(),
        context({ blank: { ...size, kind, project: 'hugo' } }),
      )
      const { site } = editor.doc
      handle.dispose()
      return site
    }
    expect(await open('site')).toEqual({
      standardPages: { article: true, lists: true },
      publish: { github: { repository: '', hugo: true } },
    })
    expect(await open('app')).toBeUndefined()
  })

  it('a blank in a style starts dressed by the design service, and a plain blank when it fails', async () => {
    const startBlank = vi.fn(async (doc: import('./types').ArtboardDocument, style: string) => ({
      doc: { ...doc, pages: doc.pages.map((p) => ({ ...p, background: '#123456' })), name: style },
      refit: [],
      reicon: [],
    }))
    const blank = {
      width: 1296,
      height: 1728,
      kind: 'design' as const,
      name: 'Poster',
      style: 'ukiyo-e',
    }
    const design = { apply: vi.fn(), startBlank }
    let handle = await mountEditor(container(), context({ blank, design }))
    // the service gets the editor's blank on the Title Slide layout: its placeholders show the fonts
    const given = startBlank.mock.calls[0]![0]
    expect(startBlank.mock.calls[0]![1]).toBe('ukiyo-e')
    expect(given.pages[0]!.elements.map((el) => el.type === 'text' && el.placeholder)).toEqual([
      'title',
      'subtitle',
    ])
    expect([editor.doc.width, editor.doc.height]).toEqual([1296, 1728])
    expect(editor.doc.pages[0]!.background).toBe('#123456')
    handle.dispose()
    startBlank.mockRejectedValueOnce(new Error('unknown style ukiyo-e'))
    handle = await mountEditor(container(), context({ blank, design }))
    expect(editor.doc.pages[0]!.background).not.toBe('#123456')
    expect(editor.doc.pages[0]!.elements).toHaveLength(2)
    handle.dispose()
  })

  it('sends Ctrl+S to the host and leaves other pages’ keys alone', async () => {
    const el = container()
    const ctx = context()
    const handle = await mountEditor(el, ctx)
    el.querySelector<HTMLElement>('.artboard-viewport')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }),
    )
    expect(ctx.request).toHaveBeenCalledWith('save')
    handle.dispose()
  })

  it('the end of a show gives the keyboard focus to the canvas', async () => {
    const el = container()
    const handle = await mountEditor(el, context({ blank: { width: 1920, height: 1080 } }))
    ui.presenting = true
    flushSync()
    await vi.waitFor(() => expect(document.querySelector('.present-mode')).not.toBeNull())
    ui.presenting = false
    flushSync()
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(el.querySelector('.artboard-viewport')),
    )
    handle.dispose()
  })

  it('double-clicking a chart opens Edit data', async () => {
    const handle = await mountEditor(container(), context({ blank: { width: 1920, height: 1080 } }))
    const chart = { ...createChart({ type: 'column' }), id: 'sales' }
    editor.addElements([chart])
    editor.clearSelection()
    flushSync()
    expect(document.querySelector('[data-chart-data]')).toBeNull()
    const node = document.querySelector('.artboard-viewport [data-el-id="sales"]')!
    node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    expect(editor.selection).toEqual(['sales'])
    expect(ui.chartData).toBe('sales')
    expect(document.querySelector('[aria-modal="true"] [data-chart-data]')).not.toBeNull()
    // the labelled toolbar button opens the same dialog
    expect(document.querySelector('[data-chart-edit-data]')?.textContent?.trim()).toBe('Edit data')
    // the shown chart started loading its renderer: wait for it and the drawn chart, so the
    // load never outlives this file's environment (a teardown error on a loaded machine)
    await loadChartRenderer()
    flushSync()
    expect(node.querySelector('[data-chart] svg')).not.toBeNull()
    handle.dispose()
  })

  it('cleans up everything on dispose', async () => {
    // listeners added on window/document minus listeners removed, per event type
    const added = new Map<string, number>()
    const track = (target: Window | Document) => {
      const add = target.addEventListener.bind(target) as (...a: unknown[]) => void
      const remove = target.removeEventListener.bind(target) as (...a: unknown[]) => void
      vi.spyOn(target, 'addEventListener').mockImplementation((...a: unknown[]) => {
        added.set(a[0] as string, (added.get(a[0] as string) ?? 0) + 1)
        add(...a)
      })
      vi.spyOn(target, 'removeEventListener').mockImplementation((...a: unknown[]) => {
        added.set(a[0] as string, (added.get(a[0] as string) ?? 0) - 1)
        remove(...a)
      })
    }
    track(window)
    track(document)
    const el = container()
    const handle = await mountEditor(el, context())
    flushSync()
    handle.dispose()
    flushSync()
    expect(el.childElementCount).toBe(0)
    expect([...added].filter(([, n]) => n !== 0)).toEqual([])
  })

  it('closing the editor leaves no view, mode or recording behind for the next document', async () => {
    const handle = await mountEditor(container(), context())
    const stop = vi.fn()
    Object.assign(ui, {
      recording: { stop },
      rehearse: true,
      customShow: 'show',
      sorter: true,
      outline: true,
      reading: true,
      find: 'replace',
      painter: 'sticky',
      drawShape: 'rect',
      pen: 'eraser',
      commentFocus: true,
    })
    handle.dispose()
    expect(stop).toHaveBeenCalledOnce()
    const { dialog, presenting, presenter, recording, rehearse, customShow } = ui
    const { sorter, outline, reading, find, painter, drawShape, pen, commentFocus } = ui
    expect({
      ...{ dialog, presenting, presenter, recording, rehearse, customShow },
      ...{ sorter, outline, reading, find, painter, drawShape, pen, commentFocus },
    }).toEqual({
      dialog: null,
      presenting: false,
      presenter: false,
      recording: null,
      rehearse: false,
      customShow: null,
      sorter: false,
      outline: false,
      reading: false,
      find: null,
      painter: null,
      drawShape: null,
      pen: null,
      commentFocus: false,
    })
  })

  it("the workspace control runs the editor's own history and moves between pages", async () => {
    const handle = await mountEditor(container(), context({ blank: { width: 800, height: 600 } }))
    expect(await handle.undo!()).toBe(false)
    editor.addElements([createText({ id: 'hello', text: 'Hello' })])
    expect(await handle.undo!()).toBe(true)
    expect(editor.doc.pages[0]!.elements.some((element) => element.id === 'hello')).toBe(false)
    expect(await handle.redo!()).toBe(true)
    expect(editor.doc.pages[0]!.elements.some((element) => element.id === 'hello')).toBe(true)
    expect(await handle.redo!()).toBe(false)
    editor.addPage()
    expect(await handle.navigate!({ page: 1 })).toBe(true)
    expect(editor.pageIndex).toBe(0)
    expect(await handle.navigate!({ slide: 2 })).toBe(true)
    expect(editor.pageIndex).toBe(1)
    expect(await handle.navigate!({ slide: 3 })).toBe(false)
    expect(await handle.navigate!({ line: 1 })).toBe(false)
    expect(handle.exportFormats!().map((format) => format.id)).toEqual([
      'pdf',
      'png',
      'zip',
      'handouts',
      'jpeg',
      'svg',
      'html',
      'mp4',
      'webm',
      'gif',
      'apng',
      'webp',
      'hyperframes',
      'remotion',
    ])
    const progress: unknown[] = []
    vi.mocked(exportPdf).mockImplementationOnce(async (_doc, options) => {
      options?.onProgress?.(1, 2)
      options?.onProgress?.(2, 2)
      return new Blob(['%PDF'], { type: 'application/pdf' })
    })
    const pdf = await handle.exportAs!('pdf', { onProgress: (report) => progress.push(report) })
    // still untitled: named after its first page's title, as Save As suggests (shell.md)
    expect(pdf).toMatchObject({ name: 'Hello.pdf', mimeType: 'application/pdf' })
    // each exported page is reported, which keeps a long export alive
    expect(progress).toEqual([
      { done: 1, total: 2 },
      { done: 2, total: 2 },
    ])
    expect(new TextDecoder().decode(pdf.bytes)).toBe('%PDF')
    await expect(handle.exportAs!('xlsx')).rejects.toThrow()
    handle.dispose()
  })

  it('an export through the workspace control never asks about missing fonts', async () => {
    const handle = await mountEditor(container(), context())
    retryDocumentFonts.mockResolvedValueOnce(['Lora'])
    const pdf = (await handle.exportAs!('pdf')) as OfficeFile & { notices?: string[] }
    expect(overlays.dialog).toBeNull()
    expect(pdf.mimeType).toBe('application/pdf')
    expect(pdf.notices).toEqual([expect.stringContaining('Lora')])
    // with every font there is nothing to say
    expect(((await handle.exportAs!('pdf')) as { notices?: string[] }).notices).toBeUndefined()
    handle.dispose()
  })

  it('one editor at a time: mounting again disposes the previous one', async () => {
    const a = container()
    await mountEditor(a, context())
    const b = container()
    const handle = await mountEditor(b, context())
    expect(a.childElementCount).toBe(0)
    expect(b.childElementCount).toBeGreaterThan(0)
    handle.dispose()
  })
})

describe('saving and the unsaved state', () => {
  it('an edit after serialization reaches the host before the write finishes', async () => {
    const onDirty = vi.fn()
    const ctx = context({ onDirty })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'one', text: 'First edit' })])
    flushSync()
    const captured = await handle.save()
    const before = onDirty.mock.calls.length
    editor.addElements([createText({ id: 'two', text: 'Later edit' })])
    flushSync()
    // The host must hear before its asynchronous disk write has completed.
    expect(onDirty.mock.calls.length).toBeGreaterThan(before)
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    handle.saved?.(captured)
    flushSync()
    expect(editor.dirty).toBe(true)
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    expect((await readGlad(captured.bytes)).pages[0]!.elements.map((e) => e.id)).toEqual(['one'])
    const next = await handle.save()
    expect((await readGlad(next.bytes)).pages[0]!.elements.map((e) => e.id)).toEqual(['one', 'two'])
    handle.saved?.(next)
    flushSync()
    expect(editor.dirty).toBe(false)
    expect(next.rev).toBe(2)
    handle.dispose()
  })

  it('Slides: an edit made while a save writes keeps the tab unsaved', async () => {
    // a deck from PowerPoint reports revisions like a design (docs/spec/shell.md, Save state)
    const onEdit = vi.fn()
    const ctx = context({
      onEdit,
      file: {
        id: 'deck',
        name: 'Deck.pptx',
        bytes: new Uint8Array([80, 75]),
        mimeType: 'application/pptx',
        lastModified: 1,
      } as OfficeFile,
      fromPptx: async () => ({
        doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
        report: { compat: [], items: [] },
        loaded() {},
        save: async () => ({ bytes: pptxStub('saved'), skipped: 0 }),
      }),
    })
    const handle = await mountEditor(container(), ctx)
    let n = 0
    const { capture } = await editDuringSave({
      save: () => handle.save(),
      edit: () => {
        editor.addElements([createText({ id: `t${(n += 1)}`, text: 'Typed' })])
        flushSync()
      },
      reported: () => onEdit.mock.lastCall?.[0] ?? 0,
      saved: (file) => {
        handle.saved?.(file, file.rev)
        flushSync()
      },
    })
    expect(capture.rev).toBe(1)
    expect(editor.dirty).toBe(true)
    expect(ctx.onDirty).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('a Slides open and save copy the deck without writing it as JSON', async () => {
    const save = vi.fn(async (_doc: ArtboardDocument) => ({ bytes: pptxStub('saved'), skipped: 0 }))
    const loaded = vi.fn()
    const doc = { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const }
    const ctx = context({
      file: {
        id: 'deck',
        name: 'Deck.pptx',
        bytes: new Uint8Array([80, 75]),
        mimeType: 'application/pptx',
        lastModified: 1,
      } as OfficeFile,
      fromPptx: async () => ({ doc, report: { compat: [], items: [] }, loaded, save }),
    })
    // a deck's pictures are data URLs: as JSON text, 65 MB held the page for over a second
    const stringify = vi.spyOn(JSON, 'stringify')
    const handle = await mountEditor(container(), ctx)
    await handle.save()
    const wholeDecks = stringify.mock.calls.filter(([value]) => Array.isArray(value?.pages))
    stringify.mockRestore()
    expect(wholeDecks).toEqual([])
    const saved = save.mock.calls[0]![0]
    expect(saved).toEqual(JSON.parse(JSON.stringify(editor.documentNow)))
    expect(saved).not.toBe(editor.documentNow)
    expect(loaded.mock.calls[0]![0]).toEqual(saved)
    handle.dispose()
  })

  it("a translated copy of a PowerPoint deck opens as a .pptx, and the deck's file stays", async () => {
    const save = vi.fn(async () => ({ bytes: pptxStub('saved'), skipped: 0 }))
    const saveCopy = vi.fn(async () => ({ bytes: pptxStub('copy'), skipped: 0 }))
    const openNew = vi.fn()
    const deck = {
      ...createDocument({ width: 960, height: 540, name: 'Talk' }),
      kind: 'deck' as const,
    }
    deck.pages[0]!.elements.push(createText({ text: 'Hello' }))
    const ctx = context({
      openNew,
      askAi: async (ask) =>
        JSON.stringify(
          (JSON.parse((ask as { text: string }).text) as { id: string; text: string }[]).map(
            (each) => ({ ...each, text: each.text.toUpperCase() }),
          ),
        ),
      file: {
        id: 'p1',
        name: 'Talk.pptx',
        bytes: pptxStub('opened'),
        mimeType: PPTX_MIME,
        lastModified: 0,
      },
      fromPptx: async () => ({
        doc: deck,
        report: { compat: [], items: [] },
        loaded() {},
        save,
        saveCopy,
      }),
    })
    const handle = await mountEditor(container(), ctx)
    // jsdom loads no fonts
    Object.assign(document.fonts, { load: async () => [] })
    ui.dialog = 'translate'
    flushSync()
    const form = () => document.querySelector<HTMLFormElement>('.translate-document form')
    await vi.waitFor(() => expect(form()).toBeTruthy())
    form()!.requestSubmit()
    await vi.waitFor(() => expect(openNew).toHaveBeenCalledOnce())
    const file = openNew.mock.calls[0]![0] as OfficeFile
    expect(file.name).toMatch(/^Talk-\w+\.pptx$/)
    expect(file.mimeType).toBe(PPTX_MIME)
    expect(saveCopy).toHaveBeenCalledOnce()
    expect(save).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('a long PowerPoint import shows the slide it is on over the loading screen', async () => {
    const box = container()
    const onOpeningProgress = vi.fn()
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const seen: (string | null)[] = []
    const status = () => box.querySelector('[role="status"]')
    const ctx = context({
      onOpeningProgress,
      file: {
        id: 'deck',
        name: 'Deck.pptx',
        bytes: new Uint8Array([80, 75]),
        mimeType: 'application/pptx',
        lastModified: 1,
      } as OfficeFile,
      fromPptx: async (_bytes, _name, progress) => {
        // a quick first slide shows nothing: a small deck keeps the loading screen alone
        progress?.(1, 3)
        seen.push(status()?.textContent ?? null)
        now += 300
        progress?.(2, 3)
        seen.push(status()?.textContent ?? null)
        expect(status()?.querySelector('button')).toBeNull()
        progress?.(3, 3)
        seen.push(status()?.textContent ?? null)
        return {
          doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
          report: { compat: [], items: [] },
          loaded() {},
          save: async () => ({ bytes: pptxStub('saved'), skipped: 0 }),
        }
      },
    })
    await mountEditor(box, ctx)
    expect(seen).toEqual([null, 'Opening slide 2 of 3…', 'Opening slide 3 of 3…'])
    expect(onOpeningProgress.mock.calls).toEqual([[true], [false]])
    expect(status()).toBeNull()
  })

  it('an edit made while a pptx save is written stays unsaved and reaches the host', async () => {
    let release!: () => void
    const written: string[][] = []
    const onDirty = vi.fn()
    const ctx = context({
      onDirty,
      file: {
        id: 'deck',
        name: 'Deck.pptx',
        bytes: new Uint8Array([80, 75]),
        mimeType: 'application/pptx',
        lastModified: 1,
      } as OfficeFile,
      fromPptx: async () => ({
        doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
        report: { compat: [], items: [] },
        loaded() {},
        // the worker save: slow for a large deck
        save: async (doc) => {
          written.push(doc.pages[0]!.elements.map((e) => e.id))
          await new Promise<void>((resolve) => (release = resolve))
          return { bytes: pptxStub('saved'), skipped: 0 }
        },
      }),
    })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'one', text: 'One' })])
    flushSync()
    const saving = handle.save()
    await Promise.resolve()
    const reports = onDirty.mock.calls.length
    // the user keeps typing while the deck is written
    editor.addElements([createText({ id: 'two', text: 'Two' })])
    flushSync()
    // the host hears of the edit before the save resolves, so it keeps the tab unsaved
    expect(onDirty.mock.calls.length).toBeGreaterThan(reports)
    release()
    const capture = await saving
    flushSync()
    expect(written).toEqual([['one']])
    expect(editor.dirty).toBe(true)
    expect(capture.rev).toBe(1)
    handle.dispose()
  })

  it('a deck opened from PowerPoint exports PowerPoint onto its own file, keeping what it cannot edit', async () => {
    // a chart the editor shows as a picture is still a chart in the file (pptx-mapping.md):
    // Export › PowerPoint writes through the same save onto the original as Save does
    const save = vi.fn(async () => ({
      bytes: pptxStub('onto the original'),
      skipped: 1,
      workbooks: 2,
    }))
    const toPptx = vi.fn(async () => ({ bytes: pptxStub('a new file'), skipped: 0 }))
    const ctx = context({
      toPptx,
      file: {
        id: 'd',
        name: 'Deck.pptx',
        bytes: new Uint8Array([80, 75]),
        mimeType: '',
        lastModified: 1,
      },
      fromPptx: async () => ({
        doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
        report: { compat: [], items: [] },
        loaded() {},
        save,
      }),
    })
    const handle = await mountEditor(container(), ctx)
    expect(handle.exportFormats?.().map((format) => format.id)).toContain('pptx')
    const file = await handle.exportAs!('pptx')
    expect(save).toHaveBeenCalledTimes(1)
    expect(toPptx).not.toHaveBeenCalled()
    expect(pptxPayload(file.bytes)).toBe('onto the original')
    // the dialog's toast goes to whoever asked for the file
    expect(file.notices).toEqual([
      '1 elements could not be exported to PowerPoint. ' +
        'Changed charts keep only their values in Excel, without formulas or other sheets: 2',
    ])
    handle.dispose()
  })

  it('a slide show exported as PowerPoint is a presentation', async () => {
    const type = (kind: string) =>
      `application/vnd.openxmlformats-officedocument.presentationml.${kind}.main+xml`
    const show = zipSync({
      '[Content_Types].xml': strToU8(
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="${type('slideshow')}"/></Types>`,
      ),
      '_rels/.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
      ),
      'ppt/presentation.xml': strToU8('<p:presentation/>'),
    })
    const ctx = context({
      file: { id: 'd', name: 'Show.ppsx', bytes: show, mimeType: '', lastModified: 1 },
      fromPptx: async () => ({
        doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
        report: { compat: [], items: [] },
        loaded() {},
        save: async () => ({ bytes: show, skipped: 0 }),
      }),
    })
    const handle = await mountEditor(container(), ctx)
    const types = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['[Content_Types].xml']!)
    expect(types((await handle.exportAs!('pptx')).bytes)).toContain(type('presentation'))
    expect(types((await handle.save()).bytes)).toContain(type('slideshow'))
    handle.dispose()
  })

  it('saving onto a PowerPoint file says how many objects it could not hold', async () => {
    const ctx = context({
      file: {
        id: 'd',
        name: 'Deck.pptx',
        bytes: new Uint8Array([80, 75]),
        mimeType: '',
        lastModified: 1,
      },
      fromPptx: async () => ({
        doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
        report: { compat: [], items: [] },
        loaded() {},
        save: async () => ({ bytes: pptxStub('saved'), skipped: 1, pictures: pictures.shift() }),
      }),
    })
    // each save names what no save before has: here one more object, and the equation only once
    const pictures = [1, 0]
    const handle = await mountEditor(container(), ctx)
    const shown = () => lastToast()?.text ?? null
    clearToast()
    await handle.save({ background: true })
    expect(shown()).toBeNull()
    await handle.save()
    expect(shown()).toBe(
      '2 elements could not be exported to PowerPoint. ' +
        'Saved to PowerPoint as pictures, no longer editable there: 1',
    )
    handle.dispose()
  })

  it('saving onto a PowerPoint file says when it plays animations as others', async () => {
    const ctx = context({
      file: {
        id: 'd',
        name: 'Deck.pptx',
        bytes: new Uint8Array([80, 75]),
        mimeType: '',
        lastModified: 1,
      },
      fromPptx: async () => ({
        doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
        report: { compat: [], items: [] },
        loaded() {},
        // the saver names a loss once: what a recovery capture lost is not in the next notice
        save: async () => ({
          bytes: pptxStub('saved'),
          skipped: 0,
          workbooks: writes ? 0 : 1,
          effects: writes++ ? [] : ['typewriter', 'count-up'],
        }),
      }),
    })
    let writes = 0
    const handle = await mountEditor(container(), ctx)
    clearToast()
    await handle.save({ background: true })
    expect(lastToast()?.text ?? null).toBeNull()
    await handle.save()
    expect(lastToast()?.text).toBe(
      'PowerPoint plays 2 animation effects as others or leaves them out. ' +
        'Changed charts keep only their values in Excel, without formulas or other sheets: 1',
    )
    clearToast()
    await handle.save()
    expect(lastToast()?.text ?? null).toBeNull()
    handle.dispose()
  })

  it('a save the host never confirms leaves the design unsaved', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'hello', text: 'Hello' })])
    flushSync()
    // the host captures, then the write fails or the user cancels Save As
    await handle.save()
    flushSync()
    expect(editor.dirty).toBe(true)
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    handle.dispose()
  })

  it('a capture reads the committed document before it awaits', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'one', text: 'One' })])
    flushSync()
    const capturing = handle.save()
    editor.addElements([createText({ id: 'two', text: 'Two' })])
    flushSync()
    const capture = await capturing
    expect((await readGlad(capture.bytes)).pages[0]!.elements.map((e) => e.id)).toEqual(['one'])
    expect(capture.rev).toBe(1)
    handle.dispose()
  })

  it('a template music clip that arrives while a save writes keeps the design unsaved', async () => {
    const onEdit = vi.fn()
    const ctx = context({ onEdit, blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'one', text: 'One' })])
    flushSync()
    const saving = handle.save()
    const reports = onEdit.mock.calls.length
    // a late clip joins the step that made the document, as template music does
    editor.amendFrom(editor.doc, (d) => void (d.name = 'With music'))
    flushSync()
    handle.saved?.(await saving)
    flushSync()
    expect(onEdit.mock.calls.length).toBeGreaterThan(reports)
    expect(editor.dirty).toBe(true)
    handle.dispose()
  })

  it('a display-only change during a save does not keep the design unsaved', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'hello', text: 'Hello' })])
    flushSync()
    const saving = handle.save()
    // a measured text height, as the canvas writes it
    editor.mapDocument((d) => void (d.pages[0]!.elements[0]!.height = 31), { noHistory: true })
    handle.saved?.(await saving)
    flushSync()
    expect(editor.dirty).toBe(false)
    handle.dispose()
  })

  it('an unchanged design serializes the same bytes every time', async () => {
    const handle = await mountEditor(container(), context())
    const first = await handle.save({ background: true })
    await new Promise((resolve) => setTimeout(resolve, 5))
    const second = await handle.save({ background: true })
    expect(new TextDecoder().decode(second.bytes)).toBe(new TextDecoder().decode(first.bytes))
    handle.dispose()
  })

  it('a PowerPoint tab and Save As keep the extension of its own file', async () => {
    const deck = (name: string) =>
      context({
        file: { id: 'd', name, bytes: new Uint8Array([80, 75]), mimeType: '', lastModified: 1 },
        fromPptx: async () => ({
          doc: {
            ...createDocument({ width: 960, height: 540, name: 'Deck' }),
            kind: 'deck' as const,
          },
          report: { compat: [], items: [] },
          loaded() {},
          save: async () => ({ bytes: pptxStub('saved'), skipped: 0 }),
        }),
      })
    for (const name of ['Deck.pptm', 'Deck.ppsx', 'Deck.pptx']) {
      const ctx = deck(name)
      const handle = await mountEditor(container(), ctx)
      expect(ctx.onTitle).toHaveBeenLastCalledWith(name)
      const format = handle.saveFormats!()[0]!
      expect(format.extensions).toEqual([name.split('.').pop()])
      const saved = await handle.save({ format: format.id })
      expect(saved.name).toBe(name)
      expect(saved.mimeType).toBe(format.mimeType)
      handle.dispose()
    }
  })

  it('Save As pptx from a pptm writes no VBA project and pptm keeps it', async () => {
    const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate')
    const VBA = 'http://schemas.microsoft.com/office/2006/relationships/vbaProject'
    // a .pptm as PowerPoint writes one: the VBA project, its relationship and content types
    const pptm = zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml"/></Types>',
      ),
      'ppt/presentation.xml': strToU8('<p:presentation/>'),
      'ppt/_rels/presentation.xml.rels': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${VBA}" Target="vbaProject.bin"/></Relationships>`,
      ),
      'ppt/vbaProject.bin': new Uint8Array([1, 2, 3]),
    })
    const ctx = context({
      file: { id: 'd', name: 'Deck.pptm', bytes: pptm, mimeType: '', lastModified: 1 },
      fromPptx: async () => ({
        doc: {
          ...createDocument({ width: 960, height: 540, name: 'Deck' }),
          kind: 'deck' as const,
        },
        report: { compat: [], items: [] },
        loaded() {},
        save: async () => ({ bytes: pptm, skipped: 0 }),
      }),
    })
    const handle = await mountEditor(container(), ctx)
    expect(handle.saveFormats!().find((format) => format.id === 'pptx')?.notice).toBe('macros')
    const pptx = await handle.save({ format: 'pptx' })
    expect(pptx.name).toBe('Deck.pptx')
    const parts = unzipSync(pptx.bytes)
    expect(Object.keys(parts).some((name) => /vbaProject/i.test(name))).toBe(false)
    expect(strFromU8(parts['[Content_Types].xml']!)).not.toMatch(/macroEnabled|vbaProject/)
    // the macro-enabled type keeps them
    const kept = await handle.save({ format: 'pptm' })
    expect(Object.keys(unzipSync(kept.bytes))).toContain('ppt/vbaProject.bin')
    // Export › Project file says the macros are not saved
    expect(ui.macros).toBe(true)
    const glad = await handle.exportAs!('glad')
    expect((glad as { notices?: string[] }).notices).toContain(
      'Macros are not saved in this format.',
    )
    handle.dispose()
    expect(ui.macros).toBe(false)
  })

  it('a slide or design text edit is captured as typed and stays open', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'note', text: 'Draft' })])
    editor.startTextEdit('note')
    editor.setEditedText('note', [{ runs: [{ text: 'A long paragraph typed so far' }] }])
    flushSync()
    const file = await handle.save({ background: true })
    flushSync()
    const saved = await readGlad(file.bytes)
    expect(saved.pages[0]!.elements.find((e) => e.id === 'note')).toMatchObject({
      text: 'A long paragraph typed so far',
    })
    // the capture neither closed the edit nor ended its undo step
    expect(editor.editingTextId).toBe('note')
    editor.setEditedText('note', [{ runs: [{ text: 'A long paragraph typed so far, and more' }] }])
    editor.stopTextEdit()
    // the whole edit, before and after the capture, is one undo step
    editor.undo()
    expect(editor.doc.pages[0]!.elements.find((e) => e.id === 'note')).toMatchObject({
      text: 'Draft',
    })
    handle.dispose()
  })

  it('a background (recovery) capture leaves the design unsaved', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    editor.addElements([createText({ id: 'hello', text: 'Hello' })])
    flushSync()
    const file = await handle.save({ background: true })
    flushSync()
    expect((await readGlad(file.bytes)).pages[0]!.elements).toHaveLength(1)
    expect(editor.dirty).toBe(true)
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    handle.dispose()
  })
})

describe('PowerPoint 97 and OpenDocument presentations', () => {
  const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  const ODP_MIME = 'application/vnd.oasis.opendocument.presentation'
  const legacy = (name: string): OfficeFile => ({
    id: 'old',
    name,
    bytes: new Uint8Array([0xd0, 0xcf]),
    mimeType: 'application/vnd.ms-powerpoint',
    lastModified: 1,
  })
  const imported = () => ({
    doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
    report: { compat: [], items: [] },
    loaded() {},
    save: async () => ({ bytes: pptxStub('saved'), skipped: 0 }),
  })

  /**
   * A fake round trip: the "pptx" is a minimal PowerPoint package holding the JSON list of the
   * first slide's element ids, the converter writes that list behind a `PPT:` or `ODP:` marker
   * (in a compound file's header, or a ZIP with the OpenDocument mimetype) and reads it back.
   */
  const roundTrip = () => {
    const encode = (value: string) => {
      const text = new TextEncoder().encode(value)
      if (value.startsWith('PPT:')) return new Uint8Array([...CFB, ...text])
      if (value.startsWith('ODP:'))
        return zipSync({ mimetype: [strToU8(ODP_MIME), { level: 0 }], marker: text })
      return text
    }
    const decode = (bytes: Uint8Array) =>
      bytes[0] === 0x50
        ? strFromU8(unzipSync(bytes)['marker']!)
        : new TextDecoder().decode(bytes[0] === CFB[0] ? bytes.subarray(CFB.length) : bytes)
    const fromPptx = vi.fn(async (bytes: Uint8Array, name: string) => {
      const doc = { ...createDocument({ width: 960, height: 540, name }), kind: 'deck' as const }
      doc.pages[0]!.elements = (JSON.parse(pptxPayload(bytes)) as string[]).map((id) =>
        createText({ id, text: id }),
      )
      return {
        doc,
        report: { compat: [], items: [] },
        loaded() {},
        save: async (saved: typeof doc) => ({
          bytes: pptxStub(JSON.stringify(saved.pages[0]!.elements.map((e) => e.id))),
          skipped: 0,
        }),
      }
    })
    const convertToPptx = vi.fn(async (bytes: Uint8Array, from: string) => {
      const text = decode(bytes)
      expect(text.startsWith(`${from.toUpperCase()}:`)).toBe(true)
      return pptxStub(text.slice(4))
    })
    const convertFromPptx = vi.fn(
      async (
        bytes: Uint8Array,
        to: 'ppt' | 'odp',
        options: { onProgress?: (phase: 'download' | 'start' | 'convert') => void },
      ) => {
        options.onProgress?.('convert')
        return encode(`${to.toUpperCase()}:${pptxPayload(bytes)}`)
      },
    )
    const file = (name: string, ids: string[] = ['title']): OfficeFile => ({
      id: 'old',
      name,
      bytes: encode(`${name.split('.').pop()!.toUpperCase()}:${JSON.stringify(ids)}`),
      mimeType: 'application/vnd.ms-powerpoint',
      lastModified: 1,
    })
    const converter = {
      fromPptx,
      convertToPptx,
      convertFromPptx,
      canConvertFromPptx: async () => true,
    }
    return { converter, file, fromPptx, convertToPptx, convertFromPptx, decode }
  }

  it('a .ppt opens through the converter and keeps its name, id and format', async () => {
    const box = container()
    const seen: { from: string; progress: string | null; cancel: boolean }[] = []
    const onOpeningProgress = vi.fn()
    const fake = roundTrip()
    const ctx = context({
      ...fake.converter,
      file: fake.file('Old.ppt'),
      onOpeningProgress,
      convertToPptx: async (bytes, from, options) => {
        options.onProgress?.('download', 0.5)
        seen.push({
          from,
          progress: box.querySelector('[role="status"]')?.textContent ?? null,
          cancel: !!box.querySelector('[role="status"] button'),
        })
        return fake.convertToPptx(bytes, from)
      },
    })
    const handle = await mountEditor(box, ctx)
    expect(seen).toEqual([{ from: 'ppt', progress: expect.stringContaining('50'), cancel: true }])
    expect(onOpeningProgress.mock.calls).toEqual([[true], [false]])
    expect(fake.fromPptx).toHaveBeenCalledWith(expect.any(Uint8Array), 'Old', expect.any(Function))
    expect(pptxPayload(fake.fromPptx.mock.calls[0]![0])).toBe('["title"]')
    expect(box.querySelector('[role="status"]')).toBeNull()
    // the tab names the file itself, and Save as type starts on its format
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Old.ppt')
    expect(handle.saveFormats?.().map((format) => format.id)).toEqual(['pptx', 'ppt', 'odp'])
    // Save writes the .ppt back, under the file's own id
    editor.addElements([createText({ id: 'edit', text: 'Edit' })])
    flushSync()
    const onProgress = vi.fn()
    const saved = await handle.save({ onProgress })
    expect(saved).toMatchObject({ id: 'old', name: 'Old.ppt' })
    expect(saved.mimeType).toBe('application/vnd.ms-powerpoint')
    expect(fake.decode(saved.bytes)).toBe('PPT:["title","edit"]')
    expect(onProgress).toHaveBeenCalled()
    handle.saved?.(saved)
    expect((await handle.save()).name).toBe('Old.ppt')
    handle.dispose()
  })

  it('a legacy file with macros never saves over itself without the macros caution', async () => {
    // docs/spec/conversions.md, 11, A legacy file with macros: a ppt's VBAInfoAtom says
    // fHasMacros, and the converted pptx has no VBA project
    const fake = roundTrip()
    const u32 = (value: number) => [value, 0, 0, 0]
    const vbaInfo = (hasMacros: number) => [
      ...[0x0f, 0x00, 0xff, 0x03, ...u32(0x14)],
      ...[0x02, 0x00, 0x00, 0x04, ...u32(0x0c)],
      ...[...u32(3), ...u32(hasMacros), ...u32(2)],
    ]
    for (const hasMacros of [1, 0]) {
      const opened = fake.file('Old.ppt')
      const onSaveAsFirst = vi.fn()
      const ctx = context({
        ...fake.converter,
        file: { ...opened, bytes: new Uint8Array([...opened.bytes, ...vbaInfo(hasMacros)]) },
        onSaveAsFirst,
        convertToPptx: async () => pptxStub('["title"]'),
      })
      const handle = await mountEditor(container(), ctx)
      const formats = handle.saveFormats!()
      expect(formats.map((format) => format.id)).toEqual(['pptx', 'ppt', 'odp'])
      expect(onSaveAsFirst).toHaveBeenCalledTimes(hasMacros)
      expect(formats.every((format) => format.macros === (hasMacros ? true : undefined))).toBe(true)
      expect(ui.macros).toBe(!!hasMacros)
      handle.dispose()
    }
  })

  it('a converter answer that is not the chosen format is never saved', async () => {
    const fake = roundTrip()
    for (const name of ['Old.ppt', 'Talk.odp']) {
      const ctx = context({
        ...fake.converter,
        file: fake.file(name),
        convertFromPptx: async () => new TextEncoder().encode('not a presentation'),
      })
      const handle = await mountEditor(container(), ctx)
      await expect(handle.save()).rejects.toThrow(
        `The presentation converter did not return a usable ${name.split('.').pop()} file.`,
      )
      handle.dispose()
    }
  })

  it('a .ppt the converter cannot write back opens as a new .pptx', async () => {
    const fake = roundTrip()
    for (const canConvertFromPptx of [async () => false, undefined]) {
      const ctx = context({ ...fake.converter, canConvertFromPptx, file: fake.file('Old.ppt') })
      const handle = await mountEditor(container(), ctx)
      expect(ctx.onTitle).toHaveBeenLastCalledWith('Old.pptx')
      const saved = await handle.save()
      expect(saved.name).toBe('Old.pptx')
      expect(saved.id).not.toBe('old')
      expect(pptxPayload(saved.bytes)).toBe('["title"]')
      expect(handle.saveFormats?.().map((format) => format.id)).toEqual(['pptx'])
      handle.dispose()
    }
  })

  it('a Keynote file opens through the converter as a new .pptx', async () => {
    const fake = roundTrip()
    const ctx = context({ ...fake.converter, file: fake.file('Talk.key') })
    const handle = await mountEditor(container(), ctx)
    expect(fake.convertToPptx.mock.calls[0]![1]).toBe('key')
    // never written back as Keynote: a new file, saved as .pptx
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Talk.pptx')
    const saved = await handle.save()
    expect(saved.name).toBe('Talk.pptx')
    expect(saved.id).not.toBe('old')
    expect(pptxPayload(saved.bytes)).toBe('["title"]')
    expect(handle.saveFormats?.().map((format) => format.id)).toEqual(['pptx', 'ppt', 'odp'])
  })

  it('a converted drawing opens as a design with one page per drawing page', async () => {
    for (const name of ['Plan.vsdx', 'Plan.vsd', 'Flyer.pub']) {
      const format = name.split('.').pop()!
      const convertToPptx = vi.fn(async (_bytes: Uint8Array, _from: string) => pptxStub('drawing'))
      // two drawing pages become two slides, at the slide size
      const fromPptx = vi.fn(async (_bytes: Uint8Array, title: string) => {
        const doc = {
          ...createDocument({ width: 1123, height: 794, name: title }),
          kind: 'deck' as const,
        }
        doc.pages.push({ ...doc.pages[0]!, id: 'second' })
        return { ...imported(), doc }
      })
      const onDocKind = vi.fn()
      const ctx = context({
        fromPptx,
        convertToPptx,
        onDocKind,
        file: { ...legacy(name), id: 'drawing', mimeType: 'application/octet-stream' },
      })
      const handle = await mountEditor(container(), ctx)
      expect(convertToPptx.mock.calls[0]![1]).toBe(format)
      expect(onDocKind).toHaveBeenLastCalledWith('design')
      // a new design: saved as .glad under a new id, never written back as the drawing
      const saved = await handle.save()
      const base = name.replace(/\.\w+$/, '')
      expect(saved.name).toBe(`${base}.glad`)
      expect(saved.id).not.toBe('drawing')
      const doc = await readGlad(saved.bytes)
      expect(doc).toMatchObject({ kind: 'design', width: 1123, height: 794 })
      expect(doc.pages).toHaveLength(2)
      handle.dispose()
    }
  })

  it('a Keynote, Visio or Publisher import reports the product it came from', async () => {
    // a .ppt and .odp say PowerPoint, as a .pptx does: no product of their own
    for (const [name, source] of [
      ['Talk.key', 'Keynote'],
      ['Talk.ppt', undefined],
      ['Talk.odp', undefined],
    ] as const) {
      const fake = roundTrip()
      const onImportReport = vi.fn()
      const ctx = context({ ...fake.converter, file: fake.file(name), onImportReport })
      const handle = await mountEditor(container(), ctx)
      expect(onImportReport.mock.calls[0]![0].source, name).toBe(source)
      handle.dispose()
    }
    for (const [name, source] of [
      ['Plan.vsdx', 'Visio'],
      ['Plan.vsd', 'Visio'],
      ['Flyer.pub', 'Publisher'],
    ] as const) {
      const onImportReport = vi.fn()
      const ctx = context({
        fromPptx: vi.fn(async () => imported()),
        convertToPptx: vi.fn(async () => pptxStub('drawing')),
        onImportReport,
        file: { ...legacy(name), mimeType: 'application/octet-stream' },
      })
      const handle = await mountEditor(container(), ctx)
      expect(onImportReport.mock.calls[0]![0].source, name).toBe(source)
      handle.dispose()
    }
  })

  it('a recovery capture of a .ppt is a .ppt that reopens with the edit', async () => {
    const fake = roundTrip()
    const box = container()
    const first = await mountEditor(
      box,
      context({ ...fake.converter, file: fake.file('Talk.odp') }),
    )
    editor.addElements([createText({ id: 'edit', text: 'Edit' })])
    flushSync()
    const recovery = await first.save({ background: true })
    expect(recovery).toMatchObject({ id: 'old', name: 'Talk.odp' })
    expect(fake.decode(recovery.bytes)).toBe('ODP:["title","edit"]')
    // a background capture shows no progress over the editor
    expect(box.querySelector('[role="status"]')).toBeNull()
    first.dispose()
    // the shell restores the tab from the copy: it opens as the file itself
    const ctx = context({ ...fake.converter, file: recovery })
    const again = await mountEditor(container(), ctx)
    expect(fake.convertToPptx).toHaveBeenLastCalledWith(recovery.bytes, 'odp', expect.anything())
    expect(editor.doc.pages[0]!.elements.map((e) => e.id)).toEqual(['title', 'edit'])
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Talk.odp')
    expect(await again.save()).toMatchObject({ id: 'old', name: 'Talk.odp' })
    again.dispose()
  })

  it('a .ppt saved as .pptx keeps saving .pptx', async () => {
    const fake = roundTrip()
    const handle = await mountEditor(
      container(),
      context({ ...fake.converter, file: fake.file('Old.ppt') }),
    )
    const asPptx = await handle.save({ format: 'pptx' })
    expect(asPptx).toMatchObject({ name: 'Old.pptx', id: 'old' })
    expect(pptxPayload(asPptx.bytes)).toBe('["title"]')
    const converted = fake.convertFromPptx.mock.calls.length
    handle.saved?.({ ...asPptx, id: 'saved' })
    const next = await handle.save()
    expect(next).toMatchObject({ name: 'Old.pptx', id: 'saved' })
    expect(fake.convertFromPptx).toHaveBeenCalledTimes(converted)
    handle.dispose()
  })

  it('a cancelled conversion fails the opening', async () => {
    const box = container()
    const ctx = context({
      file: legacy('Talk.odp'),
      fromPptx: async () => imported(),
      convertToPptx: (_bytes, _from, { signal }) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          ),
        ),
    })
    const opening = mountEditor(box, ctx)
    await vi.waitFor(() => expect(box.querySelector('[role="status"] button')).not.toBeNull())
    box.querySelector<HTMLButtonElement>('[role="status"] button')!.click()
    await expect(opening).rejects.toMatchObject({
      name: 'AbortError',
      message: 'The presentation conversion was cancelled.',
    })
    expect(box.querySelector('[role="status"]')).toBeNull()
  })

  it('without the converter a .ppt says so in the interface language', async () => {
    const ctx = context({
      file: legacy('Old.ppt'),
      fromPptx: async () => imported(),
      convertToPptx: async () => {
        throw new ConverterUnavailable()
      },
    })
    await expect(mountEditor(container(), ctx)).rejects.toThrow(
      'Opening .ppt and .odp files needs the office converter, which is not available here.',
    )
  })
})

describe('Save as type for PowerPoint decks', () => {
  /** a compound file's header: Slides checks what the converter writes as .ppt */
  const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
  const deck = (): OfficeFile => ({
    id: 'deck',
    name: 'Talk.pptx',
    bytes: new Uint8Array([80, 75]),
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    lastModified: 1,
  })
  const imported = () => ({
    doc: { ...createDocument({ width: 960, height: 540 }), kind: 'deck' as const },
    report: { compat: [], items: [] },
    loaded() {},
    save: async () => ({ bytes: pptxStub('saved'), skipped: 0 }),
  })

  it('Save as type offers .ppt and .odp only when the converter can write them', async () => {
    const withConverter = await mountEditor(
      container(),
      context({
        file: deck(),
        fromPptx: async () => imported(),
        canConvertFromPptx: async () => true,
      }),
    )
    expect(withConverter.saveFormats?.().map((format) => format.id)).toEqual(['pptx', 'ppt', 'odp'])
    expect(withConverter.saveFormats?.().find((f) => f.id === 'ppt')?.notice).toBe('converter')
    withConverter.dispose()
    const without = await mountEditor(
      container(),
      context({
        file: deck(),
        fromPptx: async () => imported(),
        canConvertFromPptx: async () => false,
      }),
    )
    expect(without.saveFormats?.().map((format) => format.id)).toEqual(['pptx'])
    without.dispose()
  })

  it('saving as .ppt converts the deck and later saves keep .ppt', async () => {
    const converted: { to: string; payload: string }[] = []
    const onProgress = vi.fn()
    const handle = await mountEditor(
      container(),
      context({
        file: deck(),
        fromPptx: async () => imported(),
        canConvertFromPptx: async () => true,
        convertFromPptx: async (bytes, to, options) => {
          options.onProgress?.('convert', 0.5)
          converted.push({ to, payload: pptxPayload(bytes) })
          return new Uint8Array(OLE)
        },
      }),
    )
    const asPpt = await handle.save({ format: 'ppt', onProgress })
    expect(converted).toEqual([{ to: 'ppt', payload: 'saved' }])
    expect(onProgress).toHaveBeenCalled()
    expect(asPpt.name).toBe('Talk.ppt')
    expect(asPpt.mimeType).toBe('application/vnd.ms-powerpoint')
    expect([...asPpt.bytes]).toEqual(OLE)
    handle.saved?.(asPpt)
    // the next save stays in the chosen format
    expect((await handle.save()).name).toBe('Talk.ppt')
    expect(converted).toHaveLength(2)
    // back to PowerPoint's own format
    expect((await handle.save({ format: 'pptx' })).name).toBe('Talk.pptx')
    handle.dispose()
  })

  it('saving as .ppt or .odp says what PowerPoint cannot hold, once the file is made', async () => {
    let works = false
    const handle = await mountEditor(
      container(),
      context({
        file: deck(),
        fromPptx: async () => ({
          ...imported(),
          save: async () => ({ bytes: pptxStub('saved'), skipped: works ? 0 : 2 }),
        }),
        canConvertFromPptx: async () => true,
        convertFromPptx: async () => {
          if (!works) throw new Error('stopped')
          return new Uint8Array(OLE)
        },
      }),
    )
    clearToast()
    await expect(handle.save({ format: 'ppt' })).rejects.toThrow('stopped')
    expect(lastToast()?.text ?? null).toBeNull()
    works = true
    await handle.save({ format: 'ppt' })
    expect(lastToast()?.text).toBe('2 elements could not be exported to PowerPoint')
    handle.dispose()
  })

  it('a deck saved as .ppt reopens as a .ppt that keeps saving .ppt', async () => {
    const converted: Uint8Array[] = []
    const handle = await mountEditor(
      container(),
      context({
        file: deck(),
        fromPptx: async () => imported(),
        canConvertFromPptx: async () => true,
        convertFromPptx: async (bytes) => {
          converted.push(bytes)
          return new Uint8Array([...OLE, 1])
        },
      }),
    )
    const asPpt = await handle.save({ format: 'ppt' })
    handle.dispose()
    // the shell reopens the tab on the saved file
    const convertToPptx = vi.fn(async () => pptxStub('converted'))
    const ctx = context({
      file: asPpt,
      fromPptx: async () => imported(),
      convertToPptx,
      canConvertFromPptx: async () => true,
      convertFromPptx: async () => new Uint8Array([...OLE, 2]),
    })
    const reopened = await mountEditor(container(), ctx)
    expect(convertToPptx).toHaveBeenCalledWith(asPpt.bytes, 'ppt', expect.anything())
    expect(ctx.onTitle).toHaveBeenLastCalledWith(expect.stringMatching(/\.ppt$/))
    const saved = await reopened.save()
    expect(saved).toMatchObject({ id: 'deck', name: 'Talk.ppt' })
    expect([...saved.bytes]).toEqual([...OLE, 2])
    reopened.dispose()
  })
})
