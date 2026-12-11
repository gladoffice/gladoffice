// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Move tool's Auto-select (docs/spec/image-editor.md, Tools › Move): a press picks the
// topmost layer with a visible pixel under the pointer and the same drag moves it.
import { fireEvent } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { layerAt } from '../src/editor/transform'
import { addShapeLayer } from '../src/shape/layer'
import { at, boxMask, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** a 40 × 30 picture: the background (white, or clear), a red square at 20–30 × 10–20 on the layer above, then an empty top layer */
function picture(clear = false) {
  const doc = new PictureDoc(40, 30, solid(40, 30, clear ? [0, 0, 0, 0] : [255, 255, 255, 255]))
  const red = solid(40, 30, [0, 0, 0, 0])
  for (let y = 10; y < 20; y++)
    for (let x = 20; x < 30; x++) red.data.set([255, 0, 0, 255], (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'empty')
  return doc
}
/** the 40 × 30 picture sits at (180, 135) at 100 % */
async function drag(
  canvas: HTMLElement,
  from: [number, number],
  to: [number, number],
  init: Record<string, unknown> = {},
) {
  await fireEvent.pointerDown(canvas, {
    clientX: 180 + from[0],
    clientY: 135 + from[1],
    button: 0,
    buttons: 1,
    pointerId: 1,
    ...init,
  })
  await fireEvent.pointerMove(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    buttons: 1,
    pointerId: 1,
    ...init,
  })
  await fireEvent.pointerUp(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    button: 0,
    pointerId: 1,
    ...init,
  })
}

describe('Move auto-select', () => {
  it("a press on a layer's pixels makes it active and the drag moves it", async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    expect(doc.active).toBe(2)
    await press('v')
    await drag($('[data-pe-canvas]')!, [25, 15], [30, 15])
    expect(doc.active).toBe(1)
    expect(at(doc.layers[1]!.pixels, 34, 15)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[1]!.pixels, 22, 15)[3]).toBe(0)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['newLayer', 'newLayer', 'move'])
  })

  it('the topmost layer with a visible pixel wins', () => {
    const doc = picture()
    expect(layerAt(doc, 25, 15)).toBe(1)
    expect(layerAt(doc, 5, 5)).toBe(0)
    // a hidden layer, or one at 0 % opacity, is never picked
    doc.layers[1]!.visible = false
    expect(layerAt(doc, 25, 15)).toBe(0)
    doc.layers[1]!.visible = true
    doc.layers[1]!.opacity = 0
    expect(layerAt(doc, 25, 15)).toBe(0)
  })

  it('a right-click with Move lists the layers under the pointer and a row makes one active', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.contextMenu(canvas, { clientX: 205, clientY: 150, button: 2 })
    const menu = await vi.waitFor(() => {
      const m = $('[data-pe-menu="layers"]')
      expect(m).not.toBeNull()
      return m!
    })
    // the topmost first: the red square, then the background (the empty layer shows nothing)
    const rows = [...menu.querySelectorAll('[data-pe-layer-pick]')]
    expect(rows.map((r) => r.textContent!.trim())).toEqual(['red', doc.layers[0]!.name])
    expect(menu.getAttribute('aria-label')).toBe('Layers under the pointer')
    await fireEvent.click(rows[1]!)
    expect(doc.active).toBe(0)
    expect($('[data-pe-menu="layers"]')).toBeNull()
    // with another tool, no menu
    await press('b')
    await fireEvent.contextMenu(canvas, { clientX: 205, clientY: 150, button: 2 })
    expect($('[data-pe-menu="layers"]')).toBeNull()
  })

  it('a press on transparent pixels keeps the active layer', async () => {
    const doc = picture(true)
    const { $ } = mountEditor({ doc })
    await press('v')
    await drag($('[data-pe-canvas]')!, [5, 5], [8, 5])
    expect(doc.active).toBe(2)
  })

  it('Ctrl/⌘ moves the active layer', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    await drag($('[data-pe-canvas]')!, [25, 15], [30, 15], { ctrlKey: true })
    expect(doc.active).toBe(2)
    expect(at(doc.layers[1]!.pixels, 22, 15)).toEqual([255, 0, 0, 255])
  })

  it("with a selection the active layer's pixels move", async () => {
    const doc = picture()
    doc.active = 0
    doc.selection = boxMask(40, 30, [0, 0, 10, 10])
    const { $ } = mountEditor({ doc })
    await press('v')
    await drag($('[data-pe-canvas]')!, [25, 15], [30, 15])
    expect(doc.active).toBe(0)
  })

  it("auto-select picks a text layer by its lettering's box", () => {
    const doc = picture()
    // a text layer whose lettering is two thin strokes, at 2–12 × 20–28, moved 3 px right since it was drawn
    const letters = solid(40, 30, [0, 0, 0, 0])
    for (let y = 20; y < 28; y++)
      for (const x of [5, 14]) letters.data.set([0, 0, 0, 255], (y * 40 + x) * 4)
    doc.addLayer(letters, 'Hi')
    doc.layer.text = {
      spec: {
        x: 2,
        y: 20,
        value: 'Hi',
        font: 'sans-serif',
        size: 8,
        bold: false,
        color: '#000000',
        box: { extra: {}, css: '' },
      },
      box: [2, 20, 12, 28],
    }
    // between the letters: the text, not the background under it
    expect(layerAt(doc, 9, 24)).toBe(3)
    // outside its box: the layer below
    expect(layerAt(doc, 20, 24)).toBe(0)
    doc.layers[3]!.visible = false
    expect(layerAt(doc, 9, 24)).toBe(0)
  })

  it('auto-select picks a shape layer by its drawn pixels', () => {
    const doc = picture()
    addShapeLayer(
      doc,
      {
        geometry: { kind: 'ellipse', box: [0, 0, 40, 30] },
        fill: null,
        stroke: { color: '#000000', width: 2 },
      },
      'Ellipse 1',
      'shapeEllipse',
    )
    // its stroke, not the hole inside it
    expect(layerAt(doc, 1, 15)).toBe(3)
    expect(layerAt(doc, 25, 15)).toBe(1)
  })
})
