// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Shape layers (docs/spec/image-editor.md, Layer model › Shape layers): a shape tool's drag
// makes a new layer whose pixels are drawn from its vector source; the options bar edits it,
// Move and the free transform map its geometry, and a pixel edit rasterizes it.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { install, setBlend } from '../src/layers/model'
import { paint } from '../src/packs/paint'
import { combine } from '../src/selection'
import { addShapeLayer } from '../src/shape/layer'
import { drawShape, type ShapeSource } from '../src/shape/model'
import type { ToolContext, ToolHandler, ToolPointer } from '../src/tools/context'
import { pen, type PenHandler } from '../src/tools/pen'
import { shape, type ShapeHandler } from '../src/tools/shapes.svelte'
import type { TextSource } from '../src/text/commit'
import { at, clickMenu, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const RED = [255, 0, 0, 255]
const BLUE = [0, 0, 255, 255]
const rect = (box: [number, number, number, number], fill = '#ff0000'): ShapeSource => ({
  geometry: { kind: 'rect', box },
  fill,
  stroke: null,
})
const labels = (doc: PictureDoc) => doc.history.steps.map((s) => s.label)

/** a white 40 × 30 picture with a red rectangle shape layer at 10–20 × 5–15 */
function withShape(): PictureDoc {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  addShapeLayer(doc, rect([10, 5, 20, 15]), 'Rectangle 1', 'shapeRect')
  return doc
}

/** a tool context without the editor */
function context(doc: PictureDoc, foreground = '#ff0000'): ToolContext {
  const colors = { foreground, background: '#ffffff' }
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors,
    brush: { size: 6, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
    version: 0,
    busy: false,
    enqueue: (command) => Promise.resolve(command()),
    hold(this: { busy: boolean }) {
      this.busy = true
    },
    release(this: { busy: boolean }) {
      this.busy = false
    },
    cancellable: () => new AbortController().signal,
    percent: (share: number) => `${Math.round(share * 100)}%`,
    select: (m, mode) => (doc.selection = combine(doc.selection, m, mode)),
    setSelection: (m) => (doc.selection = m),
    recomposite() {},
    draw() {},
    notice() {},
    t: (k) => (k === 'shapeRect' ? 'Rectangle' : k),
    snapshot: () => doc.flatten(),
    rgb: () => [255, 0, 0],
    dialog() {},
    undo: () => doc.undo(),
    redo: () => doc.redo(),
    lang: 'en',
  } as ToolContext
}

const pointer = (x: number, y: number): ToolPointer => ({
  x,
  y,
  sx: x,
  sy: y,
  pressure: 1,
  pointerType: 'mouse',
  button: 0,
  buttons: 1,
  shift: false,
  alt: false,
  mod: false,
  clicks: 1,
  points: [{ x, y, pressure: 1 }],
})
function drag(tool: ToolHandler, a: [number, number], b: [number, number]) {
  tool.down(pointer(...a))
  tool.move(pointer(...b))
  tool.up({ ...pointer(...b), buttons: 0 })
}

/** a drag on the mounted editor's canvas (the 40 × 30 picture sits at (180, 135) at 100 %) */
async function canvasDrag(canvas: HTMLElement, from: [number, number], to: [number, number]) {
  const mouse = { button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }
  await fireEvent.pointerDown(canvas, { ...mouse, clientX: 180 + from[0], clientY: 135 + from[1] })
  await fireEvent.pointerMove(canvas, { ...mouse, clientX: 180 + to[0], clientY: 135 + to[1] })
  await fireEvent.pointerUp(canvas, { ...mouse, clientX: 180 + to[0], clientY: 135 + to[1] })
}

describe('shape layers', () => {
  it('the shape model draws the fill inside and the stroke inside a closed edge, centred on an open path', () => {
    const filled = drawShape(
      { ...rect([5, 5, 25, 25], '#0000ff'), stroke: { color: '#ff0000', width: 2 } },
      30,
      30,
    )
    // the stroke lies inside the edge, over the fill
    expect(at(filled, 5, 15)).toEqual(RED)
    expect(at(filled, 6, 15)).toEqual(RED)
    expect(at(filled, 7, 15)).toEqual(BLUE)
    expect(at(filled, 4, 15)[3]).toBe(0)
    // an open path's stroke is centred on it: a horizontal line at y = 10, 4 px wide
    const open = drawShape(
      {
        geometry: {
          kind: 'path',
          paths: [
            {
              closed: false,
              anchors: [
                { x: 2, y: 10, in: null, out: null, smooth: false },
                { x: 28, y: 10, in: null, out: null, smooth: false },
              ],
            },
          ],
        },
        fill: null,
        stroke: { color: '#ff0000', width: 4 },
      },
      30,
      30,
    )
    expect(at(open, 15, 8)).toEqual(RED)
    expect(at(open, 15, 11)).toEqual(RED)
    expect(at(open, 15, 6)[3]).toBe(0)
    expect(at(open, 15, 13)[3]).toBe(0)
  })

  it('a shape drag makes a new shape layer each time', () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    doc.setLayer(0, { locked: true })
    const tool = shape('shapeRect')(context(doc)) as ShapeHandler
    drag(tool, [2, 2], [10, 10])
    drag(tool, [20, 2], [30, 10])
    // a locked active layer does not stop it: each drag is its own layer, named and active
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Rectangle 1', 'Rectangle 2'])
    expect(doc.active).toBe(2)
    expect(labels(doc)).toEqual(['stepLayerLock', 'shapeRect', 'shapeRect'])
    expect(doc.layers[1]!.shape).toEqual({
      geometry: { kind: 'rect', box: [2, 2, 10, 10] },
      fill: '#ff0000',
      stroke: null,
    })
    expect(at(doc.layers[2]!.pixels, 25, 5)).toEqual(RED)
    expect(at(doc.layers[2]!.pixels, 5, 5)[3]).toBe(0)
    expect(at(doc.layers[0]!.pixels, 5, 5)).toEqual([255, 255, 255, 255])
    doc.undo()
    expect(doc.layers).toHaveLength(2)
  })

  it('changing the fill redraws the layer in one undo step', () => {
    const doc = withShape()
    const tool = shape('shapeRect')(context(doc)) as ShapeHandler
    expect(tool.active()?.fill).toBe('#ff0000')
    const steps = doc.history.steps.length
    // a run of colour changes less than a second apart is one step
    tool.set({ fillColor: '#00ff00' })
    tool.set({ fillColor: '#0000ff' })
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(labels(doc).at(-1)).toBe('editShape')
    expect(doc.layer.shape!.fill).toBe('#0000ff')
    expect(at(doc.layer.pixels, 15, 10)).toEqual(BLUE)
    // the tool takes the value for its next shapes too
    expect(tool.state.fillColor).toBe('#0000ff')
    doc.undo()
    expect(doc.layer.shape!.fill).toBe('#ff0000')
    expect(at(doc.layer.pixels, 15, 10)).toEqual(RED)
    // a stroke on, then the fill off: only the band inside the edge stays
    vi.spyOn(performance, 'now').mockReturnValue(1e9)
    tool.set({ stroke: true, strokeColor: '#0000ff', width: 2 })
    vi.spyOn(performance, 'now').mockReturnValue(2e9)
    tool.set({ fill: false })
    expect(doc.layer.shape).toEqual({
      geometry: { kind: 'rect', box: [10, 5, 20, 15] },
      fill: null,
      stroke: { color: '#0000ff', width: 2 },
    })
    expect(at(doc.layer.pixels, 10, 10)).toEqual(BLUE)
    expect(at(doc.layer.pixels, 15, 10)[3]).toBe(0)
  })

  it('a run of shape changes holds one copy of the layer, not one a change', () => {
    const doc = withShape()
    const tool = shape('shapeRect')(context(doc)) as ShapeHandler
    vi.spyOn(performance, 'now').mockReturnValue(1e9)
    tool.set({ fillColor: '#00ff00' })
    const { bytes } = doc.history.last!
    for (let blue = 10; blue < 40; blue++) tool.set({ fillColor: `#0000${blue}` })
    tool.set({ fillColor: '#0000ff' })
    expect(doc.history.last!.bytes).toBe(bytes)
    doc.undo()
    expect(doc.layer.shape!.fill).toBe('#ff0000')
    expect(at(doc.layer.pixels, 15, 10)).toEqual(RED)
    doc.redo()
    expect(doc.layer.shape!.fill).toBe('#0000ff')
    expect(at(doc.layer.pixels, 15, 10)).toEqual(BLUE)
  })

  it('two shapes changed in turn within a second are two undo steps and keep both changes', () => {
    const doc = withShape()
    addShapeLayer(doc, rect([25, 5, 35, 15]), 'Rectangle 2', 'shapeRect')
    const tool = shape('shapeRect')(context(doc)) as ShapeHandler
    const fills = () => doc.layers.slice(1).map((l) => l.shape!.fill)
    vi.spyOn(performance, 'now').mockReturnValue(1e9)
    doc.active = 1
    tool.set({ fillColor: '#00ff00' })
    doc.active = 2
    tool.set({ fillColor: '#0000ff' })
    expect(fills()).toEqual(['#00ff00', '#0000ff'])
    expect(at(doc.layers[1]!.pixels, 15, 10)).toEqual([0, 255, 0, 255])
    doc.undo()
    expect(fills()).toEqual(['#00ff00', '#ff0000'])
    doc.undo()
    expect(fills()).toEqual(['#ff0000', '#ff0000'])
  })

  it('a shape deleted and brought back between two changes keeps the first as its own step', () => {
    const doc = withShape()
    const tool = shape('shapeRect')(context(doc)) as ShapeHandler
    vi.spyOn(performance, 'now').mockReturnValue(1e9)
    tool.set({ fillColor: '#00ff00' })
    doc.removeLayer()
    doc.undo()
    tool.set({ fillColor: '#0000ff' })
    expect(at(doc.layer.pixels, 15, 10)).toEqual(BLUE)
    doc.undo()
    expect(doc.layer.shape!.fill).toBe('#00ff00')
    expect(at(doc.layer.pixels, 15, 10)).toEqual([0, 255, 0, 255])
    doc.undo()
    expect(doc.layer.shape!.fill).toBe('#ff0000')
  })

  it("a stroke's caps, corners and dashes draw as Photoshop's", () => {
    const anchor = (x: number, y: number) => ({ x, y, in: null, out: null, smooth: false })
    const path = (stroke: NonNullable<ShapeSource['stroke']>, ...pts: [number, number][]) =>
      drawShape(
        {
          geometry: {
            kind: 'path',
            paths: [{ closed: false, anchors: pts.map(([x, y]) => anchor(x, y)) }],
          },
          fill: null,
          stroke,
        },
        40,
        30,
      )
    const line = (more: Partial<NonNullable<ShapeSource['stroke']>>) =>
      path({ color: '#0000ff', width: 4, ...more }, [10, 15], [30, 15])
    // caps: round (the default) and square reach 2 px past the end, butt none
    expect(at(line({}), 8, 15)[3]).toBeGreaterThan(200)
    expect(at(line({ cap: 'square' }), 8, 15)[3]).toBe(255)
    expect(at(line({ cap: 'butt' }), 8, 15)[3]).toBe(0)
    expect(at(line({ cap: 'butt' }), 10, 15)[3]).toBe(255)
    // dashes of 2 widths and gaps of 2: on 10–18, off 18–26, on from 26
    const dashed = line({ cap: 'butt', dash: [2, 2] })
    expect(at(dashed, 14, 15)[3]).toBe(255)
    expect(at(dashed, 21, 15)[3]).toBe(0)
    expect(at(dashed, 27, 15)[3]).toBe(255)
    // corners: the outer corner of an L, 2.5 px out on both sides, is in a miter only
    const corner = (join: 'miter' | 'round' | 'bevel') =>
      path({ color: '#0000ff', width: 6, cap: 'butt', join }, [10, 10], [30, 10], [30, 25])
    expect(at(corner('miter'), 32, 7)[3]).toBe(255)
    expect(at(corner('round'), 32, 7)[3]).toBe(0)
    expect(at(corner('bevel'), 32, 7)[3]).toBe(0)
    // the bevel's triangle and the round corner cover the pixels nearer the corner
    expect(at(corner('bevel'), 31, 8)[3]).toBeGreaterThan(0)
    expect(at(corner('round'), 31, 8)[3]).toBe(255)
  })

  it("a closed shape's stroke lies inside, centred on or outside its edge as Align says", () => {
    const at4 = (align?: 'inside' | 'center' | 'outside') =>
      drawShape(
        {
          ...rect([10, 5, 20, 15], '#ff0000'),
          fill: null,
          stroke: { color: '#0000ff', width: 4, ...(align ? { align } : {}) },
        },
        40,
        30,
      )
    // the edge at x = 10: inside covers 10–14, centred 8–12, outside 6–10
    expect(at(at4(), 12, 10)).toEqual(BLUE)
    expect(at(at4(), 8, 10)[3]).toBe(0)
    expect(at(at4('center'), 9, 10)).toEqual(BLUE)
    expect(at(at4('center'), 11, 10)).toEqual(BLUE)
    expect(at(at4('center'), 13, 10)[3]).toBe(0)
    expect(at(at4('outside'), 7, 10)).toEqual(BLUE)
    expect(at(at4('outside'), 11, 10)[3]).toBe(0)
    // the options bar changes it on the active shape layer, in one step
    const doc = withShape()
    const tool = shape('shapeRect')(context(doc)) as ShapeHandler
    tool.set({ stroke: true })
    tool.set({ strokeAlign: 'outside' })
    expect(doc.layer.shape!.stroke).toEqual({ color: '#000000', width: 4, align: 'outside' })
    expect(at(doc.layer.pixels, 8, 10)[3]).toBe(255)
    tool.set({ strokeAlign: 'inside' })
    expect(doc.layer.shape!.stroke).toEqual({ color: '#000000', width: 4 })
  })

  it('a shape past the canvas edge is redrawn outside it too', () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    addShapeLayer(doc, rect([30, 5, 45, 15]), 'Rectangle 1', 'shapeRect')
    const tool = shape('shapeRect')(context(doc)) as ShapeHandler
    tool.set({ fillColor: '#0000ff' })
    // Pixels outside the canvas: the part past the right edge is blue too, none of it stale
    expect(at(doc.layer.pixels, 39, 10)).toEqual(BLUE)
    const o = doc.layer.outside!
    expect([o.x, o.y, o.pixels.width, o.pixels.height]).toEqual([40, 5, 5, 10])
    expect(at(o.pixels, 4, 5)).toEqual(BLUE)
    doc.undo()
    expect(at(doc.layer.pixels, 39, 10)).toEqual(RED)
    expect(at(doc.layer.outside!.pixels, 4, 5)).toEqual(RED)
  })

  it('moving a shape layer moves its geometry', async () => {
    const doc = withShape()
    const { $, edit } = mountEditor({ doc })
    await press('v')
    await edit(() => (doc.active = 0))
    // auto-select picks the shape layer under the pointer and the drag moves its geometry
    await canvasDrag($('[data-pe-canvas]')!, [15, 10], [20, 12])
    expect(doc.active).toBe(1)
    expect(labels(doc).at(-1)).toBe('move')
    expect(doc.layer.shape!.geometry).toEqual({ kind: 'rect', box: [15, 7, 25, 17] })
    expect(at(doc.layer.pixels, 24, 16)).toEqual(RED)
    expect(at(doc.layer.pixels, 12, 6)[3]).toBe(0)
    // nudges move it too
    await press('ArrowLeft')
    await waitFor(() =>
      expect(doc.layer.shape!.geometry).toEqual({ kind: 'rect', box: [14, 7, 24, 17] }),
    )
    await edit(() => doc.undo())
    await edit(() => doc.undo())
    expect(doc.layer.shape!.geometry).toEqual({ kind: 'rect', box: [10, 5, 20, 15] })
    expect(at(doc.layer.pixels, 10, 5)).toEqual(RED)
  })

  it('a free transform maps the geometry', async () => {
    const doc = withShape()
    const { $, edit } = mountEditor({ doc })
    await press('v')
    // a flip keeps the rectangle a rectangle, mirrored about its own centre (Tools › Move, Layer bounds)
    await fireEvent.click(await found($, '[data-pe-flip-h]', 3000))
    await fireEvent.click(await found($, '[data-pe-transform-apply]', 3000))
    await waitFor(() => expect(labels(doc).at(-1)).toBe('freeTransform'))
    expect(doc.layer.shape!.geometry).toEqual({ kind: 'rect', box: [10, 5, 20, 15] })
    expect(at(doc.layer.pixels, 15, 10)).toEqual(RED)
    // moved 10 px right, then a quarter turn makes it a path whose corners turned about its centre (25, 10)
    await press('ArrowRight', { shiftKey: true })
    await waitFor(() =>
      expect(doc.layer.shape!.geometry).toEqual({ kind: 'rect', box: [20, 5, 30, 15] }),
    )
    await fireEvent.click($('[title="Rotate 90° right"]')!)
    await fireEvent.click(await found($, '[data-pe-transform-apply]', 3000))
    await waitFor(() => expect(doc.layer.shape!.geometry.kind).toBe('path'))
    const g = doc.layer.shape!.geometry
    if (g.kind !== 'path') throw new Error('a path')
    const corners = g.paths[0]!.anchors.map((a) => [Math.round(a.x), Math.round(a.y)])
    expect(corners).toEqual([
      [30, 5],
      [30, 15],
      [20, 15],
      [20, 5],
    ])
    expect(at(doc.layer.pixels, 25, 10)).toEqual(RED)
    await edit(() => doc.undo())
    expect(doc.layer.shape!.geometry).toEqual({ kind: 'rect', box: [20, 5, 30, 15] })
  })

  it("the question's Rasterize acts on the layer it was asked for, whichever is chosen meanwhile", async () => {
    const doc = withShape()
    addShapeLayer(doc, rect([1, 1, 5, 5]), 'Rectangle 2', 'shapeRect')
    doc.active = 1
    const { $, edit } = mountEditor({ doc })
    await press('b')
    await canvasDrag($('[data-pe-canvas]')!, [15, 10], [17, 10])
    const question = await found($, '[data-pe-rasterize-question]', 3000)
    await edit(() => (doc.active = 2))
    await fireEvent.click(question.querySelector('[data-pe-question-primary]')!)
    await waitFor(() => expect(doc.layers[1]!.shape).toBeUndefined())
    expect(doc.layers[2]!.shape).toBeDefined()
  })

  it('a pixel tool asks to rasterize and Rasterize is one undo step', async () => {
    const doc = withShape()
    const { $, edit } = mountEditor({ doc })
    await press('b')
    const steps = doc.history.steps.length
    const canvas = $('[data-pe-canvas]')!
    await canvasDrag(canvas, [15, 10], [17, 10])
    const question = await found($, '[data-pe-rasterize-question]', 3000)
    expect(question.textContent).toContain(
      'This shape layer must be rasterized before proceeding. Its shape will no longer be editable.',
    )
    // the press painted nothing
    expect(doc.history.steps.length).toBe(steps)
    expect(question.querySelector('[data-pe-question-primary]')!.textContent).toBe('Rasterize')
    await fireEvent.click(question.querySelector('[data-pe-question-primary]')!)
    await waitFor(() => expect($('[data-pe-rasterize-question]')).toBeNull())
    expect(labels(doc).at(-1)).toBe('rasterizeLayer')
    expect(doc.layer.shape).toBeUndefined()
    // the next press paints
    await canvasDrag(canvas, [2, 2], [4, 2])
    expect(labels(doc).at(-1)).toBe('brush')
    await edit(() => doc.undo())
    await edit(() => doc.undo())
    expect(doc.layer.shape?.geometry.kind).toBe('rect')
    // Cancel leaves the shape layer as it was
    await canvasDrag(canvas, [15, 10], [17, 10])
    const again = await found($, '[data-pe-rasterize-question]', 3000)
    await fireEvent.click(again.querySelector('[data-pe-question-other]')!)
    await waitFor(() => expect($('[data-pe-rasterize-question]')).toBeNull())
    expect(doc.layer.shape?.geometry.kind).toBe('rect')
  })

  it('a filter on a shape layer rasterizes it in the same step', () => {
    const doc = withShape()
    const steps = doc.history.steps.length
    doc.edit('stepFill', (p) => p.data.fill(0))
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(doc.layer.shape).toBeUndefined()
    doc.undo()
    expect(doc.layer.shape?.geometry.kind).toBe('rect')
    expect(at(doc.layer.pixels, 15, 10)).toEqual(RED)
    doc.redo()
    expect(doc.layer.shape).toBeUndefined()
    // painting the layer's mask is not a pixel edit of the shape
    doc.undo()
    doc.layer.mask = {
      ...doc.layer,
      id: 999,
      shape: undefined,
      pixels: solid(40, 30, [255, 255, 255, 255]),
    }
    delete doc.layer.mask.shape
    doc.target = 'mask'
    doc.edit('stepFill', (p) => p.data.fill(0))
    doc.target = 'pixels'
    expect(doc.layer.shape?.geometry.kind).toBe('rect')
  })

  it('Layer › Rasterize layer turns a shape or text layer into pixels', async () => {
    const doc = withShape()
    const text: TextSource = {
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
    doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'Hi')
    doc.layer.text = text
    const { $, edit } = mountEditor({ doc })
    const open = () => clickMenu($, 'layer')
    await open()
    const row = () => $<HTMLButtonElement>('[data-pe-rasterize-layer]')!
    expect(row().getAttribute('data-command')).toBe('image.layer.rasterize')
    await fireEvent.click(row())
    await waitFor(() => expect(doc.layer.text).toBeUndefined())
    expect(labels(doc).at(-1)).toBe('rasterizeLayer')
    // the shape layer
    await edit(() => (doc.active = 1))
    await open()
    await fireEvent.click(row())
    await waitFor(() => expect(doc.layers[1]!.shape).toBeUndefined())
    expect(at(doc.layers[1]!.pixels, 15, 10)).toEqual(RED)
    // a plain pixel layer: the row is off
    await open()
    expect(row().getAttribute('aria-disabled') === 'true' || row().hasAttribute('disabled')).toBe(
      true,
    )
    await edit(() => doc.undo())
    expect(doc.layers[1]!.shape?.geometry.kind).toBe('rect')
  })

  it('Make shape turns the work path into a shape layer', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const tool = pen(context(doc, '#0000ff')) as PenHandler
    for (const [x, y] of [
      [5, 5],
      [30, 5],
      [30, 25],
    ] as const) {
      tool.down(pointer(x, y))
      tool.up({ ...pointer(x, y), buttons: 0 })
    }
    await tool.makeShape()
    expect(labels(doc)).toEqual(['makeShape'])
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Shape 1'])
    // an open path: stroked, centred, with the brush's size, no fill
    const made = doc.layer.shape!
    expect(made.fill).toBeNull()
    expect(made.stroke).toEqual({ color: '#0000ff', width: 6 })
    expect(made.geometry.kind).toBe('path')
    expect(at(doc.layer.pixels, 17, 5)).toEqual(BLUE)
    expect(at(doc.layer.pixels, 17, 15)[3]).toBe(0)
    expect(tool.state.path).toBeNull()
    // a closed path is filled
    for (const [x, y] of [
      [5, 5],
      [30, 5],
      [30, 25],
      [5, 5],
    ] as const) {
      tool.down(pointer(x, y))
      tool.up({ ...pointer(x, y), buttons: 0 })
    }
    await tool.makeShape()
    expect(doc.layer.name).toBe('Shape 2')
    expect(doc.layer.shape!.fill).toBe('#0000ff')
    expect(doc.layer.shape!.stroke).toBeNull()
    expect(at(doc.layer.pixels, 25, 10)).toEqual(BLUE)
  })

  it('a shape layer row has the shape badge and its blend mode and opacity work', async () => {
    const doc = withShape()
    doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'Plain')
    const { $, edit } = mountEditor({ doc, packs: [paint] })
    const badge = await found($, '[data-pe-layer="1"] [data-pe-shape-badge]', 3000)
    // a tooltip alone names no picture
    expect([badge.getAttribute('role'), badge.getAttribute('aria-label')]).toEqual([
      'img',
      badge.title,
    ])
    expect(badge.getAttribute('title')).toBe('Shape layer')
    expect($('[data-pe-layer="2"] [data-pe-shape-badge]')).toBeNull()
    // opacity and a blend mode act on its pixels, the shape kept
    await edit(() => doc.setLayer(1, { opacity: 0.5 }))
    expect(at(doc.flatten(), 15, 10)).toEqual([255, 128, 128, 255])
    await edit(() => setBlend(doc, 1, 'multiply'))
    await edit(() => doc.setLayer(1, { opacity: 1 }))
    expect(at(doc.flatten(), 15, 10)).toEqual(RED)
    expect(doc.layers[1]!.shape?.geometry.kind).toBe('rect')
  })

  it('export renders shape layers', () => {
    const doc = withShape()
    install(doc)
    expect(at(doc.flatten(), 15, 10)).toEqual(RED)
    expect(at(doc.flatten(), 5, 10)).toEqual([255, 255, 255, 255])
  })
})
