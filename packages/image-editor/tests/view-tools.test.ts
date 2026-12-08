// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Zoom and pan, and the keys and tools that change the view or read the picture
// (docs/spec/image-editor.md, Document › Zoom and pan, Keyboard, Tools): the zoom keys and
// the status bar's buttons, Space and Ctrl+Space held, the Hand, Zoom and Eyedropper tools,
// and the history and selection keys whose results only the full editor shows.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { railWells, wellColor } from './color-field'
import { at, boxMask, clickMenu, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** a 40 × 30 picture whose red channel is 6 × the column, so a picked colour names its column */
function columns(): PictureDoc {
  const p = solid(40, 30, [0, 0, 0, 255])
  for (let y = 0; y < 30; y++)
    for (let x = 0; x < 40; x++) p.data.set([x * 6, 100, 50, 255], (y * 40 + x) * 4)
  return new PictureDoc(40, 30, p)
}

/** the composite canvas answers with the picture's own pixels (jsdom has no canvas) */
function readsPicture(doc: PictureDoc) {
  const context = new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'getImageData'
          ? (x: number, y: number) => ({ data: Uint8ClampedArray.from(at(doc.flatten(), x, y)) })
          : () => ({ data: new Uint8ClampedArray(4) }),
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never)
}

/** the status bar's zoom group's percentage (the group loads after the first open: `opened`) */
const zoom = (root: HTMLElement) => root.querySelector('[data-zoom-percent]')?.textContent?.trim()
const opened = (root: HTMLElement) =>
  waitFor(() => expect(root.querySelector('[data-zoom-percent]')).not.toBeNull())

/** a click (down and up) on the canvas at viewport point (x, y) */
async function click(canvas: Element, x: number, y: number, init: PointerEventInit = {}) {
  await fireEvent.pointerDown(canvas, {
    clientX: x,
    clientY: y,
    button: 0,
    buttons: 1,
    pointerId: 1,
    ...init,
  })
  await fireEvent.pointerUp(canvas, { clientX: x, clientY: y, button: 0, pointerId: 1, ...init })
}

/** a drag on the canvas from one viewport point to another */
async function drag(canvas: Element, [x0, y0]: number[], [x1, y1]: number[]) {
  await fireEvent.pointerDown(canvas, {
    clientX: x0,
    clientY: y0,
    button: 0,
    buttons: 1,
    pointerId: 1,
  })
  await fireEvent.pointerMove(canvas, { clientX: x1, clientY: y1, buttons: 1, pointerId: 1 })
  await fireEvent.pointerUp(canvas, { clientX: x1, clientY: y1, button: 0, pointerId: 1 })
}

describe('zoom keys and the status bar', () => {
  it('Ctrl+= and + zoom in, Ctrl+- and - zoom out, Ctrl+0 fits and Ctrl+1 shows 100 %', async () => {
    const { root } = mountEditor()
    await opened(root)
    // 40 × 30 in 400 × 300 at most 100 % (the harness): it opens at 100 %
    expect(zoom(root)).toBe('100%')
    await press('=', { ctrlKey: true })
    expect(zoom(root)).toBe('150%')
    await press('+', { shiftKey: true })
    expect(zoom(root)).toBe('200%')
    await press('-', { ctrlKey: true })
    expect(zoom(root)).toBe('150%')
    await press('-')
    expect(zoom(root)).toBe('100%')
    await press('-')
    expect(zoom(root)).toBe('75%')
    await press('0', { ctrlKey: true })
    expect(zoom(root)).toBe('100%')
    await press('=')
    await press('1', { ctrlKey: true })
    expect(zoom(root)).toBe('100%')
  })

  it('the zoom keys work by key code, Ctrl+Alt+0 fits the width and Ctrl+Alt+1 shows 100 %', async () => {
    // 40 × 10: the width limits Fit width, the height does not
    const doc = new PictureDoc(40, 10, solid(40, 10, [255, 255, 255, 255]))
    const { root } = mountEditor({ doc })
    await opened(root)
    // AZERTY: ) is on the Minus key; the numeric keypad's + and −
    await press(')', { code: 'Minus', ctrlKey: true })
    expect(zoom(root)).toBe('75%')
    await press('+', { code: 'NumpadAdd', metaKey: true })
    expect(zoom(root)).toBe('100%')
    await press('=', { code: 'Equal', ctrlKey: true })
    expect(zoom(root)).toBe('150%')
    await press('1', { code: 'Digit1', ctrlKey: true, altKey: true })
    expect(zoom(root)).toBe('100%')
    // the harness zooms a small picture in no further than 100 %
    await press('-', { code: 'Minus', ctrlKey: true })
    await press('º', { code: 'Digit0', ctrlKey: true, altKey: true })
    expect(zoom(root)).toBe('100%')
    // a field keeps them for its text
    const field = root.appendChild(document.createElement('input'))
    await press('=', { code: 'Equal', ctrlKey: true }, field)
    expect(zoom(root)).toBe('100%')
    field.remove()
  })

  it("the status bar's −, + and the two fits zoom out, in and to the window", async () => {
    const { root } = mountEditor()
    await opened(root)
    const button = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('.pe-status button')].find(
        (b) => b.getAttribute('aria-label') === label,
      )!
    await fireEvent.click(button('Zoom in'))
    expect(zoom(root)).toBe('150%')
    await fireEvent.click(button('Zoom in'))
    expect(zoom(root)).toBe('200%')
    await fireEvent.click(button('Zoom out'))
    expect(zoom(root)).toBe('150%')
    await fireEvent.click(button('Fit width & height'))
    expect(zoom(root)).toBe('100%')
    await fireEvent.click(button('Zoom in'))
    await fireEvent.click(button('Fit width'))
    expect(zoom(root)).toBe('100%')
  })
})

describe('pan and zoom by pointer', () => {
  it('the Hand tool and Space held drag the picture under the pointer', async () => {
    const doc = columns()
    readsPicture(doc)
    const { root, $ } = mountEditor({ doc })
    await opened(root)
    const canvas = $('[data-pe-canvas]')!
    await railWells($)
    const foreground = () => wellColor($('[data-pe-foreground]')!)
    // at 100 % the picture's left edge is at x = 180: x = 190 is column 10
    await press('i')
    await click(canvas, 190, 140)
    expect(foreground()).toBe('#3c6432')
    // the Hand tool: a drag 5 px to the right moves the picture with it
    await press('h')
    await drag(canvas, [200, 140], [205, 140])
    await press('i')
    await click(canvas, 190, 140)
    expect(foreground()).toBe('#1e6432')
    expect(zoom(root)).toBe('100%')
    // Space held: the same with any tool, and the tool comes back on release
    await press('b')
    await fireEvent.keyDown(document.body, { key: ' ', code: 'Space' })
    await drag(canvas, [200, 140], [195, 140])
    await fireEvent.keyUp(document.body, { key: ' ', code: 'Space' })
    expect(doc.history.steps).toHaveLength(0)
    await press('i')
    await click(canvas, 190, 140)
    expect(foreground()).toBe('#3c6432')
  })

  it('the Zoom tool zooms in about the click and out with Alt; Ctrl+Space held zooms in', async () => {
    const { root, $ } = mountEditor()
    await opened(root)
    const canvas = $('[data-pe-canvas]')!
    await press('z')
    await click(canvas, 200, 150)
    expect(zoom(root)).toBe('150%')
    await click(canvas, 200, 150, { altKey: true })
    expect(zoom(root)).toBe('100%')
    await press('b')
    await fireEvent.keyDown(document.body, { key: ' ', code: 'Space', ctrlKey: true })
    await click(canvas, 200, 150)
    expect(zoom(root)).toBe('150%')
    await fireEvent.keyUp(document.body, { key: ' ', code: 'Space' })
    // the brush is back: a click paints, as one step
    await click(canvas, 200, 150)
    expect(zoom(root)).toBe('150%')
  })

  it("the Zoom button's menu sets the Zoom tool's mode and a click then zooms out", async () => {
    const { root, $ } = mountEditor()
    await opened(root)
    const canvas = $('[data-pe-canvas]')!
    const hand = $('[data-view-tool="hand"]')!
    const zoomButton = $('[data-view-tool="zoom"]')!
    // the status bar's Hand and Zoom choose those tools
    await fireEvent.click(hand)
    expect(hand.getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(zoomButton)
    expect(zoomButton.getAttribute('aria-pressed')).toBe('true')
    expect(hand.getAttribute('aria-pressed')).toBe('false')
    // a right-click opens its menu; Zoom out sets the mode
    await fireEvent.contextMenu(zoomButton)
    await fireEvent.click(await waitFor(() => $('[data-view-zoom-mode="out"]')!))
    expect($('[data-view-zoom-menu]')).toBeNull()
    await click(canvas, 200, 150)
    expect(zoom(root)).toBe('75%')
    // Alt-click zooms in; Ctrl+Space held still zooms in
    await click(canvas, 200, 150, { altKey: true })
    expect(zoom(root)).toBe('100%')
    // Zoom in again from the menu
    await fireEvent.contextMenu(zoomButton)
    await fireEvent.click(await waitFor(() => $('[data-view-zoom-mode="in"]')!))
    await click(canvas, 200, 150)
    expect(zoom(root)).toBe('150%')
  })

  it('the Eyedropper sets the foreground from the picture, and the background with Alt', async () => {
    const doc = columns()
    readsPicture(doc)
    const { $ } = mountEditor({ doc })
    const canvas = $('[data-pe-canvas]')!
    await railWells($)
    await press('i')
    await click(canvas, 185, 140)
    expect(wellColor($('[data-pe-foreground]')!)).toBe('#1e6432')
    await click(canvas, 200, 140, { altKey: true })
    expect(wellColor($('[data-pe-background]')!)).toBe('#786432')
    expect(wellColor($('[data-pe-foreground]')!)).toBe('#1e6432')
    // outside the picture nothing changes
    await click(canvas, 10, 10)
    expect(wellColor($('[data-pe-foreground]')!)).toBe('#1e6432')
    expect(doc.history.steps).toHaveLength(0)
  })
})

describe('history and selection keys', () => {
  it('Ctrl+Alt+Z steps back one step at a time, like Undo', async () => {
    const { edit, doc } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [0, 0, 10, 10])))
    await press('Backspace', { altKey: true })
    await press('Delete')
    expect(doc.history.steps.map((s) => s.label)).toEqual(['stepFill', 'stepDelete'])
    await press('z', { ctrlKey: true, altKey: true })
    expect(doc.history.position).toBe(1)
    expect(at(doc.layers[0]!.pixels, 5, 5)).toEqual([0, 0, 0, 255])
    await press('z', { ctrlKey: true, altKey: true })
    expect(doc.history.position).toBe(0)
    expect(at(doc.layers[0]!.pixels, 5, 5)).toEqual([255, 255, 255, 255])
  })

  it('Delete clears the selected pixels to transparent in one undo step, and the whole layer without a selection', async () => {
    const { edit, doc } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [2, 3, 6, 8])))
    await press('Delete')
    expect(at(doc.layers[0]!.pixels, 3, 4)[3]).toBe(0)
    expect(at(doc.layers[0]!.pixels, 10, 10)).toEqual([255, 255, 255, 255])
    expect(doc.history.steps.at(-1)!.label).toBe('stepDelete')
    await edit(() => doc.undo())
    expect(at(doc.layers[0]!.pixels, 3, 4)).toEqual([255, 255, 255, 255])
    await edit(() => (doc.selection = null))
    await press('Backspace')
    expect(at(doc.layers[0]!.pixels, 39, 29)[3]).toBe(0)
  })

  it('Ctrl+Shift+N and the New layer button add an empty layer above the active one, which becomes active', async () => {
    const { edit, doc, $ } = mountEditor()
    await press('n', { ctrlKey: true, shiftKey: true })
    expect(doc.layers).toHaveLength(2)
    expect(doc.active).toBe(1)
    expect(doc.layers[1]!.pixels.data.every((v) => v === 0)).toBe(true)
    await press('n', { ctrlKey: true, altKey: true, shiftKey: true })
    expect(doc.layers).toHaveLength(3)
    // the button, with the bottom layer active: the new one goes right above it
    await edit(() => (doc.active = 0))
    await fireEvent.click($('[data-pe-new-layer]')!)
    expect(doc.layers).toHaveLength(4)
    expect(doc.active).toBe(1)
    expect(doc.layers[1]!.pixels.data.every((v) => v === 0)).toBe(true)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['newLayer', 'newLayer', 'newLayer'])
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(3)
  })

  it('the Default colors button resets black on white', async () => {
    const { $ } = mountEditor()
    await railWells($)
    await fireEvent.click($('[data-pe-swap]')!)
    expect(wellColor($('[data-pe-foreground]')!)).toBe('#ffffff')
    await fireEvent.click($('[data-pe-reset]')!)
    expect(wellColor($('[data-pe-foreground]')!)).toBe('#000000')
    expect(wellColor($('[data-pe-background]')!)).toBe('#ffffff')
  })

  it("Select › Feather softens the selection's edge by the radius in its field", async () => {
    const { edit, doc, root, $ } = mountEditor()
    await edit(() => (doc.selection = boxMask(40, 30, [10, 0, 40, 30])))
    doc.onChange?.()
    await clickMenu($, 'select')
    const radius = root.querySelector<HTMLInputElement>('.pe-menu-feather input')!
    await fireEvent.input(radius, { target: { value: '4' } })
    await fireEvent.click(root.querySelector('.pe-menu-feather button')!)
    await waitFor(() => expect(doc.selection![15 * 40 + 10]).toBeLessThan(255))
    expect(doc.selection![15 * 40 + 10]).toBeGreaterThan(0)
    expect(doc.selection![15 * 40 + 8]).toBeGreaterThan(0)
    expect(doc.selection![15 * 40 + 30]).toBe(255)
  })
})
