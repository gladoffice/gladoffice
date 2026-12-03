// SPDX-License-Identifier: Apache-2.0
// Warps (docs/spec/image-editor.md, Full image editor › Warps): Mesh warp, Liquify, the
// smudge's feel with Finger painting, and the four-corner frame's edge handles.
import { describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { smudgeFeel, Stroke } from '../src/paint'
import { combine } from '../src/selection'
import type { ToolContext, ToolHandler, ToolPointer } from '../src/tools/context'
import { boxQuad, edgeHandles, moveEdge } from '../src/transform'
import { liquify, type LiquifyHandler } from '../src/warp/liquify.svelte'
import { meshWarp, type MeshHandler } from '../src/warp/mesh'
import { at, solid } from './harness'

function context(doc: PictureDoc): ToolContext {
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#ff0000', background: '#ffffff' },
    brush: { size: 10, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
    version: 0,
    busy: false,
    track: <T>(work: Promise<T>) => work,
    async quiesce(this: { busy: boolean }) {
      this.busy = true
    },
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
    rgb: () => [255, 0, 0],
    dialog() {},
    undo: () => doc.undo(),
    redo: () => doc.redo(),
    enterMode() {},
    exitMode() {},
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

/** a drag from a to b in steps of a pixel */
function drag(tool: ToolHandler, a: [number, number], b: [number, number]) {
  tool.down(p(...a))
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
  for (let i = 1; i <= n; i++)
    tool.move(p(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n))
  tool.up(p(...b))
}

/** a white picture with a horizontal grey ramp and a black block round (cx, cy) */
function picture(width: number, height: number, block: [number, number, number]) {
  const px = solid(width, height, [255, 255, 255, 255])
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = Math.hypot(x + 0.5 - block[0], y + 0.5 - block[1]) <= block[2] ? 0 : 120 + x * 3
      px.data.set([v, v, v, 255], (y * width + x) * 4)
    }
  return new PictureDoc(width, height, px)
}

const grey = (doc: PictureDoc, x: number, y: number) => at(doc.layer.pixels, x, y)[0]!

describe('warps', () => {
  it('mesh warp moves the picture with its points and leaves the edges when they stay', () => {
    const doc = picture(40, 30, [20, 15, 2.5])
    const before = new Uint8ClampedArray(doc.layer.pixels.data)
    const ctx = context(doc)
    const tool = meshWarp(ctx) as MeshHandler
    tool.activate!()
    expect(tool.grid).toBe(3)
    expect(tool.points).toHaveLength(16)
    tool.setGrid(2)
    expect(tool.points).toHaveLength(9)
    // the middle point (20, 15) to (27, 15): the block goes with it
    drag(tool, [20, 15], [27, 15])
    expect(tool.points[4]).toEqual([27, 15])
    expect(grey(doc, 26, 15)).toBeLessThan(40)
    expect(grey(doc, 20, 15)).toBeGreaterThan(100)
    // the edges stay where they were (the ramp is unchanged along them)
    for (let x = 0; x < 40; x++) {
      expect(Math.abs(grey(doc, x, 0) - before[x * 4]!)).toBeLessThanOrEqual(2)
      expect(Math.abs(grey(doc, x, 29) - before[(29 * 40 + x) * 4]!)).toBeLessThanOrEqual(2)
    }
    for (let y = 0; y < 30; y++) {
      expect(Math.abs(grey(doc, 0, y) - before[y * 40 * 4]!)).toBeLessThanOrEqual(2)
      expect(Math.abs(grey(doc, 39, y) - before[(y * 40 + 39) * 4]!)).toBeLessThanOrEqual(2)
    }
    // Enter applies: one step; undo brings the picture back
    const steps = doc.history.position
    expect(tool.commit!()).toBe(true)
    expect(doc.history.position).toBe(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('meshWarp')
    expect(grey(doc, 26, 15)).toBeLessThan(40)
    doc.undo()
    expect([...doc.layer.pixels.data]).toEqual([...before])
    // Escape cancels: the layer as it was, no step
    tool.activate!()
    drag(tool, [20, 15], [10, 8])
    expect(tool.cancel!()).toBe(true)
    expect([...doc.layer.pixels.data]).toEqual([...before])
    expect(doc.history.position).toBe(steps)
  })

  it('liquify pushes, twirls, puckers, bloats and reconstructs', () => {
    const run = (
      setup: (tool: LiquifyHandler) => void,
      block: [number, number, number] = [20, 20, 5],
    ) => {
      const doc = picture(40, 40, block)
      const tool = liquify(context(doc)) as LiquifyHandler
      tool.activate!()
      tool.state.size = 20
      tool.state.strength = 100
      setup(tool)
      expect(tool.commit!()).toBe(true)
      expect(doc.history.steps.at(-1)!.label).toBe('liquify')
      return doc
    }
    const press = (tool: LiquifyHandler, x: number, y: number, times: number) => {
      tool.down(p(x, y))
      for (let i = 0; i < times; i++) tool.move(p(x, y))
      tool.up(p(x, y))
    }
    // Push: the block follows the drag
    const pushed = run((tool) => {
      tool.state.tool = 'push'
      drag(tool, [20, 20], [28, 20])
    })
    expect(grey(pushed, 26, 20)).toBeLessThan(60)
    // Twirl: a bar through the centre turns about it
    const twirled = run(
      (tool) => {
        tool.state.tool = 'twirl'
        press(tool, 20, 20, 8)
      },
      [20, 20, 0],
    )
    // the ramp's columns are no longer upright: a column's pixels above and below the centre differ
    expect(Math.abs(grey(twirled, 20, 15) - grey(twirled, 20, 25))).toBeGreaterThan(6)
    // Pucker: the block shrinks; Bloat: it grows
    const puckered = run((tool) => {
      tool.state.tool = 'pucker'
      press(tool, 20, 20, 6)
    })
    expect(grey(puckered, 24, 20)).toBeGreaterThan(100)
    const bloated = run((tool) => {
      tool.state.tool = 'bloat'
      press(tool, 20, 20, 10)
    })
    expect(grey(bloated, 25, 20)).toBeLessThan(60)
    // Reconstruct: back to the picture as it was
    const rebuilt = run((tool) => {
      tool.state.tool = 'bloat'
      press(tool, 20, 20, 10)
      tool.state.tool = 'reconstruct'
      press(tool, 20, 20, 30)
    })
    expect(grey(rebuilt, 25, 20)).toBeGreaterThan(150)
    // Cancel leaves the layer
    const doc = picture(40, 40, [20, 20, 5])
    const before = [...doc.layer.pixels.data]
    const tool = liquify(context(doc)) as LiquifyHandler
    tool.activate!()
    tool.state.tool = 'bloat'
    press(tool, 20, 20, 6)
    expect(tool.cancel!()).toBe(true)
    expect([...doc.layer.pixels.data]).toEqual(before)
    expect(doc.history.position).toBe(0)
  })

  it('smudge with finger painting starts from the foreground colour', () => {
    const smudge = (finger: boolean) => {
      const doc = new PictureDoc(40, 10, solid(40, 10, [255, 255, 255, 255]))
      smudgeFeel.finger = finger
      try {
        const stroke = new Stroke(doc.layer.pixels, doc.begin('smudge'), {
          mode: 'smudge',
          size: 6,
          opacity: 1,
          hardness: 1,
          color: [0, 0, 255],
          strength: 0.8,
        })
        stroke.to(5, 5)
        stroke.to(20, 5)
      } finally {
        smudgeFeel.finger = false
      }
      return doc.layer.pixels
    }
    // without it the white picture stays white; with it the stroke starts blue and fades
    expect(at(smudge(false), 8, 5)).toEqual([255, 255, 255, 255])
    const finger = smudge(true)
    expect(at(finger, 5, 5)[0]).toBeLessThan(100)
    expect(at(finger, 5, 5)[2]).toBe(255)
    expect(at(finger, 10, 5)[0]).toBeLessThan(at(finger, 18, 5)[0]!)
    expect(at(finger, 35, 5)).toEqual([255, 255, 255, 255])
  })

  it('edge handles scale one side of the frame', () => {
    const q = boxQuad([10, 10, 30, 20])
    expect(edgeHandles(q)).toEqual([
      [20, 10],
      [30, 15],
      [20, 20],
      [10, 15],
    ])
    // the right side dragged 5 px right (and a little down, which is along the side)
    expect(moveEdge(q, 1, 5, 3)).toEqual([
      [10, 10],
      [35, 10],
      [35, 20],
      [10, 20],
    ])
    // the top side dragged up
    expect(moveEdge(q, 0, 2, -4)).toEqual([
      [10, 6],
      [30, 6],
      [30, 20],
      [10, 20],
    ])
  })
})

/** a 30 × 30 colour ramp */
function ramp() {
  const pixels = solid(30, 30, [0, 0, 0, 255])
  for (let y = 0; y < 30; y++)
    for (let x = 0; x < 30; x++) pixels.data.set([x * 8, y * 8, 100, 255], (y * 30 + x) * 4)
  return new PictureDoc(30, 30, pixels)
}
const copy = (doc: PictureDoc) => [...doc.layer.pixels.data]

// Pending operations (docs/spec/image-editor.md): Ctrl/⌘+Z steps back inside a warp, then cancels it
describe('pending warps', () => {
  it("Ctrl+Z and Ctrl+Shift+Z step through a mesh warp's point drags, then cancel it", () => {
    const doc = ramp()
    const exitMode = vi.fn()
    const tool = meshWarp({ ...context(doc), exitMode })
    const start = copy(doc)
    tool.activate!()
    drag(tool, [10, 10], [14, 12])
    const first = copy(doc)
    drag(tool, [20, 20], [17, 23])
    expect(copy(doc)).not.toEqual(first)
    tool.pending!()!.undo()
    expect(copy(doc)).toEqual(first)
    expect(tool.pending!()!.canRedo).toBe(true)
    tool.pending!()!.redo()
    expect(copy(doc)).not.toEqual(first)
    tool.pending!()!.undo()
    tool.pending!()!.undo()
    expect(copy(doc)).toEqual(start)
    expect(exitMode).not.toHaveBeenCalled()
    // nothing left: the warp is cancelled and the mode ends
    tool.pending!()!.undo()
    expect(exitMode).toHaveBeenCalledOnce()
    expect(tool.pending!()).toBeNull()
    expect(copy(doc)).toEqual(start)
    expect(doc.history.steps.length).toBe(0)
  })

  it('Ctrl+Z steps back a liquify stroke, then cancels liquify', () => {
    const doc = ramp()
    const exitMode = vi.fn()
    const tool = liquify({ ...context(doc), exitMode })
    tool.state.size = 12
    const start = copy(doc)
    tool.activate!()
    drag(tool, [8, 15], [14, 15])
    const first = copy(doc)
    expect(first).not.toEqual(start)
    drag(tool, [20, 10], [20, 18])
    tool.pending!()!.undo()
    expect(copy(doc)).toEqual(first)
    tool.pending!()!.redo()
    tool.pending!()!.undo()
    tool.pending!()!.undo()
    expect(copy(doc)).toEqual(start)
    tool.pending!()!.undo()
    expect(exitMode).toHaveBeenCalledOnce()
    expect(tool.pending!()).toBeNull()
    expect(doc.history.steps.length).toBe(0)
  })
})
