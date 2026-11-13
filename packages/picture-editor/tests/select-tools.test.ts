// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Ellipse select, the polygonal and magnetic lassos and crop (docs/spec/picture-editor.md,
// Selection tools), driven through their handlers with a small context.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { select } from '../src/packs/select'
import { blank, type Pixels } from '../src/pixels'
import { bounds, combine, outline, outlinePaths } from '../src/selection'
import type { ToolContext, ToolHandler, ToolPointer } from '../src/tools/context'
import { crop, type CropHandler } from '../src/tools/crop.svelte'
import { ellipse } from '../src/tools/ellipse'
import { magnetic, type MagneticHandler } from '../src/tools/magnetic'
import { polygonLasso } from '../src/tools/polygon-lasso'
import { boxMask, mountEditor, press, solid, stubBrowser } from './harness'

function context(doc: PictureDoc): ToolContext {
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#ff0000', background: '#ffffff' },
    brush: { size: 10, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
    version: 0,
    busy: false,
    select: (m, mode) => {
      const next = combine(doc.selection, m, mode)
      doc.selection = bounds(next, doc.width, doc.height) ? next : null
    },
    setSelection: (m) => (doc.selection = m),
    recomposite() {},
    draw() {},
    notice() {},
    t: (k) => k,
    snapshot: () => doc.flatten(),
    rgb: () => [255, 0, 0],
    dialog() {},
    undo: () => doc.undo(),
    redo: () => doc.redo(),
  } as ToolContext
}

const p = (x: number, y: number, extra: Partial<ToolPointer> = {}): ToolPointer => ({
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
  ...extra,
})

/** a drag from one point to another */
function drag(tool: ToolHandler, from: [number, number], to: [number, number], extra: Partial<ToolPointer> = {}) {
  tool.down(p(...from, extra))
  tool.move(p(...to, extra))
  void tool.up(p(...to, { ...extra, buttons: 0 }))
}

/** a click (down and up) */
function click(tool: ToolHandler, x: number, y: number, extra: Partial<ToolPointer> = {}) {
  tool.down(p(x, y, extra))
  void tool.up(p(x, y, { ...extra, buttons: 0 }))
}

const key = (k: string) => ({ key: k }) as KeyboardEvent
const m = (doc: PictureDoc, x: number, y: number) => doc.selection?.[y * doc.width + x] ?? 0

/** a picture whose red rises 5 a pixel to the right and green 7 a pixel down */
function ramp(width: number, height: number): Pixels {
  const out = blank(width, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) out.data.set([5 * x, 7 * y, 100, 255], (y * width + x) * 4)
  return out
}

describe('selection tools', () => {
  it('ellipse select makes an antialiased ellipse mask and Shift keeps a circle', () => {
    const doc = new PictureDoc(40, 30)
    const tool = ellipse(context(doc))
    drag(tool, [10, 5], [30, 25])
    expect(m(doc, 20, 15)).toBe(255)
    expect(m(doc, 10, 5)).toBe(0)
    expect(m(doc, 29, 24)).toBe(0)
    expect(bounds(doc.selection!, 40, 30)).toEqual([10, 5, 30, 25])
    // antialiased: the edge has partly selected pixels
    expect([...doc.selection!].some((v) => v > 0 && v < 255)).toBe(true)
    // Shift while dragging keeps a circle in the larger side
    tool.down(p(2, 2))
    tool.move(p(22, 12, { shift: true }))
    void tool.up(p(22, 12, { shift: true, buttons: 0 }))
    expect(bounds(doc.selection!, 40, 30)).toEqual([2, 2, 22, 22])
    // Shift at the start adds, Alt subtracts
    drag(tool, [30, 2], [38, 10], { shift: true })
    expect(m(doc, 12, 12)).toBe(255)
    expect(m(doc, 34, 6)).toBe(255)
    drag(tool, [8, 8], [16, 16], { alt: true })
    expect(m(doc, 12, 12)).toBe(0)
    expect(m(doc, 4, 12)).toBe(255)
    // a click without a drag deselects
    click(tool, 5, 5)
    expect(doc.selection).toBeNull()
  })

  it('polygonal lasso closes its corners into the mask and Backspace removes the last corner', () => {
    const doc = new PictureDoc(40, 30)
    const tool = polygonLasso(context(doc))
    click(tool, 5, 5)
    click(tool, 30, 5)
    // the line follows the pointer; Shift keeps it to 45°
    tool.move(p(31, 24, { buttons: 0, shift: true }))
    click(tool, 31, 24, { shift: true })
    click(tool, 12, 28)
    // Backspace removes the last corner
    expect(tool.key!(key('Backspace'))).toBe(true)
    // a double-click closes the outline
    click(tool, 5, 25)
    click(tool, 5, 25, { clicks: 2 })
    expect(bounds(doc.selection!, 40, 30)).toEqual([5, 5, 30, 25])
    expect(m(doc, 6, 20)).toBe(255)
    expect(m(doc, 12, 27)).toBe(0)
    // a click on the first corner closes too; Escape drops an outline under way
    click(tool, 2, 2)
    click(tool, 10, 2)
    click(tool, 10, 10)
    click(tool, 2.5, 2.5)
    expect(bounds(doc.selection!, 40, 30)).toEqual([2, 2, 10, 10])
    click(tool, 20, 20)
    click(tool, 25, 20)
    expect(tool.cancel!()).toBe(true)
    expect(tool.cancel!()).toBe(false)
    expect(tool.key!(key('Backspace'))).toBe(false)
    // Enter closes; Alt at the start subtracts
    click(tool, 2, 2, { alt: true })
    click(tool, 6, 2)
    click(tool, 6, 10)
    click(tool, 2, 10)
    expect(tool.commit!()).toBe(true)
    expect(m(doc, 5, 3)).toBe(0)
    expect(m(doc, 8, 5)).toBe(255)
  })

  it('Ctrl+Z while drawing an outline removes its last corner, like Backspace', () => {
    const undo = (mod: 'ctrlKey' | 'metaKey' = 'ctrlKey') => ({ key: 'z', [mod]: true }) as unknown as KeyboardEvent
    const doc = new PictureDoc(40, 30)
    const lasso = polygonLasso(context(doc))
    // nothing under way: Ctrl+Z is the editor's undo
    expect(lasso.key!(undo())).toBe(false)
    click(lasso, 5, 5)
    click(lasso, 30, 5)
    click(lasso, 30, 25)
    expect(lasso.key!(undo())).toBe(true)
    expect(lasso.key!(undo('metaKey'))).toBe(true)
    // one corner is left; the next Ctrl+Z removes it and the outline with it
    expect(lasso.key!(undo())).toBe(true)
    expect(lasso.cancel!()).toBe(false)
    expect(doc.selection).toBeNull()
    const tool = magnetic(context(new PictureDoc(40, 30))) as MagneticHandler
    expect(tool.key!(undo())).toBe(false)
    click(tool, 5, 5)
    expect(tool.key!(undo())).toBe(true)
    expect(tool.cancel!()).toBe(false)
  })

  it('magnetic lasso follows an edge between two anchors', () => {
    // black on the left of x = 20, white on the right
    const picture = blank(40, 30)
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++) picture.data.set(x < 20 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * 40 + x) * 4)
    const doc = new PictureDoc(40, 30, picture)
    const tool = magnetic(context(doc)) as MagneticHandler
    expect(tool.state.width).toBe(10)
    expect(tool.state.contrast).toBe(10)
    expect(tool.state.frequency).toBe(57)
    click(tool, 20, 2)
    // the pointer 3 px off the edge: the outline keeps to the edge
    tool.move(p(23, 27, { buttons: 0 }))
    const path = tool.outline()
    expect(path.length).toBeGreaterThan(20)
    expect(path.at(-1)![1]).toBeGreaterThan(26)
    for (const [x] of path) expect(Math.abs(x - 20)).toBeLessThanOrEqual(1)
    // more anchors and Enter close the outline round the white side
    click(tool, 23, 27)
    tool.move(p(35, 27, { buttons: 0 }))
    click(tool, 35, 27)
    tool.move(p(35, 2, { buttons: 0 }))
    click(tool, 35, 2)
    // Backspace removes the last anchor, a click puts it back
    expect(tool.key!(key('Backspace'))).toBe(true)
    click(tool, 35, 2)
    expect(tool.commit!()).toBe(true)
    expect(m(doc, 28, 15)).toBe(255)
    expect(m(doc, 23, 15)).toBe(255)
    expect(m(doc, 17, 15)).toBe(0)
    expect(m(doc, 10, 15)).toBe(0)
    // Escape drops an outline under way
    click(tool, 5, 5)
    expect(tool.cancel!()).toBe(true)
    expect(tool.cancel!()).toBe(false)
  })
})

describe('crop', () => {
  it('crop cuts every layer to the frame as one undo step', () => {
    const doc = new PictureDoc(40, 30, ramp(40, 30))
    const top = blank(40, 30)
    top.data.set([9, 8, 7, 200], (6 * 40 + 11) * 4)
    doc.addLayer(top, 'Top')
    const before = doc.layers.map((l) => new Uint8ClampedArray(l.pixels.data))
    const steps = doc.history.steps.length
    const tool = crop(context(doc)) as CropHandler
    tool.activate!()
    expect(tool.state.frame).toEqual([0, 0, 40, 30])
    expect(tool.commit!()).toBe(false)
    // a handle resizes the frame; inside moves it, never past the picture
    drag(tool, [40, 30], [30, 20])
    expect(tool.state.frame).toEqual([0, 0, 30, 20])
    drag(tool, [15, 10], [40, 15])
    expect(tool.state.frame).toEqual([10, 5, 40, 25])
    drag(tool, [40, 25], [30, 20])
    expect(tool.state.frame).toEqual([10, 5, 30, 20])
    expect(tool.commit!()).toBe(true)
    expect([doc.width, doc.height]).toEqual([20, 15])
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('crop')
    expect([...doc.layers[0]!.pixels.data.subarray(0, 4)]).toEqual([50, 35, 100, 255])
    expect([...doc.layers[1]!.pixels.data.subarray((1 * 20 + 1) * 4, (1 * 20 + 1) * 4 + 4)]).toEqual([9, 8, 7, 200])
    // the frame starts again on the whole new picture
    expect(tool.state.frame).toEqual([0, 0, 20, 15])
    doc.undo()
    expect([doc.width, doc.height]).toEqual([40, 30])
    doc.layers.forEach((l, i) => expect(l.pixels.data).toEqual(before[i]))
    doc.redo()
    expect([doc.width, doc.height]).toEqual([20, 15])
    // the selection's box is the starting frame
    doc.undo()
    doc.selection = new Uint8Array(40 * 30)
    doc.selection.fill(255, 3 * 40 + 4, 3 * 40 + 9)
    tool.deactivate!()
    tool.activate!()
    expect(tool.state.frame).toEqual([4, 3, 9, 4])
    // Escape goes back to the whole picture
    expect(tool.cancel!()).toBe(true)
    expect(tool.state.frame).toEqual([0, 0, 40, 30])
  })

  it('crop aspect presets keep the frame\'s ratio', () => {
    const doc = new PictureDoc(40, 30)
    const tool = crop(context(doc)) as CropHandler
    tool.activate!()
    const ratio = () => {
      const [x0, y0, x1, y1] = tool.state.frame
      return (x1 - x0) / (y1 - y0)
    }
    tool.setAspect('1:1')
    expect(tool.state.frame).toEqual([5, 0, 35, 30])
    tool.setAspect('16:9')
    expect(ratio()).toBeCloseTo(16 / 9)
    // dragging a corner or an edge keeps the ratio
    drag(tool, [40, tool.state.frame[3]], [30, 10])
    expect(ratio()).toBeCloseTo(16 / 9)
    drag(tool, [tool.state.frame[0], (tool.state.frame[1] + tool.state.frame[3]) / 2], [12, 5])
    expect(ratio()).toBeCloseTo(16 / 9)
    for (const v of tool.state.frame) expect(v).toBeGreaterThanOrEqual(0)
    expect(tool.state.frame[2]).toBeLessThanOrEqual(40)
    expect(tool.state.frame[3]).toBeLessThanOrEqual(30)
    // the swap button turns 16:9 into 9:16
    tool.swap()
    expect(ratio()).toBeCloseTo(9 / 16)
    tool.setAspect('original')
    expect(ratio()).toBeCloseTo(9 / 12)
    tool.swap()
    expect(ratio()).toBeCloseTo(4 / 3)
    tool.state.customWidth = 2
    tool.state.customHeight = 1
    tool.setAspect('custom')
    expect(ratio()).toBeCloseTo(2)
    tool.swap()
    expect([tool.state.customWidth, tool.state.customHeight]).toEqual([1, 2])
    expect(ratio()).toBeCloseTo(0.5)
    // Free lets the frame take any shape
    tool.setAspect('free')
    drag(tool, [tool.state.frame[2], tool.state.frame[3]], [39, 29])
    expect(ratio()).not.toBeCloseTo(0.5)
  })

  it('straighten turns the picture and keeps the frame inside it', () => {
    const doc = new PictureDoc(40, 30, ramp(40, 30))
    const tool = crop(context(doc)) as CropHandler
    tool.activate!()
    tool.setAngle(20)
    expect(tool.state.angle).toBe(20)
    const [x0, y0, x1, y1] = tool.state.frame
    expect(x1 - x0).toBeLessThan(40)
    // every corner of the frame lies inside the turned picture
    const a = (-20 * Math.PI) / 180
    const inside = (x: number, y: number) => {
      const u = (x - 20) * Math.cos(a) - (y - 15) * Math.sin(a)
      const v = (x - 20) * Math.sin(a) + (y - 15) * Math.cos(a)
      return Math.abs(u) <= 20 + 1e-6 && Math.abs(v) <= 15 + 1e-6
    }
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const) expect(inside(x, y)).toBe(true)
    // a drag past the turned picture's edge stops at it
    drag(tool, [x1, y1], [40, 30])
    const f = tool.state.frame
    for (const [x, y] of [[f[0], f[1]], [f[2], f[1]], [f[2], f[3]], [f[0], f[3]]] as const) expect(inside(x, y)).toBe(true)
    tool.setAngle(99)
    expect(tool.state.angle).toBe(45)
    tool.setAngle(20)
    const g = tool.state.frame
    for (const [x, y] of [[g[0], g[1]], [g[2], g[3]]] as const) expect(inside(x, y)).toBe(true)
    expect(tool.commit!()).toBe(true)
    const [w, h] = [doc.width, doc.height]
    expect(w).toBeLessThan(40)
    // a pixel of the result is the picture turned by 20° under the frame
    const [fx0, fy0] = [Math.round(g[0]), Math.round(g[1])]
    const X = fx0 + Math.floor(w / 2) + 0.5
    const Y = fy0 + Math.floor(h / 2) + 0.5
    const sx = 20 + (X - 20) * Math.cos(a) - (Y - 15) * Math.sin(a)
    const sy = 15 + (X - 20) * Math.sin(a) + (Y - 15) * Math.cos(a)
    const i = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 4
    const out = doc.layers[0]!.pixels.data
    expect(Math.abs(out[i]! - 5 * (sx - 0.5))).toBeLessThan(2)
    expect(Math.abs(out[i + 1]! - 7 * (sy - 0.5))).toBeLessThan(2)
    expect(out[i + 3]).toBe(255)
    // the angle starts again at 0
    expect(tool.state.angle).toBe(0)
  })
})

describe('leaving crop', () => {
  beforeEach(stubBrowser)
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })
  const pressed = (root: HTMLElement) =>
    root.querySelector<HTMLElement>('[data-pe-group][aria-pressed="true"]')?.dataset.peTool
  /** the 40 × 30 picture sits at (180, 135): a drag in picture pixels on the canvas */
  async function dragOn(canvas: HTMLElement, from: [number, number], to: [number, number]) {
    await fireEvent.pointerDown(canvas, { clientX: 180 + from[0], clientY: 135 + from[1], button: 0, buttons: 1, pointerId: 1 })
    await fireEvent.pointerMove(canvas, { clientX: 180 + to[0], clientY: 135 + to[1], buttons: 1, pointerId: 1 })
    await fireEvent.pointerUp(canvas, { clientX: 180 + to[0], clientY: 135 + to[1], button: 0, pointerId: 1 })
  }

  it('switching tools with a changed crop frame asks, and each answer does what it says', async () => {
    const { doc, root, $ } = mountEditor({ packs: [select] })
    const canvas = $('[data-pe-canvas]')!
    const question = () => $('[data-pe-dialog]')
    await press('c')
    expect(pressed(root)).toBe('crop')
    // Crop loads when first chosen
    await waitFor(() => expect($('[data-pe-crop-aspect]')).not.toBeNull())
    await dragOn(canvas, [40, 30], [30, 20])
    // Cancel (Escape): stays in Crop with the frame as it is
    await press('b')
    await waitFor(() => expect(question()?.textContent).toContain('Apply the crop?'))
    // a second switch while the question is open does nothing
    await fireEvent.click($('[data-pe-group="brush"]')!)
    expect(root.querySelectorAll('[data-pe-dialog]').length).toBe(1)
    await press('Escape')
    await waitFor(() => expect(question()).toBeNull())
    expect(pressed(root)).toBe('crop')
    expect([doc.width, doc.height, doc.history.steps.length]).toEqual([40, 30, 0])
    // Don't crop: drops the frame and switches
    await press('b')
    await waitFor(() => expect(question()).not.toBeNull())
    await fireEvent.click($('[data-pe-crop-answer="dontCrop"]')!)
    await waitFor(() => expect(pressed(root)).toBe('brush'))
    expect(question()).toBeNull()
    expect([doc.width, doc.height, doc.history.steps.length]).toEqual([40, 30, 0])
    // and Crop is untouched again: back to it and away switches silently
    await press('c')
    await press('b')
    await waitFor(() => expect(pressed(root)).toBe('brush'))
    expect(question()).toBeNull()
    // Crop (Enter, the default): applies the crop and switches
    await press('c')
    await dragOn(canvas, [40, 30], [30, 20])
    await fireEvent.click($('[data-pe-group="brush"]')!)
    await waitFor(() => expect(question()).not.toBeNull())
    expect($('[data-pe-crop-answer="crop"]')).toBe(document.activeElement)
    await press('Enter')
    await waitFor(() => expect(pressed(root)).toBe('brush'))
    expect(question()).toBeNull()
    expect([doc.width, doc.height]).toEqual([30, 20])
    expect(doc.history.steps.map((s) => s.label)).toEqual(['crop'])
    // the Crop button does the same; Enter in Crop still applies without asking
    doc.undo()
    await press('c')
    await dragOn(canvas, [40, 30], [30, 20])
    await press('b')
    await waitFor(() => expect(question()).not.toBeNull())
    await fireEvent.click($('[data-pe-crop-answer="crop"]')!)
    await waitFor(() => expect(pressed(root)).toBe('brush'))
    expect([doc.width, doc.height]).toEqual([30, 20])
    doc.undo()
    await press('c')
    await dragOn(canvas, [40, 30], [30, 20])
    await press('Enter')
    expect([doc.width, doc.height]).toEqual([30, 20])
    expect(question()).toBeNull()
    expect(pressed(root)).toBe('crop')
  })

  it('an untouched crop frame switches tools silently', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const { root, $ } = mountEditor({ doc, packs: [select] })
    // a frame on the whole picture
    await press('c')
    await press('b')
    expect(pressed(root)).toBe('brush')
    // a frame that only started on the selection's box
    doc.selection = boxMask(40, 30, [4, 3, 20, 15])
    await press('c')
    expect(pressed(root)).toBe('crop')
    await press('b')
    await waitFor(() => expect(pressed(root)).toBe('brush'))
    expect($('[data-pe-dialog]')).toBeNull()
    expect([doc.width, doc.height, doc.history.steps.length]).toEqual([40, 30, 0])
  })
})

describe('handle hit areas', () => {
  it('crop handles answer within 12 px, and within 22 px on a touch screen', () => {
    const grabbed = (offset: number) => {
      const tool = crop(context(new PictureDoc(100, 80, ramp(100, 80)))) as CropHandler
      tool.activate!()
      // a drag that starts `offset` px left of the bottom-right handle
      drag(tool, [100 - offset, 80], [70, 60])
      return tool.state.frame[2] !== 100 || tool.state.frame[0] !== 0
    }
    expect(grabbed(11)).toBe(true)
    expect(grabbed(14)).toBe(false)
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    try {
      expect(grabbed(21)).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('marching ants', () => {
  it('the selection outline joins its edges into closed polylines, so the dashes run along a slanted edge', () => {
    // a staircase triangle: every row one pixel longer than the one above
    const width = 12
    const height = 10
    const mask = new Uint8Array(width * height)
    for (let y = 1; y < 9; y++) mask.fill(255, y * width + 1, y * width + 1 + y)
    // and a separate square
    for (let y = 2; y < 4; y++) mask.fill(255, y * width + 9, y * width + 11)
    const paths = outlinePaths(mask, width, height)
    expect(paths).toHaveLength(2)
    const length = (p: number[]) => {
      let sum = 0
      for (let i = 2; i < p.length; i += 2) sum += Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!)
      return sum
    }
    const edges = outline(mask, width, height)
    let total = 0
    for (let i = 0; i < edges.length; i += 4) total += Math.hypot(edges[i + 2]! - edges[i]!, edges[i + 3]! - edges[i + 1]!)
    expect(paths.reduce((sum, p) => sum + length(p), 0)).toBe(total)
    // each closes where it starts
    for (const p of paths) expect(p.slice(-2)).toEqual(p.slice(0, 2))
  })
})
