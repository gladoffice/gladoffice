// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Make page responsive, Add auto layout and the preview handles (docs/spec/editors.md, Auto
// layout and breakpoints; docs/spec/auto-layout.md, Converter).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { CanvasElement, GroupElement } from '../../types'
import { editor, findElement } from '../../store/editorStore.svelte'
import { createDocument, createShape, createText } from '../../utils/factory'
import { convertPage } from '../../layout/convert'
import { setAutoLayout } from './ops'
import { cornerRadiusOf } from './frame'
import {
  MAX_PREVIEW,
  MAX_PREVIEW_HEIGHT,
  MIN_PREVIEW,
  MIN_PREVIEW_HEIGHT,
  preview,
} from './preview.svelte'
import PageLayoutButton from './PageLayoutButton.svelte'
import FrameControls from './FrameControls.svelte'
import PreviewHandle from './PreviewHandle.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

// the real converter and auto layout, watched (and the converter's drift set by a test)
vi.mock('../../layout/convert', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../layout/convert')>()
  return { ...real, convertPage: vi.fn(real.convertPage) }
})
vi.mock('./ops', async (importOriginal) => {
  const real = await importOriginal<typeof import('./ops')>()
  return { ...real, setAutoLayout: vi.fn(real.setAutoLayout) }
})

beforeAll(() => {
  // jsdom has no PointerEvent: a mouse event carries the fields the handles read
  globalThis.PointerEvent ??= MouseEvent as never
  HTMLElement.prototype.setPointerCapture = () => {}
})

afterEach(() => {
  preview.reset()
  clearToast()
  vi.mocked(convertPage).mockClear()
  vi.mocked(setAutoLayout).mockClear()
  document.body.replaceChildren()
})

const text = (id: string, x: number, y: number, w: number, h: number) =>
  createText({ id, x, y, width: w, height: h, text: 'Hello there', autoHeight: false })

function load(elements: CanvasElement[], kind: 'site' | 'app' = 'site', width = 1440) {
  const doc = { ...createDocument({ width, height: 900 }), kind }
  doc.pages[0]!.elements = elements
  editor.loadDoc(doc)
}

describe('Make page responsive', () => {
  it('converts the open page to auto layout in one undo step', async () => {
    load([text('a', 120, 100, 600, 30), text('b', 120, 200, 600, 30)])
    render(PageLayoutButton)
    const before = editor.doc
    const depth = editor.past.length
    await fireEvent.click(
      document.querySelector('[data-command="responsive.page-layout.Make page responsive"]')!,
    )
    expect(editor.page.autoLayout?.direction).toBe('column')
    expect(editor.past.length).toBe(depth + 1)
    expect(lastToast()).toBeNull()
    // a website converts with website breakpoints
    expect(vi.mocked(convertPage).mock.calls[0]![3]).toEqual({ kind: 'site', rtl: false })
    editor.undo()
    expect(editor.doc.pages[0]).toEqual(before.pages[0])
    expect(editor.page.autoLayout).toBeUndefined()
  })

  it('an app converts as an app', async () => {
    load([text('a', 20, 100, 300, 30), text('b', 20, 200, 300, 30)], 'app', 390)
    render(PageLayoutButton)
    await fireEvent.click(
      document.querySelector('[data-command="responsive.page-layout.Make page responsive"]')!,
    )
    expect(vi.mocked(convertPage).mock.calls[0]![3]).toEqual({ kind: 'app', rtl: false })
    expect(editor.page.autoLayout).toBeDefined()
  })

  it('a right-to-left page keeps its row: the first child is the one at the right', async () => {
    const word = (id: string, x: number, words: string) => ({
      ...text(id, x, 100, 200, 30),
      text: words,
    })
    load([word('a', 900, 'الرئيسية'), word('b', 500, 'منتجاتنا'), word('c', 100, 'اتصل بنا')])
    render(PageLayoutButton)
    await fireEvent.click(
      document.querySelector('[data-command="responsive.page-layout.Make page responsive"]')!,
    )
    const ids = JSON.stringify(editor.page.elements).match(/"id":"[abc]"/g)
    expect(ids).toEqual(['"id":"a"', '"id":"b"', '"id":"c"'])
    expect(findElement(editor.page, 'a')!.x).toBeGreaterThan(findElement(editor.page, 'c')!.x)
  })

  it('refuses a page that would drift more than 2 px, says so and changes nothing', async () => {
    load([text('a', 120, 100, 600, 30), text('b', 120, 200, 600, 30)])
    const real = vi.mocked(convertPage).getMockImplementation()!
    vi.mocked(convertPage).mockImplementationOnce((...args) => ({ ...real(...args), drift: 2.5 }))
    render(PageLayoutButton)
    const before = editor.doc
    const depth = editor.past.length
    await fireEvent.click(
      document.querySelector('[data-command="responsive.page-layout.Make page responsive"]')!,
    )
    expect(editor.doc).toBe(before)
    expect(editor.past.length).toBe(depth)
    expect(lastToast()?.text).toBe('This page could not be converted without moving its design.')
  })

  it('a drift of exactly 2 px still converts', async () => {
    load([text('a', 120, 100, 600, 30), text('b', 120, 200, 600, 30)])
    const real = vi.mocked(convertPage).getMockImplementation()!
    vi.mocked(convertPage).mockImplementationOnce((...args) => ({ ...real(...args), drift: 2 }))
    render(PageLayoutButton)
    await fireEvent.click(
      document.querySelector('[data-command="responsive.page-layout.Make page responsive"]')!,
    )
    expect(editor.page.autoLayout).toBeDefined()
    expect(lastToast()).toBeNull()
  })
})

describe('Add auto layout', () => {
  const stack = (): GroupElement => ({
    id: 'g',
    type: 'group',
    x: 100,
    y: 100,
    width: 300,
    height: 130,
    rotation: 0,
    opacity: 1,
    children: [text('a', 100, 100, 300, 50), text('b', 100, 180, 300, 50)],
  })

  it.each(['site', 'app'] as const)(
    'the button turns a %s group into a layout frame in one undo step',
    async (kind) => {
      load([stack()], kind, kind === 'app' ? 390 : 1440)
      render(FrameControls, { group: findElement(editor.page, 'g') as GroupElement })
      const depth = editor.past.length
      await fireEvent.click(
        document.querySelector('[data-command="responsive.frame.Add auto layout"]')!,
      )
      const g = findElement(editor.page, 'g') as GroupElement
      expect(g.autoLayout?.direction).toBe('column')
      expect(editor.past.length).toBe(depth + 1)
      expect(vi.mocked(setAutoLayout).mock.calls[0]![4]).toEqual({
        kind,
        designWidth: kind === 'app' ? 390 : 1440,
        rtl: false,
      })
      editor.undo()
      expect((findElement(editor.page, 'g') as GroupElement).autoLayout).toBeUndefined()
    },
  )

  it("a layout frame's Radius in the toolbar shows no unit (docs/spec/shell.md, Units inside number fields)", async () => {
    const ground = createShape({
      id: 'bg',
      shapeId: 'rect',
      x: 0,
      y: 0,
      width: 300,
      height: 130,
      layout: { absolute: true },
    })
    const frame = { ...stack(), children: [ground, ...stack().children] }
    load([
      {
        ...frame,
        autoLayout: {
          direction: 'column',
          gap: 0,
          align: 'start',
          justify: 'start',
          padding: { t: 0, r: 0, b: 0, l: 0 },
        },
      },
    ])
    render(FrameControls, { group: findElement(editor.page, 'g') as GroupElement })
    const radius = document.querySelector<HTMLInputElement>(
      '[data-command="responsive.frame.Radius"]',
    )!
    expect(radius.value).toBe('0')
    expect(radius.getAttribute('aria-describedby')).toBeNull()
    // a typed length still converts to px
    radius.value = '9pt'
    await fireEvent.input(radius)
    await fireEvent.keyDown(radius, { key: 'Enter' })
    const bg = (findElement(editor.page, 'g') as GroupElement).children[0]!
    expect(cornerRadiusOf(bg as never)).toBe(12)
  })

  it('is offered only at the design width', () => {
    load([stack()])
    preview.set(768)
    render(FrameControls, { group: findElement(editor.page, 'g') as GroupElement })
    expect(document.querySelector('[data-command="responsive.frame.Add auto layout"]')).toBeNull()
  })
})

describe('the preview handles', () => {
  const width = () =>
    document.querySelector<HTMLElement>('[data-command="responsive.preview.Preview width"]')!
  const height = () =>
    document.querySelector<HTMLElement>('[data-command="responsive.preview.Preview height"]')!

  it('the width handle steps with the keys, jumps to the ends and resets', async () => {
    load([])
    preview.set(1000)
    render(PreviewHandle, { height: 900 })
    await fireEvent.keyDown(width(), { key: 'ArrowRight' })
    expect(preview.width).toBe(1010)
    await fireEvent.keyDown(width(), { key: 'ArrowLeft', shiftKey: true })
    expect(preview.width).toBe(910)
    await fireEvent.keyDown(width(), { key: 'Home' })
    expect(preview.width).toBe(MIN_PREVIEW)
    await fireEvent.keyDown(width(), { key: 'End' })
    expect(preview.width).toBe(MAX_PREVIEW)
    flushSync()
    expect(width().getAttribute('aria-valuenow')).toBe(String(MAX_PREVIEW))
    await fireEvent.keyDown(width(), { key: 'Enter' })
    expect([preview.width, preview.active]).toEqual([1440, false])
  })

  it('dragging the width handle moves the width twice the pointer travel; double-click resets', async () => {
    load([])
    editor.zoom = 0.5
    preview.set(1000)
    render(PreviewHandle, { height: 900 })
    await fireEvent.pointerDown(width(), { clientX: 500, clientY: 10, pointerId: 1 })
    // 20 screen px at half zoom is 40 page px, on both sides of the centred page
    await fireEvent.pointerMove(width(), { clientX: 520, clientY: 10, pointerId: 1 })
    expect(preview.width).toBe(1080)
    await fireEvent.pointerUp(width(), { clientX: 520, clientY: 10, pointerId: 1 })
    await fireEvent.pointerMove(width(), { clientX: 600, clientY: 10, pointerId: 1 })
    expect(preview.width).toBe(1080)
    await fireEvent.dblClick(width())
    expect(preview.active).toBe(false)
  })

  it('the height handle drags, steps, clamps and goes back to the design height', async () => {
    load([])
    editor.zoom = 1
    preview.set(768)
    render(PreviewHandle, { height: 900 })
    await fireEvent.pointerDown(height(), { clientX: 0, clientY: 100, pointerId: 1 })
    await fireEvent.pointerMove(height(), { clientX: 0, clientY: 60, pointerId: 1 })
    await fireEvent.pointerUp(height(), { clientX: 0, clientY: 60, pointerId: 1 })
    expect(preview.height).toBe(860)
    await fireEvent.keyDown(height(), { key: 'ArrowDown' })
    expect(preview.height).toBe(850)
    await fireEvent.keyDown(height(), { key: 'ArrowUp', shiftKey: true })
    expect(preview.height).toBe(950)
    await fireEvent.keyDown(height(), { key: 'Home' })
    expect(preview.height).toBe(MIN_PREVIEW_HEIGHT)
    await fireEvent.keyDown(height(), { key: 'End' })
    expect(preview.height).toBe(MAX_PREVIEW_HEIGHT)
    await fireEvent.dblClick(height())
    expect(preview.height).toBe(900)
    preview.setHeight(500)
    await fireEvent.keyDown(height(), { key: 'Enter' })
    expect(preview.height).toBe(900)
    // the width is kept
    expect(preview.width).toBe(768)
    expect(height().title).toBe(
      'Drag to change the preview height; double-click for the design height',
    )
  })

  it("the height handle sits left of the frame at the viewport's bottom edge", () => {
    load([])
    editor.zoom = 0.5
    editor.pan = { x: 200, y: 40 }
    preview.set(768)
    preview.setHeight(1000)
    render(PreviewHandle, { height: 3000 })
    flushSync()
    const h = height()
    const w = width()
    // short and horizontal, as thick as the width handle
    expect([h.style.width, h.style.height]).toEqual(['32px', w.style.width])
    // its right end 6 px left of the frame, centred on the bottom edge (40 + 1000 × 0.5)
    expect(parseFloat(h.style.left) + 32).toBe(200 - 6)
    expect(parseFloat(h.style.top) + 4).toBe(540)
    expect(h.className).toBe(w.className)
  })
})
