// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Pen (docs/spec/image-editor.md, Full image editor › More selection tools), driven
// through its handler with a small context.
import { describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { blank } from '../src/pixels'
import { bounds, combine } from '../src/selection'
import type { ToolContext, ToolPointer } from '../src/tools/context'
import { pen, type PenHandler } from '../src/tools/pen'
import { at, solid } from './harness'

function context(doc: PictureDoc): ToolContext {
  const ctx = {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#ff0000', background: '#ffffff' },
    brush: { size: 4, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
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
    rgb: (which) => {
      const hex = ctx.colors[which]
      return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
    },
    dialog() {},
    undo: () => doc.undo(),
    redo: () => doc.redo(),
  } as ToolContext
  return ctx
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

/** a click (down and up at one point) */
function click(tool: PenHandler, x: number, y: number, extra: Partial<ToolPointer> = {}) {
  tool.down(p(x, y, extra))
  tool.up(p(x, y, { ...extra, buttons: 0 }))
}

/** a press at one point, a drag to another and the release there */
function drag(
  tool: PenHandler,
  from: [number, number],
  to: [number, number],
  extra: Partial<ToolPointer> = {},
) {
  tool.down(p(...from, extra))
  tool.move(p((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra))
  tool.move(p(...to, extra))
  tool.up(p(...to, { ...extra, buttons: 0 }))
}

const key = (k: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key: k, ...init })

/** a closed path: a corner, a smooth point pulled straight down, a corner, closed on the first */
function triangle(tool: PenHandler) {
  click(tool, 5, 5)
  drag(tool, [35, 15], [35, 25])
  click(tool, 5, 25)
  click(tool, 5, 5)
}

describe('pen', () => {
  it('a pen path with smooth points becomes a selection, a fill and a stroke', () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    const ctx = context(doc)
    const tool = pen(ctx) as PenHandler
    triangle(tool)
    const path = tool.state.path!
    expect(path.closed).toBe(true)
    expect(path.anchors).toHaveLength(3)
    // the dragged point is smooth: its handles mirror each other about it
    expect(path.anchors[1]!.out).toEqual([35, 25])
    expect(path.anchors[1]!.in).toEqual([35, 5])
    expect(path.anchors[0]!.out).toBeNull()

    // Make selection (Enter): the curve's inside, antialiased; nothing changes in the picture
    expect(tool.key!(key('Enter'))).toBe(true)
    const sel = doc.selection!
    expect(sel[15 * 40 + 20]).toBe(255)
    // (30, 11) is above the straight line from (5, 5) to (35, 15), but inside the curve
    expect(sel[11 * 40 + 30]).toBeGreaterThan(200)
    expect(sel[1 * 40 + 1]).toBe(0)
    expect(sel[15 * 40 + 38]).toBe(0)
    expect(sel.some((v) => v > 0 && v < 255)).toBe(true)
    expect(doc.history.steps).toHaveLength(0)
    // Shift at the button adds to the selection, Alt takes away
    tool.makeSelection('subtract')
    expect(doc.selection).toBeNull()
    tool.makeSelection('add')
    expect(doc.selection![15 * 40 + 20]).toBe(255)

    // Fill path: the foreground inside the path (and the selection), one undo step
    doc.selection = null
    tool.fill()
    expect(at(doc.layer.pixels, 30, 11)).toEqual([255, 0, 0, 255])
    expect(at(doc.layer.pixels, 20, 15)).toEqual([255, 0, 0, 255])
    expect(at(doc.layer.pixels, 1, 1)).toEqual([255, 255, 255, 255])
    expect(at(doc.layer.pixels, 3, 15)).toEqual([255, 255, 255, 255])

    // Stroke path: the brush's size along the path in the foreground, one undo step
    ctx.colors.foreground = '#0000ff'
    tool.stroke()
    expect(at(doc.layer.pixels, 3, 15)).toEqual([0, 0, 255, 255])
    expect(at(doc.layer.pixels, 35, 15)).toEqual([0, 0, 255, 255])
    expect(at(doc.layer.pixels, 20, 15)).toEqual([255, 0, 0, 255])
    expect(doc.history.steps.map((s) => s.label)).toEqual(['fillPath', 'strokePath'])
    doc.undo()
    expect(at(doc.layer.pixels, 3, 15)).toEqual([255, 255, 255, 255])
    doc.undo()
    expect(at(doc.layer.pixels, 20, 15)).toEqual([255, 255, 255, 255])

    // a fill inside a selection keeps to it
    doc.selection = new Uint8Array(40 * 30)
    doc.selection.fill(255, 0, 15 * 40)
    tool.fill()
    expect(at(doc.layer.pixels, 20, 10)).toEqual([0, 0, 255, 255])
    expect(at(doc.layer.pixels, 20, 18)).toEqual([255, 255, 255, 255])
  })

  it('pen points are removed, moved, broken and ended open by their keys and modifiers', () => {
    const doc = new PictureDoc(40, 30, blank(40, 30))
    const tool = pen(context(doc)) as PenHandler
    expect(tool.key!(key('Enter'))).toBe(false)
    click(tool, 5, 5)
    click(tool, 20, 5)
    click(tool, 30, 20)
    // Backspace removes the last point
    expect(tool.key!(key('Backspace'))).toBe(true)
    expect(tool.state.path!.anchors).toHaveLength(2)
    // Ctrl/⌘+Z too, while the path is drawn (the editor's undo steps back the pending path),
    // and Ctrl/⌘+Shift+Z puts the point back
    click(tool, 30, 20)
    expect(tool.key!(key('z', { ctrlKey: true }))).toBe(false)
    tool.pending!()!.undo()
    expect(tool.state.path!.anchors).toHaveLength(2)
    expect(tool.pending!()!.canRedo).toBe(true)
    tool.pending!()!.redo()
    expect(tool.state.path!.anchors).toHaveLength(3)
    tool.pending!()!.undo()
    expect(tool.state.path!.anchors).toHaveLength(2)
    // a smooth point, then Alt-drag on its out handle moves that handle alone
    drag(tool, [30, 25], [35, 25])
    const smooth = tool.state.path!.anchors[2]!
    expect(smooth.in).toEqual([25, 25])
    drag(tool, [35, 25], [35, 28], { alt: true })
    expect(smooth.out).toEqual([35, 28])
    expect(smooth.in).toEqual([25, 25])
    // Ctrl/⌘-drag moves a point with its handles
    drag(tool, [30, 25], [30, 20], { mod: true })
    expect(smooth.x).toBe(30)
    expect(smooth.y).toBe(20)
    expect(smooth.in).toEqual([25, 20])
    expect(smooth.out).toEqual([35, 23])
    expect(tool.state.path!.anchors).toHaveLength(3)
    // Escape ends the path open: it stays for the buttons, the next click starts a new one
    expect(tool.cancel!()).toBe(true)
    expect(tool.cancel!()).toBe(false)
    expect(tool.state.path!.closed).toBe(false)
    expect(tool.state.path!.anchors).toHaveLength(3)
    // an open path makes a selection closed by a straight line
    tool.makeSelection('replace')
    expect(doc.selection).not.toBeNull()
    click(tool, 10, 10)
    expect(tool.state.path!.anchors).toHaveLength(1)
    // Backspace on the last point drops the path
    expect(tool.key!(key('Backspace'))).toBe(true)
    expect(tool.state.path).toBeNull()
  })
})

describe('Make shape (Busy)', () => {
  it('Make shape creates its captured path before the following command reads the layer', async () => {
    const { render, fireEvent } = await import('@testing-library/svelte')
    const { default: PenOptions } = await import('../src/tools/pen/PenOptions.svelte')
    const { CommandQueue } = await import('../src/editor/command-queue.svelte')
    const queue = new CommandQueue()
    const doc = new PictureDoc(40, 30)
    const ctx = context(doc)
    ctx.enqueue = (command) => queue.run(command)
    const handler = pen(ctx) as PenHandler
    click(handler, 3, 3)
    click(handler, 23, 3)
    click(handler, 10, 23)
    click(handler, 3, 3)
    const view = render(PenOptions, { ctx, handler })
    let release!: () => void
    void queue.run(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    await fireEvent.click(view.container.querySelector('[data-pe-pen-shape]')!)
    const saved = queue.run(() => doc.flatten())
    expect(doc.layers).toHaveLength(1)
    release()
    expect(at(await saved, 10, 10)).toEqual([255, 0, 0, 255])
    expect(doc.history.top?.label).toBe('makeShape')
  })
})

it('Stroke Path rasterizes and paints an editable layer in one undo step', () => {
  const doc = new PictureDoc(40, 30)
  const shape = (doc.layer.shape = {
    geometry: { kind: 'path', paths: [] },
    fill: null,
    stroke: null,
  })
  const handler = pen(context(doc)) as PenHandler
  triangle(handler)
  handler.stroke()
  expect(at(doc.layer.pixels, 5, 5)).toEqual([255, 0, 0, 255])
  expect(doc.layer.shape).toBeUndefined()
  expect(doc.history.size).toBe(1)
  doc.undo()
  expect(doc.layer.shape).toBe(shape)
  expect(at(doc.layer.pixels, 5, 5)[3]).toBe(0)
})

it('Make Selection cancels if the canvas turns before its turn', async () => {
  const { CommandQueue } = await import('../src/editor/command-queue.svelte')
  const { turnImage } = await import('../src/size/turn')
  const doc = new PictureDoc(40, 30)
  const ctx = context(doc)
  const queue = new CommandQueue()
  ctx.enqueue = (command) => queue.run(command)
  const handler = pen(ctx) as PenHandler
  triangle(handler)
  void queue.run(async () => {
    await Promise.resolve()
    turnImage(doc, 'right')
  })
  handler.makeSelection('replace')
  await queue.run(() => {})
  expect([doc.width, doc.height]).toEqual([30, 40])
  expect(doc.selection).toBeNull()
})

it('Make Shape retains a failed path for retry', async () => {
  const doc = new PictureDoc(40, 30)
  const handler = pen(context(doc)) as PenHandler
  triangle(handler)
  vi.spyOn(doc, 'addLayer').mockImplementationOnce(() => {
    throw new Error('shape unavailable')
  })
  await handler.makeShape().catch(() => {})
  expect(handler.state.count).toBe(3)
  await handler.makeShape()
  expect(doc.history.top?.label).toBe('makeShape')
  expect(handler.state.path).toBeNull()
})
