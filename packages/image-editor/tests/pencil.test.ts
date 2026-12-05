// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Pencil (docs/spec/image-editor.md, Pixel art): a square tip of whole pixels, exact
// colours, no anti-aliasing; the right button erases exactly; one undo step a stroke.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { pencil, type PencilHandler } from '../src/pixel/pencil.svelte'
import type { ToolContext, ToolPointer } from '../src/tools/context'
import { at, boxMask, solid, stubBrowser } from './harness'

function context(doc: PictureDoc, foreground = '#ff8000'): ToolContext {
  const hex = (h: string) =>
    [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
  const colors = { foreground, background: '#ffffff' }
  return {
    doc,
    view: { zoom: 8, x: 0, y: 0 },
    colors,
    brush: { size: 10, opacity: 50, hardness: 0, smoothing: 50, strength: 50 },
    version: 0,
    busy: false,
    recomposite() {},
    draw() {},
    notice() {},
    t: (k: string) => k,
    snapshot: () => doc.flatten(),
    rgb: (which: 'foreground' | 'background') => hex(colors[which]),
  } as unknown as ToolContext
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

/** a stroke through the points, one move a point (no coalesced points between them) */
function stroke(tool: PencilHandler, points: [number, number][], extra: Partial<ToolPointer> = {}) {
  const [first, ...rest] = points
  tool.down(p(first![0], first![1], extra))
  for (const [x, y] of rest) tool.move(p(x, y, extra))
  const last = points.at(-1)!
  void tool.up(p(last[0], last[1], { ...extra, buttons: 0 }))
}

/** the colours present in the picture, as `r,g,b,a` strings */
const colours = (doc: PictureDoc) => {
  const seen = new Set<string>()
  const { data } = doc.layer.pixels
  for (let i = 0; i < data.length; i += 4) seen.add([...data.subarray(i, i + 4)].join(','))
  return seen
}

beforeEach(stubBrowser)
afterEach(() => vi.restoreAllMocks())

describe('pencil', () => {
  it('the pencil paints the exact foreground colour without anti-aliasing', () => {
    const doc = new PictureDoc(16, 16, solid(16, 16, [255, 255, 255, 255]))
    const tool = pencil(context(doc)) as PencilHandler
    expect(tool.state.size).toBe(1)
    // a fractional point paints the pixel it falls in, opaque, whatever the brush's opacity
    stroke(tool, [[3.7, 4.2]])
    expect(at(doc.layer.pixels, 3, 4)).toEqual([255, 128, 0, 255])
    expect(at(doc.layer.pixels, 4, 4)).toEqual([255, 255, 255, 255])
    expect(colours(doc)).toEqual(new Set(['255,255,255,255', '255,128,0,255']))
    // over a half-transparent pixel the colour replaces it, opaque
    doc.layer.pixels.data.set([0, 0, 255, 100], (8 * 16 + 8) * 4)
    stroke(tool, [[8.5, 8.5]])
    expect(at(doc.layer.pixels, 8, 8)).toEqual([255, 128, 0, 255])
  })

  it('a fast drag leaves no gap', () => {
    const doc = new PictureDoc(32, 16)
    const tool = pencil(context(doc)) as PencilHandler
    stroke(tool, [
      [1, 1],
      [30, 12],
    ])
    // every column between the ends has exactly one painted pixel: a Bresenham line
    for (let x = 1; x <= 30; x++) {
      let painted = 0
      for (let y = 0; y < 16; y++) if (at(doc.layer.pixels, x, y)[3]) painted++
      expect(painted, `column ${x}`).toBe(1)
    }
    expect(at(doc.layer.pixels, 1, 1)[3]).toBe(255)
    expect(at(doc.layer.pixels, 30, 12)[3]).toBe(255)
  })

  it('the right button erases exactly', () => {
    const doc = new PictureDoc(8, 8, solid(8, 8, [10, 20, 30, 255]))
    const tool = pencil(context(doc)) as PencilHandler
    expect(tool.rightButton).toBe(true)
    stroke(
      tool,
      [
        [2, 2],
        [5, 2],
      ],
      { button: 2, buttons: 2 },
    )
    for (let x = 2; x <= 5; x++) expect(at(doc.layer.pixels, x, 2)).toEqual([0, 0, 0, 0])
    expect(at(doc.layer.pixels, 1, 2)).toEqual([10, 20, 30, 255])
    expect(at(doc.layer.pixels, 2, 3)).toEqual([10, 20, 30, 255])
  })

  it('the size is a square of whole pixels', () => {
    const doc = new PictureDoc(10, 10)
    const tool = pencil(context(doc)) as PencilHandler
    tool.state.size = 3
    stroke(tool, [[5.2, 5.9]])
    const painted: string[] = []
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 10; x++) if (at(doc.layer.pixels, x, y)[3]) painted.push(`${x},${y}`)
    expect(painted).toEqual(['4,4', '5,4', '6,4', '4,5', '5,5', '6,5', '4,6', '5,6', '6,6'])
    // an even size reaches one pixel further right and down than left and up
    doc.undo()
    tool.state.size = 2
    stroke(tool, [[5, 5]])
    const two: string[] = []
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 10; x++) if (at(doc.layer.pixels, x, y)[3]) two.push(`${x},${y}`)
    expect(two).toEqual(['5,5', '6,5', '5,6', '6,6'])
  })

  it('the pencil keeps to a hard selection', () => {
    const doc = new PictureDoc(10, 4)
    const mask = boxMask(10, 4, [0, 0, 5, 4])
    // a soft edge: 50 % is in, less is out
    for (let y = 0; y < 4; y++) {
      mask[y * 10 + 5] = 128
      mask[y * 10 + 6] = 127
    }
    doc.selection = mask
    const tool = pencil(context(doc)) as PencilHandler
    stroke(tool, [
      [0, 1],
      [9, 1],
    ])
    for (let x = 0; x <= 5; x++)
      expect(at(doc.layer.pixels, x, 1), `x ${x}`).toEqual([255, 128, 0, 255])
    for (let x = 6; x < 10; x++) expect(at(doc.layer.pixels, x, 1), `x ${x}`).toEqual([0, 0, 0, 0])
  })

  it('Shift-click draws a line from the last point', () => {
    const doc = new PictureDoc(12, 12)
    const tool = pencil(context(doc)) as PencilHandler
    stroke(tool, [[1, 1]])
    stroke(tool, [[10, 1]], { shift: true })
    for (let x = 1; x <= 10; x++) expect(at(doc.layer.pixels, x, 1)[3], `x ${x}`).toBe(255)
    // two strokes, two steps
    expect(doc.history.steps.map((s) => s.label)).toEqual(['pencil', 'pencil'])
  })

  it('a pencil stroke is one undo step', () => {
    const doc = new PictureDoc(12, 12)
    const tool = pencil(context(doc)) as PencilHandler
    stroke(tool, [
      [1, 1],
      [5, 5],
      [9, 2],
    ])
    expect(doc.history.steps.map((s) => s.label)).toEqual(['pencil'])
    doc.undo()
    expect(colours(doc)).toEqual(new Set(['0,0,0,0']))
  })
})
