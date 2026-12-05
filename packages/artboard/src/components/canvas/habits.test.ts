// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// PowerPoint and Canva habits on the mounted canvas (docs/spec/editors/design-editing.md,
// PowerPoint and Canva habits on the canvas): new pages from a thumbnail, the wheel at a fit,
// corner resizing, list levels with Tab, the font size keys and spelling while editing.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createImage, createShape, createText } from '../../utils/factory'
import type { GroupElement, TextElement } from '../../types'
import { textParagraphs } from '../../text/runs'
import { selectOffsets } from '../../text/dom'
import { closeEditor, cmd, drag, elements, nodeOf, openEditor, stubBrowser } from '../test-editor'
import { preview } from '../responsive/preview.svelte'
import { fitCanvas } from '../actions'

beforeAll(stubBrowser)
afterEach(() => closeEditor())

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const viewport = () => cmd('canvas.marquee')!
const key = (target: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(e)
  flushSync()
  return e
}
const editBox = () => document.querySelector<HTMLElement>('[contenteditable="true"]')!

describe('pages', () => {
  it('Enter on a focused thumbnail adds a page after it', async () => {
    await openEditor()
    editor.addPage()
    editor.setPageIndex(1)
    flushSync()
    const first = document.querySelector<HTMLElement>('[data-page-thumb][data-page-index="0"]')!
    const ids = editor.doc.pages.map((p) => p.id)
    key(first, 'Enter')
    expect(editor.doc.pages).toHaveLength(3)
    expect(editor.pageIndex).toBe(1)
    expect(editor.doc.pages.map((p) => p.id)).toEqual([ids[0], expect.any(String), ids[1]])
    // Space opens a thumbnail, as before
    key(document.querySelector('[data-page-thumb][data-page-index="2"]')!, ' ')
    expect(editor.pageIndex).toBe(2)
  })

  it('the wheel turns the page at a fit and scrolls when zoomed in', async () => {
    await openEditor()
    editor.addPage()
    editor.setPageIndex(0)
    const v = viewport()
    Object.defineProperty(v, 'clientHeight', { configurable: true, value: 2000 })
    Object.defineProperty(v, 'clientWidth', { configurable: true, value: 2000 })
    editor.viewportSize = { width: 2000, height: 2000 }
    editor.fit('page')
    flushSync()
    const wheel = (deltaY: number, timeStamp: number) =>
      v.dispatchEvent(
        Object.defineProperty(
          new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }),
          'timeStamp',
          {
            value: timeStamp,
          },
        ),
      )
    wheel(100, 1_000)
    // the pager loads with the first wheel that turns a page (out of the editor's opening)
    await vi.waitFor(() => expect(editor.pageIndex).toBe(1))
    wheel(-100, 2_000)
    flushSync()
    expect(editor.pageIndex).toBe(0)
    // zoomed in, the wheel scrolls the page and stays on it
    editor.zoomTo(editor.zoom * 4)
    const pan = editor.pan.y
    wheel(100, 3_000)
    flushSync()
    expect(editor.pageIndex).toBe(0)
    expect(editor.pan.y).toBe(pan - 100)
  })

  it('at a preview width the wheel measures the laid-out page: a phone page longer than its screen scrolls', async () => {
    await openEditor([], { kind: 'site', width: 1440, height: 700 })
    editor.addPage()
    editor.setPageIndex(0)
    const v = viewport()
    Object.defineProperty(v, 'clientHeight', { configurable: true, value: 700 })
    Object.defineProperty(v, 'clientWidth', { configurable: true, value: 1200 })
    editor.viewportSize = { width: 1200, height: 700 }
    // Phone: the desktop page is 700 px tall, its phone layout stacks to 1600 px
    preview.set(390)
    preview.setHeight(844)
    vi.spyOn(preview, 'layout', 'get').mockReturnValue({
      boxes: new Map(),
      height: 1600,
      page: editor.page,
    })
    fitCanvas('viewport')
    flushSync()
    const pan = editor.pan.y
    v.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }))
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(editor.pageIndex).toBe(0)
    expect(editor.pan.y).toBe(pan - 100)
    vi.restoreAllMocks()
    preview.reset()
  })

  it('a phone page laid out to no height turns the page, not the desktop height', async () => {
    // the desktop page (3000 px) is far longer than the canvas; at Phone its content is hidden
    await openEditor([], { kind: 'site', width: 1440, height: 3000 })
    editor.addPage()
    editor.setPageIndex(0)
    const v = viewport()
    Object.defineProperty(v, 'clientHeight', { configurable: true, value: 700 })
    Object.defineProperty(v, 'clientWidth', { configurable: true, value: 1200 })
    editor.viewportSize = { width: 1200, height: 700 }
    preview.set(390)
    preview.setHeight(844)
    vi.spyOn(preview, 'layout', 'get').mockReturnValue({
      boxes: new Map(),
      height: 0,
      page: editor.page,
    })
    fitCanvas('viewport')
    flushSync()
    v.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }))
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(editor.pageIndex).toBe(1)
    vi.restoreAllMocks()
    preview.reset()
  })

  it('a fitted phone page whose bottom is below a 400 × 900 canvas scrolls', async () => {
    await openEditor([], { kind: 'site', width: 1440, height: 900 })
    editor.addPage()
    editor.setPageIndex(0)
    const v = viewport()
    Object.defineProperty(v, 'clientHeight', { configurable: true, value: 900 })
    Object.defineProperty(v, 'clientWidth', { configurable: true, value: 400 })
    editor.viewportSize = { width: 400, height: 900 }
    preview.set(390)
    preview.setHeight(844)
    // drawn shorter than the canvas, but it starts below the top: its bottom is out of view
    vi.spyOn(preview, 'layout', 'get').mockReturnValue({
      boxes: new Map(),
      height: 960,
      page: editor.page,
    })
    fitCanvas('viewport')
    flushSync()
    const pan = editor.pan.y
    expect(960 * editor.zoom).toBeLessThanOrEqual(900)
    expect(pan + 960 * editor.zoom).toBeGreaterThan(900)
    v.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }))
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(editor.pageIndex).toBe(0)
    expect(editor.pan.y).toBe(pan - 100)
    vi.restoreAllMocks()
    preview.reset()
  })
})

describe('corner resizing', () => {
  const corner = () => document.querySelector('[data-selection-id] [data-handle="se"]')!
  const size = (id: string) => {
    const el = elements().find((e) => e.id === id)!
    return { x: el.x, y: el.y, width: el.width, height: el.height }
  }

  it("a corner drag frees a shape and keeps a picture's proportions; Shift swaps them; Ctrl resizes about the centre", async () => {
    await openEditor([
      createShape({ id: 's', shapeId: 'rect', x: 100, y: 100, width: 200, height: 100 }),
      createImage({ id: 'p', src: PNG, x: 500, y: 100, width: 200, height: 100 }),
    ])
    const resize = (id: string, by: { x: number; y: number }, init: PointerEventInit = {}) => {
      editor.select([id])
      flushSync()
      const s = size(id)
      const from = { x: s.x + s.width, y: s.y + s.height }
      drag(corner(), from, { x: from.x + by.x, y: from.y + by.y }, init)
      const out = size(id)
      editor.undo()
      return out
    }
    // a shape: free; Shift keeps 2:1
    expect(resize('s', { x: 100, y: 20 })).toEqual({ x: 100, y: 100, width: 300, height: 120 })
    expect(resize('s', { x: 100, y: 20 }, { shiftKey: true })).toEqual({
      x: 100,
      y: 100,
      width: 300,
      height: 150,
    })
    // a picture: kept; Shift frees it
    expect(resize('p', { x: 100, y: 20 })).toEqual({ x: 500, y: 100, width: 300, height: 150 })
    expect(resize('p', { x: 100, y: 20 }, { shiftKey: true })).toEqual({
      x: 500,
      y: 100,
      width: 300,
      height: 120,
    })
    // Ctrl about the centre (200, 150): both sides move
    expect(resize('s', { x: 50, y: 10 }, { ctrlKey: true })).toEqual({
      x: 50,
      y: 90,
      width: 300,
      height: 120,
    })
  })
})

describe('typing in a shape', () => {
  it('Enter on a shape starts typing in a centred text grouped with it; left empty it leaves the shape as it was', async () => {
    await openEditor([
      createShape({
        id: 's',
        shapeId: 'rect',
        x: 100,
        y: 100,
        width: 200,
        height: 100,
        fill: '#1d3557',
      }),
    ])
    const before = editor.doc
    const steps = editor.past.length
    editor.select(['s'])
    flushSync()
    key(viewport(), 'Enter')
    const group = elements()[0]!
    expect(group).toMatchObject({ type: 'group', x: 100, y: 100, width: 200, height: 100 })
    const text = (group as GroupElement).children[1] as TextElement
    expect(text).toMatchObject({ align: 'center', verticalAlign: 'middle', color: '#ffffff' })
    expect(editor.editingTextId).toBe(text.id)
    // nothing typed: the shape as it was, no undo step
    editor.stopTextEdit()
    expect(editor.doc.pages).toBe(before.pages)
    expect(editor.past.length).toBe(steps)
    // typed: one undo step takes the group and the text off
    editor.select(['s'])
    key(viewport(), 'F2')
    editor.setEditedText(editor.editingTextId!, [{ runs: [{ text: 'Hi' }] }])
    editor.stopTextEdit()
    expect(elements()[0]!.type).toBe('group')
    expect(editor.past.length).toBe(steps + 1)
    editor.undo()
    expect(elements()[0]!.id).toBe('s')
  })

  it('a double-click on a shape with text edits its text', async () => {
    await openEditor([
      createShape({ id: 's', shapeId: 'rect', x: 100, y: 100, width: 200, height: 100 }),
    ])
    nodeOf('s').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    flushSync()
    const text = editor.editingTextId!
    expect(text).toBeTruthy()
    editor.setEditedText(text, [{ runs: [{ text: 'Hi' }] }])
    editor.stopTextEdit()
    editor.clearSelection()
    flushSync()
    // the group's text edits at once, not one level at a time
    nodeOf(text).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    expect(editor.editingTextId).toBe(text)
  })
})

describe('text being edited', () => {
  async function editing(extra: Partial<TextElement> = {}) {
    await openEditor([
      createText({ id: 't', text: 'one\ntwo', x: 100, y: 100, width: 400, fontSize: 40, ...extra }),
    ])
    editor.startTextEdit('t')
    flushSync()
    return editBox()
  }
  const text = () => elements()[0] as TextElement
  /** the caret or selection in the editing box, as the browser has it */
  const caret = (start: number, end = start) => selectOffsets(editBox(), start, end)

  it('Tab and Shift+Tab demote and promote a bullet while it is edited', async () => {
    const box = await editing({ listStyle: 'bullet' })
    caret(4)
    expect(key(box, 'Tab').defaultPrevented).toBe(true)
    expect(textParagraphs(text()).map((p) => p.level ?? 0)).toEqual([0, 1])
    key(box, 'Tab', { shiftKey: true })
    expect(textParagraphs(text()).map((p) => p.level ?? 0)).toEqual([0, 0])
    // inside a paragraph Tab is left alone
    caret(6)
    expect(key(box, 'Tab').defaultPrevented).toBe(false)
  })

  it('Ctrl+] grows the edited text by 1 pt', async () => {
    const box = await editing()
    caret(0, 7)
    key(box, ']', { ctrlKey: true })
    expect(text().paragraphs?.[0]?.runs[0]?.fontSize ?? text().fontSize).toBe(41)
  })

  it("the text editor checks spelling in the document's language", async () => {
    await openEditor([
      createText({ id: 't', text: 'Guten Morgen, wie geht es Ihnen heute? Das Wetter ist schön.' }),
    ])
    editor.startTextEdit('t')
    flushSync()
    expect(editBox().getAttribute('spellcheck')).toBe('true')
    expect(editBox().lang).toBe('de')
  })
})
