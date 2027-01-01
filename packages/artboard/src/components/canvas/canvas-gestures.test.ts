// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pointer gestures on the mounted canvas (CanvasViewport, SelectionLayer, CropOverlay,
// GuidesLayer, CommentBadges), each asserted on the document or the view: moving with its
// modifiers (Alt and Ctrl/⌘ duplicate, Shift locks an axis), the marquee,
// the rotate handle, zoom and pan, double-clicks, the crop bar, guides and comment badges.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { openUnknown } from '../../export/glad-unknown'
import { editor } from '../../store/editorStore.svelte'
import { createImage, createShape, createText } from '../../utils/factory'
import type { GroupElement } from '../../types'
import { overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import { pageItems } from './contextMenu'
import {
  closeEditor,
  cmd,
  drag,
  elements,
  nodeOf,
  openEditor,
  pointer,
  stubBrowser,
} from '../test-editor'

const fill = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock('./placeholders', async (original) => ({
  ...(await original<object>()),
  pickAndFillImage: async (id: string) => void fill.ids.push(id),
}))

beforeAll(stubBrowser)
afterEach(() => {
  ui.guides = false
  fill.ids.length = 0
  closeEditor()
})

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const box = (id: string, x: number, y: number, size = 100) =>
  createShape({ id, shapeId: 'rect', x, y, width: size, height: size })
const at = (id: string) => {
  const el = elements().find((e) => e.id === id)!
  return { x: el.x, y: el.y }
}
const viewport = () => cmd('canvas.marquee')!

describe('clicking elements', () => {
  const click = (target: Element, x: number, y: number, init: PointerEventInit = {}) => {
    pointer(target, 'pointerdown', x, y, init)
    pointer(window, 'pointerup', x, y, init)
  }
  const frames = () =>
    [...document.querySelectorAll('.artboard-selection-outline, [data-selection-id]')].length

  it('a click selects the element under the pointer and frames it; Shift+click adds another', async () => {
    await openEditor([box('a', 100, 100), box('b', 300, 100), box('c', 500, 100)])
    expect(editor.selection).toEqual([])
    expect(document.querySelector('[data-selection-id]')).toBeNull()
    click(nodeOf('a'), 150, 150)
    expect(editor.selection).toEqual(['a'])
    // the selection frame with its handles is drawn round it
    const frame = document.querySelector('[data-selection-id="a"]')!
    expect(frame).not.toBeNull()
    expect(frame.querySelectorAll('[data-handle]').length).toBeGreaterThan(0)
    // a click is not a move
    expect(at('a')).toEqual({ x: 100, y: 100 })
    click(nodeOf('b'), 350, 150, { shiftKey: true })
    expect(editor.selection).toEqual(['a', 'b'])
    // one outline per element and one frame round both
    expect(document.querySelectorAll('.artboard-selection-outline')).toHaveLength(2)
    expect(document.querySelector('.artboard-selection-frame.multi')).not.toBeNull()
    // a plain click on another element selects it alone
    click(nodeOf('c'), 550, 150)
    expect(editor.selection).toEqual(['c'])
    expect(frames()).toBe(1)
    expect(document.querySelector('[data-selection-id="c"]')).not.toBeNull()
  })
})

describe('dragging elements', () => {
  it('a drag moves the element by the distance dragged, one undo step', async () => {
    await openEditor([box('a', 100, 100)])
    drag(nodeOf('a'), { x: 150, y: 150 }, { x: 230, y: 190 })
    expect(at('a')).toEqual({ x: 180, y: 140 })
    expect(editor.selection).toEqual(['a'])
    editor.undo()
    expect(at('a')).toEqual({ x: 100, y: 100 })
  })

  it('an Alt-drag moves a copy and leaves the original; one undo removes the copy', async () => {
    await openEditor([box('a', 100, 100)])
    drag(nodeOf('a'), { x: 150, y: 150 }, { x: 350, y: 150 }, { altKey: true })
    expect(elements()).toHaveLength(2)
    expect(at('a')).toEqual({ x: 100, y: 100 })
    const copy = elements()[1]!
    expect(copy.id).not.toBe('a')
    expect({ x: copy.x, y: copy.y }).toEqual({ x: 300, y: 100 })
    expect(editor.selection).toEqual([copy.id])
    editor.undo()
    expect(elements().map((e) => e.id)).toEqual(['a'])
  })

  // Shift held at the press adds to the selection (a Shift+click); held while dragging it
  // locks the move to one axis
  it('a drag with Shift held moves along the axis dragged further only', async () => {
    await openEditor([box('a', 100, 100)])
    const shiftDrag = (from: { x: number; y: number }, to: { x: number; y: number }) => {
      pointer(nodeOf('a'), 'pointerdown', from.x, from.y)
      for (const f of [0.25, 0.5, 1])
        pointer(window, 'pointermove', from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f, {
          shiftKey: true,
        })
      pointer(window, 'pointerup', to.x, to.y, { shiftKey: true })
    }
    shiftDrag({ x: 150, y: 150 }, { x: 260, y: 180 })
    expect(at('a')).toEqual({ x: 210, y: 100 })
    shiftDrag({ x: 250, y: 150 }, { x: 270, y: 300 })
    expect(at('a')).toEqual({ x: 210, y: 250 })
  })

  it('a drag snaps to a sibling edge near it', async () => {
    await openEditor([box('a', 100, 100), box('b', 400, 300)])
    // a's right edge ends 4 px left of b's left edge
    drag(nodeOf('a'), { x: 150, y: 150 }, { x: 346, y: 150 })
    expect(at('a')).toEqual({ x: 300, y: 100 })
  })

  it('with View › Snapping off a drag lands where it is dropped, and the choice is kept', async () => {
    await openEditor([box('a', 100, 100), box('b', 400, 300)])
    const item = () =>
      pageItems().find((i) => typeof i === 'object' && 'label' in i && i.label === 'Snapping') as {
        hint: string
        onClick: () => void
      }
    expect(item().hint).toBe('On')
    item().onClick()
    expect(ui.snapping).toBe(false)
    expect(localStorage.getItem('gladoffice.artboard.snapping')).toBe('0')
    expect(item().hint).toBe('Off')
    drag(nodeOf('a'), { x: 150, y: 150 }, { x: 346, y: 150 })
    expect(at('a')).toEqual({ x: 296, y: 100 })
    ui.toggleSnapping()
    expect(localStorage.getItem('gladoffice.artboard.snapping')).toBe('1')
  })

  it('a Ctrl-drag (⌘ on a Mac) moves a copy and still snaps', async () => {
    await openEditor([box('a', 100, 100), box('b', 400, 300)])
    drag(nodeOf('a'), { x: 150, y: 150 }, { x: 346, y: 150 }, { ctrlKey: true })
    expect(at('a')).toEqual({ x: 100, y: 100 })
    const copy = elements()[2]!
    // snapped to b's left edge, as a plain drag
    expect({ x: copy.x, y: copy.y }).toEqual({ x: 300, y: 100 })
    expect(editor.selection).toEqual([copy.id])
    editor.undo()
    expect(elements().map((e) => e.id)).toEqual(['a', 'b'])
  })

  it('Shift held before the press drags along one axis; a Shift+click toggles the element', async () => {
    await openEditor([box('a', 100, 100), box('b', 300, 100)])
    editor.select(['b'])
    drag(nodeOf('a'), { x: 150, y: 150 }, { x: 260, y: 180 }, { shiftKey: true })
    // a joined the selection and both moved along x only
    expect(editor.selection).toEqual(['b', 'a'])
    expect(at('a')).toEqual({ x: 210, y: 100 })
    expect(at('b')).toEqual({ x: 410, y: 100 })
    const click = (id: string, x: number) => {
      pointer(nodeOf(id), 'pointerdown', x, 150, { shiftKey: true })
      pointer(window, 'pointerup', x, 150, { shiftKey: true })
    }
    click('a', 250)
    expect(editor.selection).toEqual(['b'])
    click('a', 250)
    expect(editor.selection).toEqual(['b', 'a'])
  })

  it('a Ctrl-drag copies the group a plain drag moves; a Ctrl-click selects the deepest element', async () => {
    const group: GroupElement = {
      id: 'g',
      type: 'group',
      x: 100,
      y: 100,
      width: 300,
      height: 100,
      rotation: 0,
      opacity: 1,
      children: [box('in1', 0, 0), box('in2', 200, 0)],
    }
    await openEditor([group])
    pointer(nodeOf('in1'), 'pointerdown', 150, 150, { ctrlKey: true })
    pointer(window, 'pointerup', 150, 150, { ctrlKey: true })
    expect(editor.selection).toEqual(['in1'])
    editor.clearSelection()
    drag(nodeOf('in1'), { x: 150, y: 150 }, { x: 150, y: 450 }, { ctrlKey: true })
    expect(elements()).toHaveLength(2)
    expect(elements()[1]!.type).toBe('group')
    expect(elements()[0]).toMatchObject({ id: 'g', x: 100, y: 100 })
  })
})

describe('the marquee', () => {
  it('a drag on empty canvas selects the elements it touches, not locked or hidden ones', async () => {
    const locked = { ...box('locked', 150, 400), locked: true }
    const hidden = { ...box('hidden', 300, 400), hidden: true }
    await openEditor([box('a', 100, 100), box('b', 300, 100), box('far', 800, 800), locked, hidden])
    editor.select(['far'])
    drag(viewport(), { x: 50, y: 50 }, { x: 450, y: 550 })
    expect(editor.selection).toEqual(['a', 'b'])
    // nothing touched: nothing selected
    drag(viewport(), { x: 600, y: 50 }, { x: 700, y: 150 })
    expect(editor.selection).toEqual([])
  })

  it('a Shift-marquee adds to the selection', async () => {
    await openEditor([box('a', 100, 100), box('b', 300, 100)])
    editor.select(['a'])
    drag(viewport(), { x: 280, y: 50 }, { x: 450, y: 250 }, { shiftKey: true })
    expect(editor.selection).toEqual(['a', 'b'])
  })
})

describe('the rotate handle', () => {
  // the box's centre is (200, 200); the drag turns the pointer 44° about it
  const turn = (deg: number) => ({
    x: 200 + 150 * Math.sin((deg * Math.PI) / 180),
    y: 200 - 150 * Math.cos((deg * Math.PI) / 180),
  })

  it('turns the element, snapping to 15° stops within 3°, in one undo step', async () => {
    await openEditor([box('a', 100, 100, 200)])
    editor.select(['a'])
    flushSync()
    drag(cmd('canvas.selection.Rotate')!, turn(0), turn(44))
    expect(elements()[0]!.rotation).toBeCloseTo(45)
    editor.undo()
    expect(elements()[0]!.rotation).toBe(0)
  })

  it('turns in 15° steps with Shift held', async () => {
    await openEditor([box('a', 100, 100, 200)])
    editor.select(['a'])
    flushSync()
    drag(cmd('canvas.selection.Rotate')!, turn(0), turn(38))
    // free without Shift, 3° and more from a stop
    expect(elements()[0]!.rotation).toBeCloseTo(38)
    editor.undo()
    drag(cmd('canvas.selection.Rotate')!, turn(0), turn(38), { shiftKey: true })
    expect(elements()[0]!.rotation).toBeCloseTo(45)
  })
})

describe('zoom and pan on the canvas', () => {
  it('Ctrl+wheel zooms about the pointer: the page point under it stays', async () => {
    await openEditor()
    const before = editor.zoom
    viewport().dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY: -100,
        clientX: 300,
        clientY: 200,
      }),
    )
    expect(editor.zoom).toBeCloseTo(before * Math.exp(0.22))
    // the point (300, 200) was page (300, 200) at zoom 1 with no pan
    expect((300 - editor.pan.x) / editor.zoom).toBeCloseTo(300)
    expect((200 - editor.pan.y) / editor.zoom).toBeCloseTo(200)
  })

  it('a two-finger pinch zooms by the change in the fingers’ distance', async () => {
    await openEditor()
    const touch = (type: string, id: number, x: number, y: number) =>
      pointer(type === 'pointerdown' ? viewport() : window, type, x, y, {
        pointerId: id,
        pointerType: 'touch',
        isPrimary: id === 1,
      })
    touch('pointerdown', 1, 200, 200)
    touch('pointerdown', 2, 300, 200)
    touch('pointermove', 2, 400, 200)
    expect(editor.zoom).toBeCloseTo(2)
    touch('pointerup', 2, 400, 200)
    touch('pointerup', 1, 200, 200)
  })

  it('a finger held still on the canvas opens its context menu', async () => {
    await openEditor([box('a', 100, 100)])
    vi.useFakeTimers()
    try {
      const finger = (type: string, x: number, init: PointerEventInit = {}) =>
        pointer(type === 'pointerdown' ? nodeOf('a') : window, type, x, 150, {
          pointerType: 'touch',
          ...init,
        })
      const held = () => {
        vi.advanceTimersByTime(500)
        flushSync()
        return !!overlays.menu
      }
      // a drag, a second finger, a mouse: no menu
      finger('pointerdown', 150)
      finger('pointermove', 180)
      expect(held()).toBe(false)
      finger('pointerup', 180)
      finger('pointerdown', 180)
      finger('pointerdown', 220, { pointerId: 2, isPrimary: false })
      expect(held()).toBe(false)
      finger('pointerup', 220, { pointerId: 2, isPrimary: false })
      finger('pointerup', 180)
      finger('pointerdown', 180, { pointerType: 'mouse' })
      expect(held()).toBe(false)
      finger('pointerup', 180, { pointerType: 'mouse' })

      finger('pointerdown', 180)
      expect(held()).toBe(true)
      expect(overlays.menu).toMatchObject({ x: 180, y: 150 })
      expect(editor.selection).toEqual(['a'])
      // the finger may still slide: the element stays, and the menu too
      const x = at('a').x
      finger('pointermove', 300)
      finger('pointerup', 300)
      expect(at('a').x).toBe(x)
      expect(overlays.menu).not.toBeNull()
    } finally {
      overlays.menu = null
      vi.useRealTimers()
    }
  })

  it('a held finger that shakes moves nothing, and a slide after the menu moves nothing', async () => {
    await openEditor([box('a', 100, 100)])
    const finger = (type: string, x: number) =>
      pointer(type === 'pointerdown' ? nodeOf('a') : window, type, x, 150, { pointerType: 'touch' })
    const steps = editor.past.length
    finger('pointerdown', 150)
    finger('pointermove', 158)
    // Android's own long press comes before the timer's
    nodeOf('a').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    expect(overlays.menu).not.toBeNull()
    finger('pointermove', 300)
    finger('pointerup', 300)
    overlays.menu = null
    expect(at('a')).toEqual({ x: 100, y: 100 })
    expect(editor.past.length).toBe(steps)
  })

  it('Space+drag pans the canvas and selects nothing', async () => {
    await openEditor([box('a', 100, 100)])
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }))
    flushSync()
    drag(nodeOf('a'), { x: 150, y: 150 }, { x: 200, y: 180 })
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true }))
    expect(editor.pan).toEqual({ x: 50, y: 30 })
    expect(at('a')).toEqual({ x: 100, y: 100 })
  })
})

describe('double-clicks', () => {
  const dblclick = (target: Element) =>
    target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))

  it('a future element can be selected and copied without entering a content editor', async () => {
    const original = {
      type: 'hologram',
      id: 'future',
      x: 100,
      y: 100,
      width: 200,
      height: 80,
      payload: 42,
    }
    await openEditor([openUnknown(original)])
    const node = nodeOf('future')
    expect(node.textContent).toContain('Needs a newer GladOffice')
    drag(node, { x: 150, y: 130 }, { x: 170, y: 150 })
    expect(editor.selection).toEqual(['future'])
    dblclick(node)
    expect(editor.editingTextId).toBeNull()
    expect(editor.croppingId).toBeNull()
    editor.copySelection()
    expect(editor.paste()).toBe(true)
    expect(elements()).toHaveLength(2)
    expect(elements()[1]).toMatchObject({ type: 'unknown', original, x: 136, y: 136 })
    expect(elements()[1]!.id).not.toBe('future')
  })

  it('a press beside the lines of the text being edited keeps the focus in it', async () => {
    await openEditor([createText({ id: 'title', text: 'Title', height: 200 })])
    dblclick(nodeOf('title'))
    flushSync()
    const text = document.querySelector<HTMLElement>('.text-editing')!
    const press = (target: Element) => {
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
    // the browser gives the focus to what is pressed, unless the press is prevented
    text.blur()
    expect(press(nodeOf('title'))).toBe(true)
    expect(document.activeElement).toBe(text)
    // in its lines the browser places the caret
    expect(press(text)).toBe(false)
    editor.stopTextEdit()
    flushSync()
    expect(press(nodeOf('title'))).toBe(false)
  })

  it('a double-click on a picture crops it; on an empty photo frame it asks for a picture', async () => {
    const photo = createImage({ id: 'photo', src: PNG, x: 100, y: 100, width: 200, height: 100 })
    const frame = createImage({ id: 'frame', src: '', x: 400, y: 100, width: 200, height: 100 })
    await openEditor([photo, frame])
    dblclick(nodeOf('photo'))
    flushSync()
    expect(editor.croppingId).toBe('photo')
    editor.stopCrop()
    dblclick(nodeOf('frame'))
    expect(fill.ids).toEqual(['frame'])
  })
})

describe('the crop bar', () => {
  async function cropping() {
    await openEditor([
      createImage({ id: 'photo', src: PNG, x: 100, y: 100, width: 200, height: 100 }),
    ])
    editor.startCrop('photo')
    flushSync()
    const zoom = cmd<HTMLInputElement>('canvas.crop.Zoom')!
    const scale = () => (elements()[0] as { cropScale: number }).cropScale
    const setZoom = (v: number) => {
      zoom.value = String(v)
      zoom.dispatchEvent(new Event('input', { bubbles: true }))
      flushSync()
    }
    const click = (id: 'canvas.crop.Done' | 'canvas.crop.Cancel') => {
      cmd(id)!.click()
      flushSync()
    }
    return { scale, setZoom, click }
  }

  it('the toolbar’s Crop button crops the selected picture; Done keeps it, one undo step', async () => {
    await openEditor([
      createImage({ id: 'photo', src: PNG, x: 100, y: 100, width: 200, height: 100 }),
    ])
    editor.select(['photo'])
    flushSync()
    expect(editor.croppingId).toBeNull()
    document.querySelector<HTMLButtonElement>('button[title="Crop image"]')!.click()
    flushSync()
    expect(editor.croppingId).toBe('photo')
    // the crop bar shows
    const zoom = cmd<HTMLInputElement>('canvas.crop.Zoom')!
    expect(zoom).not.toBeNull()
    const before = editor.past.length
    zoom.value = '2'
    zoom.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    cmd('canvas.crop.Done')!.click()
    flushSync()
    const scale = () => (elements()[0] as { cropScale: number }).cropScale
    expect(editor.croppingId).toBeNull()
    expect(scale()).toBe(2)
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(scale()).toBe(1)
  })

  it('the Zoom slider scales the picture inside its frame', async () => {
    const { scale, setZoom } = await cropping()
    expect(scale()).toBe(1)
    setZoom(2.5)
    expect(scale()).toBe(2.5)
  })

  it('Done keeps the crop and ends it, one undo step', async () => {
    const { scale, setZoom, click } = await cropping()
    setZoom(2)
    setZoom(2.4)
    click('canvas.crop.Done')
    expect(editor.croppingId).toBeNull()
    expect(cmd('canvas.crop.Done')).toBeNull()
    expect(scale()).toBe(2.4)
    editor.undo()
    expect(scale()).toBe(1)
  })

  it('Cancel puts the crop back as it was and ends it', async () => {
    const { scale, setZoom, click } = await cropping()
    setZoom(2)
    click('canvas.crop.Cancel')
    expect(editor.croppingId).toBeNull()
    expect(scale()).toBe(1)
  })

  it('Cancel leaves no undo step and the document unchanged', async () => {
    const { setZoom, click } = await cropping()
    const past = editor.past.length
    const before = editor.doc
    setZoom(2)
    click('canvas.crop.Cancel')
    expect(editor.past.length).toBe(past)
    expect(editor.doc).toBe(before)
  })
})

describe('guides on the canvas', () => {
  it('a horizontal guide is dragged to a new place, and off the page to remove it', async () => {
    await openEditor()
    ui.guides = true
    editor.showGuides()
    flushSync()
    const guides = () => editor.doc.guides ?? []
    const h = guides().findIndex((g) => g.orient === 'h')
    const start = guides()[h]!.pos
    const node = () => cmd('canvas.guides.Horizontal guide')!
    drag(node(), { x: 500, y: start }, { x: 500, y: start + 100 })
    expect(guides()[h]).toEqual({ orient: 'h', pos: start + 100 })
    const count = guides().length
    drag(node(), { x: 500, y: start + 100 }, { x: 500, y: 2000 })
    expect(guides()).toHaveLength(count - 1)
    expect(guides().some((g) => g.orient === 'h')).toBe(false)
  })
})

describe('comment badges', () => {
  it('a click on a comment badge opens the comments pane', async () => {
    await openEditor()
    editor.activePanel = null
    editor.addComment('Ann', 'Bigger title')
    flushSync()
    cmd('canvas.comments.Comments')!.click()
    flushSync()
    expect(editor.activePanel).toBe('comments')
  })
})
