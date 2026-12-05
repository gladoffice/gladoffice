// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The tools' pixel options (docs/spec/image-editor.md, Pixel art): Eraser › Pixel, the
// bucket's Anti-alias, Image size's Nearest neighbor, Move's Snap to pixels and the
// selections' Anti-alias. Each one is a tool option of its own; the mode only sets them.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { paint } from '../src/packs/paint'
import { pixel } from '../src/packs/pixel'
import { blank, type Pixels } from '../src/pixels'
import { imageSize, resizePixels } from '../src/size/resize'
import { bucket, type BucketHandler } from '../src/tools/bucket.svelte'
import type { ToolContext, ToolPointer } from '../src/tools/context'
import { boxQuad, rotate, snapQuad, transformPixels } from '../src/transform'
import { at, boxMask, clickMenu, found, mountEditor, solid, stubBrowser } from './harness'

/** a checkerboard of two colours, one pixel a square */
function checker(w: number, h: number): Pixels {
  const px = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      px.data.set((x + y) % 2 ? [200, 30, 40, 255] : [20, 90, 220, 255], (y * w + x) * 4)
  return px
}

/** the colours a picture has, as `r,g,b,a` strings */
function colours(p: Pixels): Set<string> {
  const seen = new Set<string>()
  for (let i = 0; i < p.data.length; i += 4) seen.add([...p.data.subarray(i, i + 4)].join(','))
  return seen
}

function context(doc: PictureDoc): ToolContext {
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#ff0000', background: '#ffffff' },
    brush: { size: 10, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
    version: 0,
    busy: false,
    recomposite() {},
    draw() {},
    notice() {},
    t: (k: string) => k,
    snapshot: () => doc.flatten(),
    rgb: () => [255, 0, 0],
    // a document command runs at once here (no editor queue)
    enqueue: <T>(command: () => T | Promise<T>) => Promise.resolve(command()),
  } as unknown as ToolContext
}

const p = (x: number, y: number): ToolPointer => ({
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

/** a pointer event on the editor's canvas at picture point (x, y) of a picture fitted at `zoom` with its corner at (ox, oy) */
const on =
  (ox: number, oy: number, zoom: number) =>
  ([x, y]: [number, number], buttons = 1) => ({
    clientX: ox + x * zoom,
    clientY: oy + y * zoom,
    button: 0,
    buttons,
    pointerId: 1,
  })

const key = async ($: (s: string) => HTMLElement | null, k: string, group: string) => {
  await fireEvent.keyDown(document.body, { key: k, bubbles: true })
  await waitFor(
    () => expect($(`[data-pe-group="${group}"]`)!.getAttribute('aria-pressed')).toBe('true'),
    {
      timeout: 10_000,
    },
  )
}

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('pixel options', () => {
  it("the eraser's pixel mode clears whole pixels", async () => {
    const { doc, $ } = mountEditor({
      doc: new PictureDoc(40, 30, solid(40, 30, [90, 90, 90, 255])),
      packs: [pixel],
    })
    await key($, 'e', 'eraser')
    const box = await found<HTMLInputElement>($, '[data-pe-eraser-pixel]', 10_000)
    expect(box.checked).toBe(false)
    await fireEvent.click(box)
    expect(box.checked).toBe(true)
    const canvas = $('[data-pe-canvas]')!
    const event = on(180, 135, 1)
    await fireEvent.pointerDown(canvas, event([10, 10]))
    await fireEvent.pointerMove(canvas, event([30, 18]))
    await fireEvent.pointerUp(canvas, event([30, 18], 0))
    const alphas = new Set<number>()
    for (let i = 3; i < doc.layer.pixels.data.length; i += 4) alphas.add(doc.layer.pixels.data[i]!)
    // whole pixels only: either untouched or wholly cleared, nothing in between
    expect(alphas).toEqual(new Set([0, 255]))
    expect(at(doc.layer.pixels, 10, 10)[3]).toBe(0)
    expect(at(doc.layer.pixels, 30, 18)[3]).toBe(0)
    expect(at(doc.layer.pixels, 0, 0)[3]).toBe(255)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['eraser'])
  }, 30_000)

  it('the bucket without anti-aliasing fills a soft selection hard', () => {
    const doc = new PictureDoc(10, 4, solid(10, 4, [255, 255, 255, 255]))
    const soft = boxMask(10, 4, [0, 0, 4, 4])
    for (let y = 0; y < 4; y++) {
      soft[y * 10 + 4] = 200
      soft[y * 10 + 5] = 60
    }
    doc.selection = soft
    const tool = bucket(context(doc)) as BucketHandler
    // as before by default: anti-aliased, tolerance 15
    expect(tool.state).toMatchObject({ tolerance: 15, antiAlias: true })
    tool.down(p(1, 1))
    expect(at(doc.layer.pixels, 4, 1)[1]).toBeGreaterThan(0)
    expect(at(doc.layer.pixels, 4, 1)[1]).toBeLessThan(255)
    doc.undo()
    // the undo brings back the selection the history knew (none): select again
    doc.selection = soft
    tool.state.antiAlias = false
    tool.down(p(1, 1))
    expect(at(doc.layer.pixels, 0, 1)).toEqual([255, 0, 0, 255])
    expect(at(doc.layer.pixels, 4, 1)).toEqual([255, 0, 0, 255]) // 200: in, fully
    expect(at(doc.layer.pixels, 5, 1)).toEqual([255, 255, 255, 255]) // 60: out
    // in pixel art mode a new bucket starts exact and hard
    const pixelDoc = new PictureDoc(4, 4)
    pixelDoc.pixelArt = true
    expect((bucket(context(pixelDoc)) as BucketHandler).state).toMatchObject({
      tolerance: 0,
      antiAlias: false,
    })
  })

  it('nearest neighbor resizing makes no new colours', () => {
    const src = checker(4, 4)
    const up = resizePixels(src, 12, 12, 'nearest')
    expect(colours(up)).toEqual(colours(src))
    // every 3 × 3 block is its source pixel
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 12; x++)
        expect(at(up, x, y)).toEqual(at(src, Math.floor(x / 3), Math.floor(y / 3)))
    const down = resizePixels(checker(12, 12), 5, 5, 'nearest')
    expect([...colours(down)].every((c) => colours(src).has(c))).toBe(true)
    // the Image size step takes it too
    const doc = new PictureDoc(4, 4, checker(4, 4))
    imageSize(doc, 8, 8, undefined, 'nearest')
    expect(colours(doc.layer.pixels)).toEqual(colours(src))
    expect(doc.history.steps.map((s) => s.label)).toEqual(['imageSize'])
  })

  it('with Snap to pixels a move and a 2× scale keep every pixel', async () => {
    // a 2× scale through the transform's own code, nearest: every 2 × 2 block one source pixel
    const src = checker(4, 4)
    const into: Pixels = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) }
    for (let y = 0; y < 4; y++) into.data.set(src.data.subarray(y * 16, y * 16 + 16), y * 32)
    transformPixels(
      into,
      null,
      [0, 0, 4, 4],
      [
        [0, 0],
        [8, 0],
        [8, 8],
        [0, 8],
      ],
      false,
      true,
    )
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) expect(at(into, x, y)).toEqual(at(src, x >> 1, y >> 1))
    // a Move drag of a picture shown at 44 %: whole pixels with the option, so no new colours
    const { doc, $ } = mountEditor({
      doc: new PictureDoc(800, 600, checker(800, 600)),
      packs: [pixel],
    })
    await key($, 'v', 'move')
    const snap = await found<HTMLInputElement>($, '[data-pe-snap-pixels]', 10_000)
    expect(snap.checked).toBe(false)
    await fireEvent.click(snap)
    const zoom = (400 - 48) / 800
    const event = on(200 - 400 * zoom, 150 - 300 * zoom, zoom)
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, event([100, 100]))
    await fireEvent.pointerMove(canvas, event([107.3, 104.6]))
    await fireEvent.pointerUp(canvas, event([107.3, 104.6], 0))
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['move']))
    // the pixels left behind are wholly transparent; the others are the two colours only
    const after = [...colours(doc.layer.pixels)].filter((c) => !c.endsWith(',0'))
    expect(new Set(after)).toEqual(colours(checker(2, 2)))
  }, 30_000)

  it('with Snap to pixels a quarter turn keeps every pixel', () => {
    // a 3 × 4 block at (1, 1) turned by 90° about its centre: its corners land on half pixels
    // with floating-point error, and all of them must snap the same way
    const quad = snapQuad(rotate(boxQuad([1, 1, 4, 5]), 90))
    const xs = quad.map((c) => c[0])
    const ys = quad.map((c) => c[1])
    expect(Math.max(...xs) - Math.min(...xs)).toBe(4)
    expect(Math.max(...ys) - Math.min(...ys)).toBe(3)
    for (const [x, y] of quad) {
      expect(Number.isInteger(x)).toBe(true)
      expect(Number.isInteger(y)).toBe(true)
    }
    const p = blank(8, 8)
    for (let y = 1; y < 5; y++)
      for (let x = 1; x < 4; x++) p.data.set([10 * x, 20 * y, 90, 255], (y * 8 + x) * 4)
    const before = colours(p)
    transformPixels(p, null, [1, 1, 4, 5], quad, false, true)
    let opaque = 0
    for (let i = 3; i < p.data.length; i += 4) if (p.data[i] === 255) opaque++
    expect(opaque).toBe(12)
    expect([...colours(p)].filter((c) => c.endsWith(',255')).every((c) => before.has(c))).toBe(true)
  })

  it("the selections' Anti-alias leaves a command's soft selection alone", async () => {
    const soft = new Uint8Array(40 * 30).fill(100)
    const command = {
      tools: [],
      panels: [],
      commands: [
        {
          id: 'softSelect',
          name: 'selectSubject' as const,
          menu: 'select' as const,
          run: (ctx: ToolContext) => ctx.select(soft, 'replace', 'selectSubject'),
        },
      ],
    }
    const { doc, $ } = mountEditor({ packs: [pixel, command] })
    await key($, 'l', 'lasso')
    await fireEvent.click(await found<HTMLInputElement>($, '[data-pe-select-antialias]', 10_000))
    await clickMenu($, 'select')
    await fireEvent.click(await found($, '[data-pe-command-softSelect]'))
    await waitFor(() => expect(doc.selection?.[0]).toBe(100))
  }, 30_000)

  it('a selection without anti-aliasing is hard on whole pixels', async () => {
    const { doc, $ } = mountEditor({ packs: [pixel, paint] })
    await key($, 'l', 'lasso')
    const box = await found<HTMLInputElement>($, '[data-pe-select-antialias]', 10_000)
    expect(box.checked).toBe(true)
    const canvas = $('[data-pe-canvas]')!
    const event = on(180, 135, 1)
    const triangle = async () => {
      await fireEvent.pointerDown(canvas, event([2, 2]))
      await fireEvent.pointerMove(canvas, event([35, 6]))
      await fireEvent.pointerMove(canvas, event([12, 27]))
      await fireEvent.pointerUp(canvas, event([12, 27], 0))
    }
    await triangle()
    const soft = new Set(doc.selection)
    expect([...soft].some((v) => v > 0 && v < 255)).toBe(true)
    await fireEvent.click(box)
    expect(box.checked).toBe(false)
    await triangle()
    expect(new Set(doc.selection)).toEqual(new Set([0, 255]))
  }, 30_000)
})
