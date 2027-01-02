// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { flushSync, mount, unmount } from 'svelte'
import {
  buildBlankDocx,
  DEFAULT_SECTION,
  parseDocx,
  TOTAL_PAGES_MARK,
} from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { isPhasedContentPending, setContentPhased } from '@gladoffice/docs-core/phased-content'
import { appendStreamedNodes } from '../src/renderer/file-load'
import { mountPagination, type PaginationContext } from '../src/renderer/pagination-controller'
import Pagination from '../src/web-svelte/Pagination.svelte'

vi.mock('react', () => {
  throw new Error('Pagination must load without React')
})

const disposals: (() => void)[] = []
const editors: Editor[] = []
const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts')
const originalRangeRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
let fonts: EventTarget
let fontsReady: { promise: Promise<FontFaceSet>; resolve: (value: FontFaceSet) => void }
let parsed: Awaited<ReturnType<typeof parseDocx>>

beforeAll(async () => {
  parsed = await parseDocx(await buildBlankDocx())
})

beforeEach(() => {
  vi.useFakeTimers()
  fonts = new EventTarget()
  let resolve!: (value: FontFaceSet) => void
  const promise = new Promise<FontFaceSet>((done) => {
    resolve = done
  })
  fontsReady = { promise, resolve }
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(fonts, { status: 'loading', ready: fontsReady.promise }),
  })
  // jsdom has no layout. Each paragraph is one measured line in this fixture.
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value(this: Range) {
      const node = this.commonAncestorContainer
      const element = node instanceof Element ? node : node.parentElement
      const paragraph = element?.closest('p')
      return paragraph ? [paragraph.getBoundingClientRect()] : []
    },
  })
})

afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  for (const editor of editors.splice(0)) editor.destroy()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts)
  else Reflect.deleteProperty(document, 'fonts')
  if (originalRangeRects)
    Object.defineProperty(Range.prototype, 'getClientRects', originalRangeRects)
  else Reflect.deleteProperty(Range.prototype, 'getClientRects')
  document.body.replaceChildren()
})

const paragraph = (text: string) => ({
  type: 'docParagraph',
  content: [{ type: 'text', text }],
})

async function fixture(count: number, blockHeight = 500) {
  const scroller = document.body.appendChild(document.createElement('div'))
  scroller.className = 'editor-scroll'
  const wrap = scroller.appendChild(document.createElement('div'))
  wrap.className = 'page-wrap'
  const editor = new Editor({
    element: wrap.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: Array.from({ length: count }, (_, i) => paragraph(`Page ${i + 1}`)),
    },
  })
  editors.push(editor)
  const pm = editor.view.dom
  const rect = (top: number, height: number) => new DOMRect(0, top, 624, height)
  vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(() => rect(0, 500))
  vi.spyOn(pm, 'getBoundingClientRect').mockImplementation(() =>
    rect(0, pm.children.length * blockHeight + 192),
  )
  const onMeasure = vi.fn()
  const measureSingleFlow = <T>(element: HTMLElement, fn: () => T): T => {
    onMeasure()
    for (const [index, child] of [...element.children].entries()) {
      if (child instanceof HTMLElement && child.tagName === 'P') {
        child.getBoundingClientRect = () => rect(96 + index * blockHeight, blockHeight)
      }
    }
    return fn()
  }
  const context = {
    scroller,
    editor,
    doc: { parsed, filePath: null, fileName: 'Pages.docx', hash: '' },
    section: DEFAULT_SECTION,
    sections: [],
    zoom: 100,
    canvasTop: 96,
    effTopSingle: 96,
    effBottomSingle: 96,
    viewMode: 'print',
    readMode: false,
    hasVertical: false,
    colMode: 'none',
    mirrorMargins: false,
    titlePg: false,
    evenOddHf: false,
    sectionEnds: () => new Set(),
    endnoteItems: [],
    pendingWatermarkImage: null,
    watermarkDirty: false,
    singleFirstContentH: undefined,
    singleHfPx: { headerPx: 0, footerPx: 0 },
    comments: [],
    measureSingleFlow,
    hfHeightsOf: () => [],
    colGeomsFor: (geoms) => geoms,
    blockMetaOf: () => undefined,
    pageFootnotesOf: (_blocks, slices) => slices.map(() => []),
    hfResolveAt: () => ({ value: null, owner: 0 }),
    editNote: vi.fn(),
    setPageInfo: vi.fn(),
    setLastPageNo: vi.fn(),
    setEndnotesAreaTop: vi.fn(),
    setGapNoteIds: vi.fn(),
    setHfMeasureEpoch: vi.fn(),
    setLayoutFields: vi.fn(),
    pageLayoutRef: { current: null },
    locateCaretPageRef: { current: vi.fn() },
    dirtyRef: { current: false },
    marginHandlersRef: { current: {} },
  } satisfies PaginationContext
  return {
    context: context as PaginationContext,
    editor,
    scroller,
    measureSingleFlow: onMeasure,
    setHfMeasureEpoch: context.setHfMeasureEpoch,
  }
}

it('beneathText follows the last vertical line on each canvas page', async () => {
  const { context, editor } = await fixture(2)
  context.doc = { ...context.doc!, parsed: { ...parsed, footnoteProps: { pos: 'beneathText' } } }
  context.section = { ...DEFAULT_SECTION, textDirection: 'btLr' }
  context.hasVertical = true
  const flow = { mode: 'btLr' as const, linePx: 900 }
  context.pageFootnotesOf = () =>
    ['A', 'B'].map((text) => [{ id: text, no: 1, text, height: 20, flow }])
  context.setFootnotesArea = vi.fn()
  disposals.push(mountPagination(context))
  const first = editor.view.dom.querySelector<HTMLElement>('.page-gap-notes')!
  expect(first.style.left).toBe('596px')
  expect(context.setFootnotesArea).toHaveBeenCalledWith([expect.objectContaining({ left: 596 })])
})

it('Docs pagination measures the owning editor and preserves page slices after edits', async () => {
  const other = await fixture(1)
  const own = await fixture(3)
  const original = other.editor.getJSON()
  disposals.push(mountPagination(own.context))
  expect(own.context.pageLayoutRef.current?.slices).toHaveLength(3)
  expect(
    own.context.pageLayoutRef.current?.blocks.every((block) =>
      own.editor.view.dom.contains(block.el ?? null),
    ),
  ).toBe(true)
  expect(other.editor.view.dom.querySelector('.page-gap')).toBeNull()
  own.editor.commands.setContent({ type: 'doc', content: [paragraph('Edited page')] })
  await vi.advanceTimersByTimeAsync(1000)
  expect(own.context.pageLayoutRef.current?.slices).toHaveLength(1)
  expect(own.editor.getText()).toBe('Edited page')
  expect(other.editor.getJSON()).toEqual(original)
})

it('a drawing in the first-page header keeps its page position when the header pushes the body', async () => {
  const { context, editor } = await fixture(1)
  const bodyTop = 140
  // The first-page header reaches 140px from the page top. The default header
  // fits within the declared 96px margin.
  context.canvasTop = bodyTop
  context.titlePg = true
  context.singleHfPx = {
    headerPx: 0,
    footerPx: 0,
    firstHeaderPx: bodyTop - (DEFAULT_SECTION.headerDist ?? 720) / 15,
  }
  const pageY = 200
  context.hfResolveAt = (_section, kind, variant) => ({
    value: null,
    owner: 0,
    images:
      kind === 'header' && variant === 'first'
        ? [{ dataUrl: 'data:,', floating: true, posVRel: 'page', posYPx: pageY }]
        : undefined,
  })
  disposals.push(mountPagination(context))
  const drawing = editor.view.dom.querySelector<HTMLElement>('.page-hf-float-img')!
  expect(bodyTop + parseFloat(drawing.style.top)).toBe(pageY)
})

it('a border measured from the text goes around the header of a page that has one', async () => {
  const { context, editor } = await fixture(2)
  context.section = {
    ...DEFAULT_SECTION,
    marginTop: 1440,
    headerDist: 720,
    pageBorder: true,
    pageBorderProps: { offsetFrom: 'text', spacePt: 0, widthPt: 0.75 },
  }
  context.titlePg = true
  context.hfResolveAt = (_section, kind, variant) => ({
    value: kind === 'header' && variant === 'first' ? { text: 'Title' } : null,
    owner: 0,
  })
  disposals.push(mountPagination(context))
  const boxes = editor.view.dom
    .closest('.page-wrap')!
    .querySelectorAll<HTMLElement>('.page-border-overlay')
  const [first, second] = [...boxes].map((box) => parseFloat(box.style.top))
  // the second page's body starts at 0 here, so that its paper starts at -96; it has no header
  expect([first!, second! + 96].map(Math.round)).toEqual([47, 95])
})

it("a footer's floating drawing stands on every page, a paragraph's from the top of the footer", async () => {
  const { context, editor } = await fixture(2)
  context.canvasTop = 96
  context.singleHfPx = { headerPx: 0, footerPx: 30 }
  const drawing = { dataUrl: 'data:,', floating: true }
  context.hfResolveAt = (_section, kind) => ({
    value: null,
    owner: 0,
    images:
      kind === 'footer'
        ? [
            { ...drawing, posVRel: 'page', posYPx: 900 },
            { ...drawing, posVRel: 'paragraph', posYPx: 5 },
          ]
        : undefined,
  })
  disposals.push(mountPagination(context))
  const tops = [...editor.view.dom.querySelectorAll<HTMLElement>('.page-hf-float-img')].map(
    (el) => 96 + Number(/-?[\d.]+(?=px)/.exec(el.style.top)![0]),
  )
  const footerTop = (DEFAULT_SECTION.pageHeight - (DEFAULT_SECTION.footerDist ?? 720)) / 15 - 30
  expect(tops).toEqual([900, footerTop + 5, 900, footerTop + 5])
})

it('a pass goes on behind blocks with footnotes that did not change', async () => {
  const { context, editor } = await fixture(12)
  context.blockMetaOf = () => ({ footnoteExtraPx: 30 })
  // the gaps between the pages take no room in the measured flow
  context.measureSingleFlow = (pm, fn) => {
    pm.querySelectorAll('p').forEach((p, i) => {
      p.getBoundingClientRect = () => new DOMRect(0, 96 + i * 500, 624, 500)
    })
    return fn()
  }
  disposals.push(mountPagination(context))
  const debug = () =>
    (window as unknown as { __pageDebug: { resumePasses: number } }).__pageDebug.resumePasses
  const before = debug()
  editor.commands.insertContentAt(editor.state.doc.content.size, paragraph('One more'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(debug()).toBeGreaterThan(before)
})

it('a pass makes no header, footer or notes again for the pages that stay as they were', async () => {
  const { context, editor } = await fixture(4)
  // the gaps between the pages take no room in the measured flow
  context.measureSingleFlow = (pm, fn) => {
    pm.querySelectorAll('p').forEach((p, i) => {
      p.getBoundingClientRect = () => new DOMRect(0, 96 + i * 500, 624, 500)
    })
    return fn()
  }
  context.hfResolveAt = () => ({ value: { text: 'On every page' }, owner: 0 })
  context.pageFootnotesOf = (_blocks, slices) =>
    slices.map((_, i) => [{ id: String(i), no: i + 1, text: 'A note', height: 20 }])
  disposals.push(mountPagination(context))
  const drawn = () => [...editor.view.dom.querySelectorAll('.page-gap-hf, .page-gap-notes')]
  const before = drawn()
  expect(before).toHaveLength(9)
  const make = vi.spyOn(document, 'createElement')
  fonts.dispatchEvent(new Event('loadingdone'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(context.setLayoutFields).toHaveBeenCalledTimes(2)
  const made = make.mock.results.filter(({ value }) =>
    /page-gap-(hf|notes)/.test((value as HTMLElement).className),
  )
  expect(made).toHaveLength(0)
  expect(drawn()).toEqual(before)
})

it.each([
  ['', 'stay'],
  [` of ${TOTAL_PAGES_MARK}`, 'are made again'],
])('one more page: the headers "Page %s" of the others %s', async (total) => {
  const { context, editor } = await fixture(4)
  context.measureSingleFlow = (pm, fn) => {
    pm.querySelectorAll('p').forEach((p, i) => {
      p.getBoundingClientRect = () => new DOMRect(0, 96 + i * 500, 624, 500)
    })
    return fn()
  }
  const text = `Page${total}`
  context.hfResolveAt = () => ({ value: { text }, owner: 0 })
  disposals.push(mountPagination(context))
  const drawn = () => [...editor.view.dom.querySelectorAll('.page-gap-hf')]
  const before = drawn()
  expect(before.length).toBeGreaterThan(2)
  const pages = vi.mocked(context.setLastPageNo).mock.lastCall
  editor.commands.insertContentAt(editor.state.doc.content.size, [
    paragraph('One more'),
    paragraph('And one'),
  ])
  await vi.advanceTimersByTimeAsync(1000)
  expect(vi.mocked(context.setLastPageNo).mock.lastCall).not.toEqual(pages)
  const after = drawn()
  expect(after.length).toBeGreaterThan(before.length)
  expect(before.filter((strip) => after.includes(strip))).toHaveLength(total ? 0 : before.length)
  if (total) expect(new Set(after.map((strip) => strip.textContent)).size).toBe(1)
})

it('Docs pagination disposes listeners, timers and late font callbacks', async () => {
  const own = await fixture(3)
  const dispose = mountPagination(own.context)
  disposals.push(dispose)
  own.editor.commands.insertContent('Pending edit')
  fonts.dispatchEvent(new Event('loadingdone'))
  dispose()
  const measurements = own.measureSingleFlow.mock.calls.length
  const lastPage = vi.mocked(own.context.setLastPageNo).mock.calls.length
  const pageInfo = vi.mocked(own.context.setPageInfo).mock.calls.length
  fontsReady.resolve(document.fonts)
  fonts.dispatchEvent(new Event('loadingdone'))
  own.scroller.dispatchEvent(new Event('scroll'))
  own.editor.commands.insertContent('After disposal')
  await vi.advanceTimersByTimeAsync(2000)
  expect(own.measureSingleFlow).toHaveBeenCalledTimes(measurements)
  expect(own.context.setLastPageNo).toHaveBeenCalledTimes(lastPage)
  expect(own.context.setPageInfo).toHaveBeenCalledTimes(pageInfo)
  expect(own.setHfMeasureEpoch).not.toHaveBeenCalled()
})

it('Docs pagination waits behind another tab and lays out what changed when the tab is back', async () => {
  let resized = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  const own = await fixture(3)
  disposals.push(mountPagination(own.context))
  const box = vi.mocked(own.scroller.getBoundingClientRect)
  const shownBox = own.scroller.getBoundingClientRect()
  const passes = own.measureSingleFlow.mock.calls.length

  box.mockImplementation(() => new DOMRect(0, 0, 0, 0))
  fonts.dispatchEvent(new Event('loadingdone'))
  own.editor.commands.setContent({ type: 'doc', content: [paragraph('Edited page')] })
  await vi.advanceTimersByTimeAsync(2000)
  expect(own.measureSingleFlow).toHaveBeenCalledTimes(passes)
  expect(own.setHfMeasureEpoch).not.toHaveBeenCalled()
  expect(own.context.pageLayoutRef.current?.slices).toHaveLength(3)

  box.mockImplementation(() => shownBox)
  resized()
  await vi.advanceTimersByTimeAsync(2000)
  expect(own.setHfMeasureEpoch).toHaveBeenCalledTimes(1)
  expect(own.context.pageLayoutRef.current?.slices).toHaveLength(1)
})

it('Docs pagination measures the whole document as soon as a streamed open settles', async () => {
  const own = await fixture(1)
  disposals.push(mountPagination(own.context))
  const { editor } = own
  const queued: (() => void)[] = []
  let clock = 0
  // a slow clock keeps every chunk at the minimum size, so the tail lands in many chunks
  const now = () => (clock += 1000)
  setContentPhased(
    {
      owner: editor.view,
      setContent: (doc) => editor.commands.setContent(doc as never),
      appendNodes: (nodes) => appendStreamedNodes(editor, nodes),
      isDestroyed: () => editor.isDestroyed,
      resetHistory: () => {},
      setLoading: () => {},
      getDirty: () => false,
      setDirty: () => {},
    },
    {
      type: 'doc',
      content: Array.from({ length: 200 }, (_, i) => paragraph(`Page ${i + 1}`)),
    },
    (cb) => queued.push(cb),
    now,
  )
  // one paced pass while the tail streams; the next chunk arms the next paced pass
  queued.shift()?.()
  await vi.advanceTimersByTimeAsync(1000)
  queued.shift()?.()
  while (queued.length > 0) queued.shift()?.()
  expect(isPhasedContentPending(editor.view)).toBe(false)
  await vi.advanceTimersByTimeAsync(0)
  expect(own.context.pageLayoutRef.current?.blocks).toHaveLength(200)
})

it.each([
  ['Docs paginates a growing tail when its mounted prefix doubles and when it finishes', false],
  ['Docs defers width follow-ups while the document tail is still streaming', true],
])('%s', async (_name, mixedWidths) => {
  const { context, editor } = await fixture(1, 24)
  if (mixedWidths) {
    const section = {
      startType: 'nextPage' as const,
      titlePg: false,
      sectPrXml: '',
      headerRefs: {},
      footerRefs: {},
    }
    context.sections = [
      { ...section, firstBlockIndex: 0, lastBlockIndex: 55, settings: DEFAULT_SECTION },
      {
        ...section,
        firstBlockIndex: 56,
        lastBlockIndex: 199,
        settings: { ...DEFAULT_SECTION, marginLeft: DEFAULT_SECTION.marginLeft + 720 },
      },
    ]
  }
  context.sectionEnds = () => new Set([editor.view.dom.querySelector('[data-idx="55"]')])
  disposals.push(mountPagination(context))
  const queued: (() => void)[] = []
  let clock = 0
  setContentPhased(
    {
      owner: editor.view,
      setContent: (doc) => editor.commands.setContent(doc as never),
      appendNodes: (nodes) => appendStreamedNodes(editor, nodes),
      isDestroyed: () => editor.isDestroyed,
      resetHistory: () => {},
      setLoading: () => {},
      getDirty: () => false,
      setDirty: () => {},
    },
    {
      type: 'doc',
      content: Array.from({ length: 200 }, (_, i) => ({
        ...paragraph(`Page ${i + 1}`),
        attrs: { docxIndex: i },
      })),
    },
    (cb) => queued.push(cb),
    () => (clock += 1000),
  )
  const advanceTail = (count: number) => {
    while (editor.state.doc.childCount < count) queued.shift()!()
  }
  advanceTail(72)
  await vi.advanceTimersByTimeAsync(301)
  expect(context.pageLayoutRef.current?.blocks).toHaveLength(72)
  if (mixedWidths) {
    const first = editor.view.dom.querySelector<HTMLElement>('[data-idx="0"]')
    const second = editor.view.dom.querySelector<HTMLElement>('[data-idx="56"]')
    const wide = parseFloat(first?.style.getPropertyValue('--doc-content-w') ?? '')
    const narrow = parseFloat(second?.style.getPropertyValue('--doc-content-w') ?? '')
    expect(wide - narrow).toBe(48)
  }

  advanceTail(80)
  await vi.advanceTimersByTimeAsync(2000)
  expect(context.pageLayoutRef.current?.blocks).toHaveLength(72)

  advanceTail(144)
  await vi.advanceTimersByTimeAsync(2000)
  expect(context.pageLayoutRef.current?.blocks).toHaveLength(144)

  advanceTail(200)
  expect(context.pageLayoutRef.current?.blocks).toHaveLength(200)
  expect(editor.getText()).toContain('Page 200')
})

it('Docs Svelte pagination shares canvas layout and releases it on disposal', async () => {
  const own = await fixture(3)
  const instance = mount(Pagination, { target: own.scroller, props: { context: own.context } })
  flushSync()
  expect(own.context.pageLayoutRef.current?.slices).toHaveLength(3)
  own.editor.commands.setContent({ type: 'doc', content: [paragraph('One remaining page')] })
  await vi.advanceTimersByTimeAsync(1000)
  expect(own.context.pageLayoutRef.current?.slices).toHaveLength(1)
  await unmount(instance)
  const measurements = own.measureSingleFlow.mock.calls.length
  fontsReady.resolve(document.fonts)
  fonts.dispatchEvent(new Event('loadingdone'))
  own.editor.commands.insertContent('After unmount')
  await vi.advanceTimersByTimeAsync(2000)
  expect(own.measureSingleFlow).toHaveBeenCalledTimes(measurements)
  expect(own.setHfMeasureEpoch).not.toHaveBeenCalled()
})

it('a vertical endnote stands beside the last canvas line', async () => {
  const { context } = await fixture(1)
  context.section = { ...DEFAULT_SECTION, textDirection: 'btLr' }
  context.hasVertical = true
  const flow = { mode: 'btLr' as const, linePx: 864 }
  context.endnoteItems = [{ id: '1', no: 1, text: 'End', height: 20, flow }]
  disposals.push(mountPagination(context))
  expect(context.setEndnotesAreaTop).toHaveBeenCalledWith([
    { left: 596, top: 96, width: 36, height: 864, items: context.endnoteItems, separator: true },
  ])
})

it('a long vertical endnote continues at line edges on full canvas pages', async () => {
  const { context, editor } = await fixture(1)
  context.section = {
    ...DEFAULT_SECTION,
    textDirection: 'tbRl',
    pageHeight: 816 * 15,
    pageWidth: 816 * 15,
  }
  context.hasVertical = true
  const flow = { mode: 'tbRl' as const, linePx: 624 }
  context.endnoteItems = [
    {
      id: '1',
      no: 1,
      text: 'Long',
      height: 1300,
      flow,
      lineEndsPx: Array.from({ length: 12 }, (_, i) => (i + 1) * 100),
    },
  ]
  disposals.push(mountPagination(context))
  expect(context.setEndnotesAreaTop).toHaveBeenCalledWith([
    expect.objectContaining({
      left: 104,
      width: 116,
      separator: true,
      items: [expect.objectContaining({ fromPx: 0, height: 100 })],
    }),
    expect.objectContaining({
      left: 120,
      width: 600,
      separator: false,
      items: [expect.objectContaining({ fromPx: 100, height: 600 })],
    }),
    expect.objectContaining({
      left: 120,
      width: 600,
      separator: false,
      items: [expect.objectContaining({ fromPx: 700, height: 600 })],
    }),
  ])
  expect(editor.view.dom.querySelectorAll('.page-gap')).toHaveLength(2)
})
