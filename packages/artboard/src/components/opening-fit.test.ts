// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fit each kind comes up with: a new file, an opened file, a template taking the whole
// document over, another page at a preview width, Resize; and the view a remount keeps
// (docs/spec/editors/design-editing.md, The fit a document comes up with). The canvas
// measures 1200 × 700.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../mount'
import { editor, FIT_TIGHT_MARGIN } from '../store/editorStore.svelte'
import type { ArtboardDocument, DocKind, Template } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { closeEditor, cmd, stubBrowser } from './test-editor'
import { useTemplate } from './panels/templates'
import { preview } from './responsive/preview.svelte'
import { fitCanvas } from './actions'
import { ui } from './uiState.svelte'
import ResizeDialog from './dialogs/ResizeDialog.svelte'
import type { Reply } from '@gladoffice/platform'
import type { TemplateLibrary } from './config'
import { createArtboardAgentSurface } from '../agent/surface'
import { rolesTemplate } from '../agent/test-deck'

vi.mock('./config', async (original) => ({
  ...(await original<object>()),
  getEditorConfig: () => ({}),
}))

let size = { width: 1200, height: 700 }
/** the resize callbacks by the element they observe */
const observers = new Map<Element, () => void>()

beforeAll(() => {
  stubBrowser()
  globalThis.ResizeObserver = class {
    #cb: () => void
    constructor(cb: () => void) {
      this.#cb = cb
    }
    observe(el: Element) {
      observers.set(el, this.#cb)
    }
    unobserve() {}
    disconnect() {}
  } as never
})
beforeEach(() => {
  size = { width: 1200, height: 700 }
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.height)
})
afterEach(() => {
  closeEditor()
  preview.reset()
  ui.sorter = false
  ui.dialog = null
  observers.clear()
  vi.restoreAllMocks()
})

/** Fit width & height of a `w` × `h` page in the canvas (editorStore, fitAllZoom) */
const whole = (w: number, h: number) => {
  const z = (across: number, down: number) =>
    Math.min((size.width - across * 2) / w, (size.height - down * 2) / h)
  return Math.max(z(56, FIT_TIGHT_MARGIN), z(FIT_TIGHT_MARGIN, 56))
}
/** a video's frame, with the preview stage's 24 px margin */
const frame = (w: number, h: number) => Math.min((size.width - 48) / w, (size.height - 48) / h)

const KINDS: {
  kind: DocKind
  name: string
  fit: string
  category: string
  width: number
  height: number
  zoom: () => number
}[] = [
  {
    kind: 'design',
    name: 'design',
    fit: 'fit width & height',
    category: 'poster',
    width: 794,
    height: 1123,
    zoom: () => whole(794, 1123),
  },
  {
    kind: 'deck',
    name: 'slides deck',
    fit: 'fit width & height',
    category: 'presentation',
    width: 1920,
    height: 1080,
    zoom: () => whole(1920, 1080),
  },
  {
    kind: 'video',
    name: 'video',
    fit: 'fit width & height',
    category: 'poster',
    width: 1920,
    height: 1080,
    zoom: () => frame(1920, 1080),
  },
  {
    kind: 'site',
    name: 'website',
    fit: 'fit viewport',
    category: 'website',
    width: 1440,
    height: 3000,
    // the Desktop screen, 900 px high
    zoom: () => whole(1440, 900),
  },
  {
    kind: 'app',
    name: 'app',
    fit: 'fit viewport',
    category: 'mobile-app',
    width: 390,
    height: 2000,
    // the Phone screen, 844 px high
    zoom: () => whole(390, 844),
  },
]

async function mount(kind: DocKind, width = 1080, height = 1080) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: { settings: { get: async (_: string, d: unknown) => d, set: async () => {} } },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    blank: { width, height, kind },
  } as unknown as ArtboardEditorContext)
  flushSync()
  return handle
}

/** a zoom the user chose */
function zoomByHand() {
  editor.setViewport(0.37, { x: 3, y: 4 })
  expect(editor.isFitted()).toBe(false)
}

const docOf = (kind: DocKind, width: number, height: number, pages = 1): ArtboardDocument => {
  const doc = { ...createDocument({ width, height }), kind }
  doc.pages = Array.from({ length: pages }, () => ({
    ...createPage(),
    elements: [createShape({ shapeId: 'rect' })],
  }))
  return doc
}

const templateOf = (category: string, width: number, height: number): Template => ({
  id: `t-${category}`,
  name: 't',
  category,
  tags: [],
  width,
  height,
  palette: [],
  pages: [{ ...createPage(), elements: [createShape({ shapeId: 'rect' })] }],
})

describe('the fit a document comes up with', () => {
  for (const { kind, name, fit, category, width, height, zoom } of KINDS) {
    it(`a new ${name} comes up with ${fit}`, async () => {
      const handle = await mount(kind, width, height)
      expect(editor.doc.kind ?? 'design').toBe(kind)
      expect(editor.zoom).toBeCloseTo(zoom())
      expect(editor.isFitted()).toBe(true)
      handle.dispose()
    })

    it(`an opened ${name} comes up with ${fit}`, async () => {
      const handle = await mount(kind)
      zoomByHand()
      editor.loadDoc(docOf(kind, width, height))
      flushSync()
      expect(editor.zoom).toBeCloseTo(zoom())
      expect(editor.isFitted()).toBe(true)
      handle.dispose()
    })

    it(`${kind === 'app' ? 'an' : 'a'} ${name} that takes a template again comes up with ${fit}`, async () => {
      const handle = await mount(kind, width, height)
      zoomByHand()
      // the same size: only the replaced content, never the size, brings the fit
      await useTemplate(templateOf(category, width, height), 'design')
      flushSync()
      expect(editor.doc.kind ?? 'design').toBe(kind)
      expect(editor.zoom).toBeCloseTo(zoom())
      handle.dispose()
    })
  }

  it("a website that takes an app template comes up with the app's screen, not the old preview's", async () => {
    const handle = await mount('site', 1440, 3000)
    // Laptop: 1024 × 768
    preview.set(1024)
    preview.setHeight(768)
    flushSync()
    await useTemplate(templateOf('mobile-app', 390, 844), 'design')
    flushSync()
    expect(editor.doc.kind).toBe('app')
    expect(preview.active).toBe(false)
    expect(editor.zoom).toBeCloseTo(whole(390, 844))
    handle.dispose()
  })

  it('another page at a preview width comes up with fit viewport at that width', async () => {
    const handle = await mount('site')
    editor.loadDoc(docOf('site', 1440, 3000, 2))
    flushSync()
    // Phone: 390 × 844
    preview.set(390)
    preview.setHeight(844)
    flushSync()
    zoomByHand()
    editor.setPageIndex(1)
    flushSync()
    expect(editor.zoom).toBeCloseTo(whole(390, 844))
    expect(editor.fitMode).toBe('viewport')
    handle.dispose()
  })

  it('a canvas fitted at a preview width fits again as it resizes; a zoom by hand stays', async () => {
    const handle = await mount('site', 1440, 3000)
    preview.set(390)
    preview.setHeight(844)
    flushSync()
    fitCanvas('viewport')
    const resize = observers.get(cmd('canvas.marquee')!)!
    size = { width: 900, height: 500 }
    resize()
    expect(editor.zoom).toBeCloseTo(whole(390, 844))
    zoomByHand()
    size = { width: 1200, height: 700 }
    resize()
    expect(editor.zoom).toBe(0.37)
    handle.dispose()
  })

  it('back from Slide Sorter the deck keeps the zoom the user chose', async () => {
    const handle = await mount('deck', 1920, 1080)
    editor.setViewport(1.5, { x: 10, y: 20 })
    ui.sorter = true
    flushSync()
    ui.sorter = false
    flushSync()
    expect(cmd('canvas.marquee')).not.toBeNull()
    expect(editor.zoom).toBe(1.5)
    expect(editor.pan).toEqual({ x: 10, y: 20 })
    handle.dispose()
  })

  /** Resize to A4, landscape or (`portrait`) as it is, and Apply */
  async function resizeA4(portrait = false) {
    ui.dialog = 'resize'
    const dialog = render(ResizeDialog)
    flushSync()
    await tick()
    await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-preset="a4"]')!)
    if (!portrait)
      await fireEvent.click(
        [...document.querySelectorAll<HTMLButtonElement>('.segment')].find(
          (b) => b.textContent!.trim() === 'Landscape',
        )!,
      )
    await fireEvent.click(document.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!)
    flushSync()
    dialog.unmount()
  }

  it("Resize comes up with the kind's fit at the new size", async () => {
    const handle = await mount('design', 794, 1123)
    zoomByHand()
    await resizeA4()
    expect([editor.doc.width, editor.doc.height]).toEqual([1123, 794])
    expect(editor.zoom).toBeCloseTo(whole(1123, 794))
    // undoing Resize comes up with the fit of the size it goes back to, and redoing it too
    zoomByHand()
    editor.undo()
    flushSync()
    expect(editor.zoom).toBeCloseTo(whole(794, 1123))
    zoomByHand()
    editor.redo()
    flushSync()
    expect(editor.zoom).toBeCloseTo(whole(1123, 794))
    handle.dispose()
  })

  it('Resize at the same size changes nothing: undoing the edit before it keeps the zoom', async () => {
    const handle = await mount('design', 794, 1123)
    editor.addElements([createShape({ shapeId: 'rect' })])
    flushSync()
    zoomByHand()
    await resizeA4(true)
    expect(editor.zoom).toBe(0.37)
    editor.undo()
    flushSync()
    expect(editor.page.elements).toHaveLength(0)
    expect(editor.zoom).toBe(0.37)
    handle.dispose()
  })

  it('a template that leaves the document as it was keeps the zoom', async () => {
    const handle = await mount('deck', 1920, 1080)
    // the store skips a result the same as the document (sameTree): no change, no fit
    const skip = vi.spyOn(editor, 'mapDocument').mockImplementation(() => {})
    const opened = editor.opened
    zoomByHand()
    await useTemplate(templateOf('presentation', 1920, 1080), 'design')
    flushSync()
    expect(editor.opened).toBe(opened)
    expect(editor.zoom).toBe(0.37)
    skip.mockRestore()
    handle.dispose()
  })

  it('undoing a template applied at the same size keeps the zoom', async () => {
    const handle = await mount('deck', 1920, 1080)
    await useTemplate(templateOf('presentation', 1920, 1080), 'design')
    flushSync()
    zoomByHand()
    editor.undo()
    flushSync()
    expect(editor.zoom).toBe(0.37)
    handle.dispose()
  })

  it('a size change without a history step of its own fits (a section collapsed after Resize, then undo)', async () => {
    const handle = await mount('deck', 1920, 1080)
    editor.loadDoc(docOf('deck', 1920, 1080, 2))
    editor.addSection('A')
    flushSync()
    editor.resizeDoc(1080, 1080, true)
    flushSync()
    editor.setPageIndex(1)
    editor.collapseSections(true)
    flushSync()
    zoomByHand()
    editor.undo()
    flushSync()
    expect(editor.doc.width).toBe(1920)
    expect(editor.zoom).toBeCloseTo(whole(1920, 1080))
    handle.dispose()
  })

  it("the size chooser's undo and redo come up with the fit", async () => {
    const handle = await mount('design', 794, 1123)
    editor.resizeDoc(1080, 1080, true)
    flushSync()
    expect(editor.zoom).toBeCloseTo(whole(1080, 1080))
    zoomByHand()
    editor.undo()
    flushSync()
    expect(editor.zoom).toBeCloseTo(whole(794, 1123))
    zoomByHand()
    editor.redo()
    flushSync()
    expect(editor.zoom).toBeCloseTo(whole(1080, 1080))
    handle.dispose()
  })
})

describe('the fit after an AI change of the whole document or its size', () => {
  const sunrise = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
  const { pages, ...meta } = sunrise
  const library: TemplateLibrary = {
    index: [meta],
    loadCategory: async (category) =>
      category === sunrise.category ? [{ ...meta, pageCount: pages.length }] : [],
    load: async () => structuredClone(sunrise),
  }
  let agent: ReturnType<typeof createArtboardAgentSurface>
  async function agentRun() {
    agent = createArtboardAgentSurface({ templates: library, decide: async () => null })
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    value(await agent.inspect({}))
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    let n = 0
    return async (name: string, input: Record<string, unknown>) => {
      const result = value(
        await agent.execute({ runId: 'r', call: { id: `c${++n}`, name, input } }),
      )
      flushSync()
      return JSON.parse(result.output) as Record<string, unknown>
    }
  }

  it('write_content comes up with the fit', async () => {
    // the template's fonts load before its text is fitted (keep/measure.ts)
    Object.assign(document.fonts, { load: async () => [] })
    const handle = await mount('deck', 1920, 1080)
    const call = await agentRun()
    zoomByHand()
    const written = await call('write_content', {
      template: 'sunrise',
      pages: [
        { role: 'title', title: 'Forest walks' },
        { role: 'closing', title: 'Bye' },
      ],
    })
    expect(written).toMatchObject({ applied: true })
    expect(editor.zoom).toBeCloseTo(whole(1920, 1080))
    handle.dispose()
  })

  it('resizeDocument comes up with the fit of the new size, and so does undoing the run it was merged into', async () => {
    const handle = await mount('deck', 1920, 1080)
    const call = await agentRun()
    await call('design_apply', { ops: [{ op: 'resizeDocument', width: 1080, height: 1080 }] })
    expect(editor.zoom).toBeCloseTo(whole(1080, 1080))
    await call('set_slide_notes', { page: 0, text: 'Hi' })
    await agent.endRun({ runId: 'r' })
    zoomByHand()
    await agent.undoRun({ runId: 'r' })
    flushSync()
    expect(editor.doc.width).toBe(1920)
    expect(editor.zoom).toBeCloseTo(whole(1920, 1080))
    handle.dispose()
  })

  it('restoring a review snapshot of another size comes up with its fit', async () => {
    const handle = await mount('design', 794, 1123)
    const call = await agentRun()
    await call('design_check', { snapshot: true })
    await call('design_apply', { ops: [{ op: 'resizeDocument', width: 1123, height: 794 }] })
    zoomByHand()
    expect(await call('design_check', { restore: true })).toMatchObject({ restored: true })
    expect(editor.zoom).toBeCloseTo(whole(794, 1123))
    handle.dispose()
  })

  it('apply_template keeping the content comes up with the fit', async () => {
    const handle = await mount('deck', 1920, 1080)
    editor.loadDoc(docOf('deck', 1920, 1080, 2))
    flushSync()
    const call = await agentRun()
    zoomByHand()
    expect(await call('apply_template', { id: 'sunrise' })).toMatchObject({ keptContent: true })
    expect(editor.zoom).toBeCloseTo(whole(1920, 1080))
    handle.dispose()
  })

  it('write_design comes up with the fit, at a preview width too', async () => {
    const handle = await mount('site', 1440, 3000)
    preview.set(390)
    flushSync()
    const call = await agentRun()
    zoomByHand()
    await call('write_design', {
      document: { name: 'Bakery', pages: [{ elements: [{ type: 'text', text: 'Fresh bread' }] }] },
    })
    expect(preview.active).toBe(false)
    expect(editor.zoom).toBeCloseTo(whole(1440, 900))
    handle.dispose()
  })
})
