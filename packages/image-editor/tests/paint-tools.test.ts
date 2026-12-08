// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The paint tools (docs/spec/image-editor.md, Paint tools): paint bucket, gradient, the seven
// shapes, blur and sharpen, dodge and burn. Each keeps to the selection and is one named step.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { combine } from '../src/selection'
import { paint } from '../src/packs/paint'
import { bucket, type BucketHandler } from '../src/tools/bucket.svelte'
import type { ToolContext, ToolHandler, ToolPointer } from '../src/tools/context'
import { blur, sharpen, type FocusHandler } from '../src/tools/focus.svelte'
import { gradient, type GradientHandler } from '../src/tools/gradient.svelte'
import { shape, type ShapeHandler, type ShapeKind } from '../src/tools/shapes.svelte'
import { burn, dodge, type ToneHandler } from '../src/tools/tone.svelte'
import { at, boxMask, mountEditor, solid, stubBrowser } from './harness'

function context(doc: PictureDoc, foreground = '#ff0000', background = '#ffffff'): ToolContext {
  const hex = (h: string) =>
    [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
  const colors = { foreground, background }
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors,
    brush: { size: 10, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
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
    t: (k) => k,
    snapshot: () => doc.flatten(),
    rgb: (which) => hex(colors[which]),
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

/** a drag from a to b in a few moves */
function drag(
  tool: ToolHandler,
  a: [number, number],
  b: [number, number],
  extra: Partial<ToolPointer> = {},
) {
  tool.down(p(a[0], a[1], extra))
  for (let s = 1; s <= 4; s++) {
    const x = a[0] + ((b[0] - a[0]) * s) / 4
    const y = a[1] + ((b[1] - a[1]) * s) / 4
    tool.move(p(x, y, extra))
  }
  void tool.up(p(b[0], b[1], { ...extra, buttons: 0 }))
}

const clear = (w = 40, h = 30) => new PictureDoc(w, h)
const labels = (doc: PictureDoc) => doc.history.steps.map((s) => s.label)

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('paint bucket', () => {
  it('paint bucket fills connected pixels within the tolerance inside the selection', () => {
    // white on the left, black on the right, a near-white island inside the black
    const picture = solid(40, 30, [255, 255, 255, 255])
    for (let y = 0; y < 30; y++)
      for (let x = 20; x < 40; x++)
        picture.data.set(
          x >= 30 && x < 35 && y < 5 ? [245, 245, 245, 255] : [0, 0, 0, 255],
          (y * 40 + x) * 4,
        )
    picture.data.set([240, 240, 240, 255], (10 * 40 + 10) * 4)
    const doc = new PictureDoc(40, 30, picture)
    doc.selection = boxMask(40, 30, [0, 0, 40, 20])
    const tool = bucket(context(doc)) as BucketHandler
    expect(tool.state).toMatchObject({
      tolerance: 15,
      contiguous: true,
      opacity: 100,
      allLayers: false,
    })
    tool.down(p(5, 5))
    void tool.up(p(5, 5))
    const px = doc.layer.pixels
    expect(at(px, 5, 5)).toEqual([255, 0, 0, 255])
    expect(at(px, 10, 10)).toEqual([255, 0, 0, 255]) // within the tolerance
    expect(at(px, 5, 25)).toEqual([255, 255, 255, 255]) // outside the selection
    expect(at(px, 25, 5)).toEqual([0, 0, 0, 255]) // another colour
    expect(at(px, 32, 2)).toEqual([245, 245, 245, 255]) // not connected
    expect(labels(doc)).toEqual(['bucket'])
    doc.undo()
    expect(at(px, 5, 5)).toEqual([255, 255, 255, 255])
    // everywhere, at half opacity
    tool.state.contiguous = false
    expect(tool.amount!(50)).toBe(true)
    expect(tool.state.opacity).toBe(50)
    tool.down(p(5, 5))
    expect(at(px, 32, 2)[1]).toBeGreaterThan(100)
    expect(at(px, 32, 2)[1]).toBeLessThan(140)
    expect(at(px, 5, 5)[1]).toBeGreaterThan(120)
    // All layers compares against the visible picture
    doc.undo()
    doc.selection = null
    doc.addLayer(new PictureDoc(40, 30).layer.pixels, 'empty')
    tool.state.contiguous = true
    tool.state.opacity = 100
    tool.down(p(5, 5))
    expect(at(doc.layer.pixels, 25, 5)[3]).toBe(255) // the empty layer is all one colour
    doc.undo()
    tool.state.allLayers = true
    tool.down(p(5, 5))
    expect(at(doc.layer.pixels, 5, 5)).toEqual([255, 0, 0, 255])
    expect(at(doc.layer.pixels, 25, 5)[3]).toBe(0)
  })
})

describe('gradient', () => {
  it('gradient draws linear, radial, angle and diamond from foreground to background', () => {
    const doc = clear()
    const tool = gradient(context(doc, '#000000', '#ffffff')) as GradientHandler
    const red = (x: number, y: number) => at(doc.layer.pixels, x, y)[0]!
    const near = (v: number, want: number) => expect(Math.abs(v - want)).toBeLessThanOrEqual(6)
    drag(tool, [0, 15], [40, 15])
    expect(labels(doc)).toEqual(['gradient'])
    near(red(0, 15), 3)
    near(red(20, 3), 131)
    near(red(39, 29), 252)
    expect(at(doc.layer.pixels, 20, 15)[3]).toBe(255)
    // radial: the distance from the start
    tool.state.type = 'radial'
    drag(tool, [20, 15], [30, 15])
    near(red(20, 15), 18)
    near(red(14, 15), 140)
    expect(red(0, 0)).toBe(255)
    // angle: round the start, from the drag's direction
    tool.state.type = 'angle'
    drag(tool, [20, 15], [30, 15])
    near(red(30, 15), 0)
    near(red(20, 25), 64)
    near(red(10, 15), 128)
    near(red(20, 5), 191)
    // diamond: the distance along the drag plus across it
    tool.state.type = 'diamond'
    drag(tool, [20, 15], [30, 15])
    near(red(25, 15), 153)
    near(red(22, 17), 128)
    expect(red(35, 15)).toBe(255)
    expect(labels(doc)).toEqual(['gradient', 'gradient', 'gradient', 'gradient'])
    // reverse, and Shift keeps the drag to 45°
    tool.state.type = 'linear'
    tool.state.reverse = true
    drag(tool, [0, 0], [40, 6], { shift: true })
    near(red(1, 29), 246)
    near(red(38, 0), 12)
    // to transparent, at half opacity, inside the selection only
    const fresh = clear()
    fresh.selection = boxMask(40, 30, [0, 0, 20, 30])
    const t2 = gradient(context(fresh, '#00ff00')) as GradientHandler
    t2.state.colors = 'transparent'
    expect(t2.amount!(50)).toBe(true)
    drag(t2, [0, 15], [40, 15])
    expect(at(fresh.layer.pixels, 0, 0).slice(0, 3)).toEqual([0, 255, 0])
    near(at(fresh.layer.pixels, 0, 0)[3]!, 126)
    near(at(fresh.layer.pixels, 10, 0)[3]!, 95)
    expect(at(fresh.layer.pixels, 25, 0)[3]).toBe(0)
    // a click without a drag draws nothing
    t2.down(p(5, 5))
    void t2.up(p(5, 5, { buttons: 0 }))
    expect(labels(fresh)).toEqual(['gradient'])
  })
})

describe('shapes', () => {
  it('shapes draw rectangle, rounded rectangle, ellipse, polygon, star, line and arrow', () => {
    const draw = (
      kind: ShapeKind,
      a: [number, number],
      b: [number, number],
      set: Partial<ShapeHandler['state']> = {},
      extra: Partial<ToolPointer> = {},
    ) => {
      const doc = clear()
      const ctx = context(doc, '#0000ff')
      const tool = shape(kind)(ctx) as ShapeHandler
      Object.assign(tool.state, set)
      drag(tool, a, b, extra)
      expect(labels(doc)).toEqual([kind])
      // a new shape layer above the background (Layer model › Shape layers)
      expect(doc.layers).toHaveLength(2)
      expect(doc.layer.shape, kind).toBeTruthy()
      const alpha = (x: number, y: number) => at(doc.layer.pixels, x, y)[3]!
      let area = 0
      for (let i = 3; i < doc.layer.pixels.data.length; i += 4)
        area += doc.layer.pixels.data[i]! / 255
      // one undo step takes the shape layer away and redo brings it back
      const drawn = [...doc.layer.pixels.data]
      doc.undo()
      expect(doc.layers, kind).toHaveLength(1)
      doc.redo()
      expect([...doc.layer.pixels.data], kind).toEqual(drawn)
      return { doc, alpha, area, tool }
    }
    // rectangle: the dragged box, in the foreground colour
    const rect = draw('shapeRect', [5, 5], [15, 12])
    expect(at(rect.doc.layer.pixels, 10, 8)).toEqual([0, 0, 255, 255])
    expect(rect.alpha(4, 8)).toBe(0)
    expect(rect.area).toBeCloseTo(70, 0)
    // Shift keeps it square
    expect(draw('shapeRect', [5, 5], [15, 25], {}, { shift: true }).area).toBeCloseTo(400, 0)
    // a stroke without a fill: a ring of the width inside the box
    const ring = draw('shapeRect', [5, 5], [25, 25], {
      fill: false,
      stroke: true,
      strokeColor: '#0000ff',
      width: 2,
    })
    expect(ring.alpha(15, 15)).toBe(0)
    expect(ring.alpha(5, 15)).toBe(255)
    expect(ring.alpha(6, 15)).toBe(255)
    expect(ring.alpha(7, 15)).toBe(0)
    expect(ring.area).toBeCloseTo(400 - 256, -1)
    // rounded rectangle: its corners cut by the radius
    const rounded = draw('shapeRounded', [5, 5], [25, 25], { radius: 6 })
    expect(rounded.alpha(5, 5)).toBe(0)
    expect(rounded.alpha(15, 5)).toBe(255)
    expect(rounded.area).toBeLessThan(400)
    expect(rounded.area).toBeCloseTo(400 - (4 - Math.PI) * 36, -1)
    // ellipse: antialiased, π·a·b
    const ellipse = draw('shapeEllipse', [0, 0], [40, 20])
    expect(ellipse.area).toBeCloseTo(Math.PI * 20 * 10, -1)
    expect(ellipse.alpha(0, 0)).toBe(0)
    expect(ellipse.alpha(20, 10)).toBe(255)
    const edge = [...Array(40).keys()].map((x) => ellipse.alpha(x, 2))
    expect(edge.some((a) => a > 0 && a < 255)).toBe(true)
    // polygon: a regular polygon with a corner at the top, stretched to the dragged box
    const triangle = draw('shapePolygon', [10, 0], [30, 20], { sides: 3 })
    expect(triangle.alpha(20, 1)).toBeGreaterThan(0)
    expect(triangle.alpha(11, 2)).toBe(0)
    expect(triangle.alpha(11, 19)).toBe(255)
    expect(triangle.area).toBeCloseTo(200, -1)
    const hexagon = draw('shapePolygon', [10, 0], [30, 20], { sides: 6 })
    expect(hexagon.area).toBeCloseTo(300, -1)
    // star: inner corners at half the radius (5 R r sin 36° over its box, 1.902 R × 1.809 R)
    const star = draw('shapeStar', [10, 0], [30, 20], { points: 5 })
    expect(star.alpha(20, 10)).toBe(255)
    expect(star.alpha(20, 1)).toBeGreaterThan(0)
    expect(star.alpha(20, 19)).toBe(0)
    expect(star.area).toBeCloseTo(
      (400 * 5 * 0.5 * Math.sin(Math.PI / 5)) /
        (2 * Math.cos(Math.PI / 10) * (1 + Math.sin((3 * Math.PI) / 10))),
      -1,
    )
    // line: the width across, Shift keeps it to 45°
    const line = draw('shapeLine', [2, 10], [38, 13], { width: 4 }, { shift: true })
    expect(line.alpha(20, 9)).toBe(255)
    expect(line.alpha(20, 14)).toBe(0)
    expect(line.area).toBeCloseTo(36 * 4, -1)
    // arrow: a head at the end, three widths long
    const arrow = draw('shapeArrow', [2, 15], [38, 15], { width: 2 })
    expect(arrow.alpha(20, 15)).toBe(255)
    expect(arrow.alpha(20, 17)).toBe(0)
    expect(arrow.alpha(33, 16)).toBe(255)
    expect(arrow.alpha(28, 16)).toBe(0)
    expect(arrow.area).toBeCloseTo(30 * 2 + (6 * 6) / 2, -1)
    // the selection is not used (as in Photoshop)
    const doc = clear()
    doc.selection = boxMask(40, 30, [0, 0, 10, 30])
    const tool = shape('shapeRect')(context(doc))
    drag(tool, [0, 0], [20, 20])
    expect(at(doc.layer.pixels, 5, 5)[3]).toBe(255)
    expect(at(doc.layer.pixels, 15, 5)[3]).toBe(255)
    // shapes have no opacity: the digit keys go to the layer
    expect(tool.amount?.(50) ?? false).toBe(false)
  })
})

describe('blur, sharpen, dodge and burn', () => {
  it('blur softens and sharpen strengthens an edge under the dab', () => {
    const edge = (left: number, right: number) => {
      const picture = solid(40, 30, [right, right, right, 255])
      for (let y = 0; y < 30; y++)
        for (let x = 0; x < 20; x++) picture.data.set([left, left, left, 255], (y * 40 + x) * 4)
      return new PictureDoc(40, 30, picture)
    }
    const doc = edge(0, 255)
    const ctx = context(doc)
    const soft = blur(ctx) as FocusHandler
    expect(soft.brushOutline).toBe(true)
    expect(soft.amount!(80)).toBe(true)
    expect(soft.state.strength).toBe(80)
    drag(soft, [20, 5], [20, 25])
    const red = (d: PictureDoc, x: number, y: number) => at(d.layer.pixels, x, y)[0]!
    expect(red(doc, 19, 15)).toBeGreaterThan(20)
    expect(red(doc, 20, 15)).toBeLessThan(235)
    expect(red(doc, 5, 15)).toBe(0)
    expect(labels(doc)).toEqual(['blur'])
    // the selection limits it
    const kept = edge(0, 255)
    kept.selection = boxMask(40, 30, [0, 0, 40, 10])
    drag(blur(context(kept)), [20, 5], [20, 25])
    expect(red(kept, 19, 5)).toBeGreaterThan(20)
    expect(red(kept, 19, 20)).toBe(0)
    // sharpen: the difference from the mean added back, clamped
    const grey = edge(100, 150)
    const sharp = sharpen(context(grey)) as FocusHandler
    drag(sharp, [20, 5], [20, 25])
    expect(red(grey, 19, 15)).toBeLessThan(100)
    expect(red(grey, 20, 15)).toBeGreaterThan(150)
    expect(red(grey, 5, 15)).toBe(100)
    expect(labels(grey)).toEqual(['sharpen'])
    grey.undo()
    expect(red(grey, 19, 15)).toBe(100)
  })

  it('dodge lightens and burn darkens the chosen tonal range', () => {
    // dark on the top, light at the bottom, mid grey in the middle columns
    const make = () => {
      const picture = solid(40, 30, [215, 215, 215, 255])
      for (let y = 0; y < 15; y++)
        for (let x = 0; x < 40; x++) picture.data.set([40, 40, 40, 255], (y * 40 + x) * 4)
      return new PictureDoc(40, 30, picture)
    }
    const red = (d: PictureDoc, x: number, y: number) => at(d.layer.pixels, x, y)[0]!
    const stroke = (tool: ToolHandler, extra: Partial<ToolPointer> = {}) =>
      drag(tool, [20, 2], [20, 28], extra)
    // dodge, shadows: the dark part lightens more than the light part
    const a = make()
    const ctx = context(a)
    ctx.brush.size = 20
    const light = dodge(ctx) as ToneHandler
    expect(light.state).toMatchObject({ range: 'midtones', exposure: 50 })
    light.state.range = 'shadows'
    stroke(light)
    expect(red(a, 20, 8) - 40).toBeGreaterThan(5)
    expect(red(a, 20, 8) - 40).toBeGreaterThan(red(a, 20, 22) - 215)
    expect(labels(a)).toEqual(['dodge'])
    // burn, highlights: the light part darkens more than the dark part
    const b = make()
    const bctx = context(b)
    bctx.brush.size = 20
    const dark = burn(bctx) as ToneHandler
    dark.state.range = 'highlights'
    expect(dark.amount!(100)).toBe(true)
    expect(dark.state.exposure).toBe(100)
    stroke(dark)
    expect(215 - red(b, 20, 22)).toBeGreaterThan(5)
    expect(215 - red(b, 20, 22)).toBeGreaterThan(40 - red(b, 20, 8))
    expect(labels(b)).toEqual(['burn'])
    // each stroke is one undo step back to the picture before it
    for (const done of [a, b]) {
      done.undo()
      expect([...done.layer.pixels.data]).toEqual([...make().layer.pixels.data])
    }
    // Alt while painting uses the other one
    const c = make()
    const cctx = context(c)
    cctx.brush.size = 20
    const swapped = dodge(cctx) as ToneHandler
    swapped.state.range = 'highlights'
    stroke(swapped, { alt: true })
    expect(red(c, 20, 22)).toBeLessThan(215)
    expect(labels(c)).toEqual(['burn'])
    // the midtones of a mid grey move most
    const mid = new PictureDoc(40, 30, solid(40, 30, [128, 128, 128, 255]))
    const mctx = context(mid)
    mctx.brush.size = 20
    stroke(dodge(mctx))
    expect(red(mid, 20, 15)).toBeGreaterThan(140)
    expect(red(mid, 2, 15)).toBe(128)
  })

  it('the paint tools register in their groups and their options keep to one row', async () => {
    const { root, $ } = mountEditor({ packs: [paint] })
    const groups = {
      fill: ['gradient', 'bucket'],
      blur: ['blur', 'sharpen', 'smudge'],
      dodge: ['dodge', 'burn'],
      shapes: [
        'shapeRect',
        'shapeRounded',
        'shapeEllipse',
        'shapePolygon',
        'shapeStar',
        'shapeLine',
        'shapeArrow',
      ],
    }
    const bar = $('[data-pe-options]')!
    for (const [group, tools] of Object.entries(groups)) {
      await fireEvent.contextMenu($(`[data-pe-group="${group}"]`)!)
      // the flyout's module loads when one first opens (docs/spec/image-editor.md, Budgets)
      await vi.waitFor(() => expect($(`[data-pe-flyout="${group}"]`)).not.toBeNull())
      const rows = [
        ...root.querySelectorAll<HTMLElement>(`[data-pe-flyout="${group}"] [data-pe-flyout-tool]`),
      ]
      expect(rows.map((r) => r.dataset.peFlyoutTool)).toEqual(tools)
      for (const id of tools) {
        if (id !== tools[0]) await fireEvent.contextMenu($(`[data-pe-group="${group}"]`)!)
        await fireEvent.click($(`[data-pe-flyout-tool="${id}"]`)!)
        expect(
          root.querySelector('[data-pe-group][aria-pressed="true"]')?.getAttribute('data-pe-tool'),
        ).toBe(id)
        // the tool loads when first chosen
        if (id !== 'smudge') await waitFor(() => expect(bar.querySelector('label')).not.toBeNull())
        // one row (the shared Select's and colour field's own boxes aside)
        expect(
          bar.querySelector(
            ':is(div, p, ul, ol, section, table, br):not(.gladoffice-select, .menu-select)',
          ),
        ).toBeNull()
      }
    }
  })
})

describe('touch', () => {
  it('a second finger cancels the stroke under way and pinches to zoom', async () => {
    const { doc, $ } = mountEditor()
    const canvas = $('[data-pe-canvas]')!
    const touch = (id: number, x: number, y: number) => ({
      clientX: x,
      clientY: y,
      button: 0,
      buttons: 1,
      pointerId: id,
      pointerType: 'touch',
      isPrimary: id === 1,
    })
    // one finger paints a black stroke on the white picture
    await fireEvent.pointerDown(canvas, touch(1, 190, 145))
    await fireEvent.pointerMove(canvas, touch(1, 200, 145))
    expect(at(doc.layer.pixels, 15, 10)).not.toEqual([255, 255, 255, 255])
    // a second finger: the stroke goes, no undo step is left
    await fireEvent.pointerDown(canvas, touch(2, 220, 145))
    expect(at(doc.layer.pixels, 15, 10)).toEqual([255, 255, 255, 255])
    expect(doc.history.steps.length).toBe(0)
    // spreading the fingers to twice their distance zooms to 200 % about their middle
    await fireEvent.pointerMove(canvas, touch(2, 230, 145))
    await fireEvent.pointerMove(canvas, touch(1, 190, 145))
    await waitFor(() => expect($('[data-zoom-percent]')!.textContent!.trim()).toBe('200%'))
    await fireEvent.pointerUp(canvas, touch(2, 230, 145))
    await fireEvent.pointerMove(canvas, touch(1, 170, 150))
    await fireEvent.pointerUp(canvas, touch(1, 170, 150))
    // nothing was painted on the way
    expect(doc.history.steps.length).toBe(0)
  })
})
