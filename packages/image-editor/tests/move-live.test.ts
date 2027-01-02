// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Move tool's live pixels (docs/spec/image-editor.md, Tools › Move › Live pixels): during
// a drag the moved pixels show at the pointer every frame, not only the frame's outline.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeLayer, PictureDoc } from '../src/doc'
import { canvasLimit, mover } from '../src/editor/canvas'
import { liveLimits } from '../src/editor/move-live'
import type { Pixels } from '../src/pixels'
import { addShapeLayer } from '../src/shape/layer'
import { pixel } from '../src/packs/pixel'
import { at, boxMask, found, mountEditor, press, solid, stubBrowser } from './harness'

// the pictures Cut and Copy put on the clipboard
const copied = vi.hoisted(() => [] as { width: number; data: Uint8ClampedArray }[])
vi.mock('../src/clipboard', async (original) => ({
  ...(await original<typeof import('../src/clipboard')>()),
  writePicture: async (p: Pixels) => {
    copied.push({ width: p.width, data: new Uint8ClampedArray(p.data) })
    return true
  },
}))

// ---- a 2D context that keeps the pixels put into a canvas and the images drawn on it ----
type Matrix = [number, number, number, number, number, number]
type Drawn = { src: HTMLCanvasElement; m: Matrix; alpha: number; smooth: unknown }
const buffers = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>()
const drawn = new WeakMap<HTMLCanvasElement, Drawn[]>()
const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
function buffer(c: HTMLCanvasElement) {
  let b = buffers.get(c)
  if (!b || b.length !== c.width * c.height * 4)
    buffers.set(c, (b = new Uint8ClampedArray(c.width * c.height * 4)))
  return b
}
function recorder(canvas: HTMLCanvasElement) {
  let m: Matrix = [1, 0, 0, 1, 0, 0]
  const stack: { m: Matrix; alpha: number; smooth: unknown }[] = []
  const state: Record<string, unknown> = { globalAlpha: 1 }
  const api: Record<string, unknown> = {
    canvas,
    setTransform: (...t: number[]) => void (m = t as Matrix),
    translate: (x: number, y: number) => void (m = mul(m, [1, 0, 0, 1, x, y])),
    scale: (x: number, y: number) => void (m = mul(m, [x, 0, 0, y, 0, 0])),
    transform: (...t: number[]) => void (m = mul(m, t as Matrix)),
    save: () =>
      void stack.push({
        m,
        alpha: state.globalAlpha as number,
        smooth: state.imageSmoothingEnabled,
      }),
    restore: () => {
      const s = stack.pop()
      if (s) [m, state.globalAlpha, state.imageSmoothingEnabled] = [s.m, s.alpha, s.smooth]
    },
    // a new frame of the display canvas starts with clearRect
    clearRect: () => void drawn.set(canvas, []),
    putImageData(img: ImageData, x: number, y: number) {
      const b = buffer(canvas)
      for (let row = 0; row < img.height; row++)
        b.set(
          img.data.subarray(row * img.width * 4, (row + 1) * img.width * 4),
          ((y + row) * canvas.width + x) * 4,
        )
    },
    getImageData: (x: number, y: number, w: number, h: number) => {
      const b = buffer(canvas)
      const data = new Uint8ClampedArray(w * h * 4)
      for (let row = 0; row < h; row++)
        data.set(
          b.subarray(((y + row) * canvas.width + x) * 4, ((y + row) * canvas.width + x + w) * 4),
          row * w * 4,
        )
      return { width: w, height: h, data }
    },
    drawImage(src: HTMLCanvasElement, ...a: number[]) {
      let at = mul(m, [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0])
      if (a.length >= 4) at = mul(at, [a[2]! / src.width, 0, 0, a[3]! / src.height, 0, 0])
      if (!drawn.has(canvas)) drawn.set(canvas, [])
      drawn.get(canvas)!.push({
        src,
        m: at,
        alpha: state.globalAlpha as number,
        smooth: state.imageSmoothingEnabled,
      })
    },
  }
  return new Proxy(api, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : key in state
          ? state[key]
          : () => ({ data: new Uint8ClampedArray(4) }),
    set: (_, key: string, value) => ((state[key] = value), true),
  })
}
/** the colour the display canvas shows at (x, y): its drawn images, nearest pixel, over nothing */
function shown(display: HTMLCanvasElement, x: number, y: number): number[] {
  let out = [0, 0, 0, 0]
  for (const { src, m, alpha } of drawn.get(display) ?? []) {
    const det = m[0] * m[3] - m[1] * m[2]
    const dx = x + 0.5 - m[4]
    const dy = y + 0.5 - m[5]
    const u = Math.floor((m[3] * dx - m[2] * dy) / det)
    const v = Math.floor((-m[1] * dx + m[0] * dy) / det)
    if (u < 0 || v < 0 || u >= src.width || v >= src.height) continue
    const b = buffer(src)
    const i = (v * src.width + u) * 4
    const sa = (b[i + 3]! / 255) * alpha
    if (sa <= 0) continue
    const da = out[3]! / 255
    const oa = sa + da * (1 - sa)
    out = [0, 1, 2]
      .map((c) => Math.round((b[i + c]! * sa + out[c]! * da * (1 - sa)) / oa))
      .concat(Math.round(oa * 255))
  }
  return out
}

let frames: FrameRequestCallback[] = []
function flush() {
  for (let n = 0; frames.length && n < 20; n++) {
    const run = frames
    frames = []
    for (const f of run) f(0)
  }
}
beforeEach(() => {
  stubBrowser()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return recorder(this) as unknown as CanvasRenderingContext2D
  } as never)
  frames = []
  copied.length = 0
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(async () => {
  // what the frames started loading (the Move tool's handles, late strings) lands before the teardown
  flush()
  await vi.dynamicImportSettled()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const RED = [255, 0, 0, 255]
const WHITE = [255, 255, 255, 255]
const BLUE = [0, 0, 255, 255]
/** a 40 × 30 picture: white, a red square at 20–30 × 10–20 on the layer above, then a top layer (blue at 30–38 × 10–20 if asked) */
function picture(blueOnTop = false) {
  const doc = new PictureDoc(40, 30, solid(40, 30, WHITE))
  const red = solid(40, 30, [0, 0, 0, 0])
  for (let y = 10; y < 20; y++) for (let x = 20; x < 30; x++) red.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  const top = solid(40, 30, [0, 0, 0, 0])
  if (blueOnTop)
    for (let y = 10; y < 20; y++) for (let x = 30; x < 38; x++) top.data.set(BLUE, (y * 40 + x) * 4)
  doc.addLayer(top, 'top')
  return doc
}
/** white, and a red block at 4–34 × 2–28 above it: large enough for the handles */
function block() {
  const doc = new PictureDoc(40, 30, solid(40, 30, WHITE))
  const red = solid(40, 30, [0, 0, 0, 0])
  for (let y = 2; y < 28; y++) for (let x = 4; x < 34; x++) red.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  return doc
}
/** the 40 × 30 picture sits at (180, 135) at 100 %; a press and moves, without the release */
async function pressAndMove(
  canvas: HTMLElement,
  from: [number, number],
  ...to: [number, number][]
) {
  await fireEvent.pointerDown(canvas, {
    clientX: 180 + from[0],
    clientY: 135 + from[1],
    button: 0,
    buttons: 1,
    pointerId: 1,
  })
  for (const [x, y] of to) {
    await fireEvent.pointerMove(canvas, {
      clientX: 180 + x,
      clientY: 135 + y,
      buttons: 1,
      pointerId: 1,
    })
    flush()
  }
}
/** the Move tool, its code (handles, live pixels) loaded as when it is chosen */
async function moveTool() {
  await press('v')
  await waitFor(
    () => {
      flush()
      expect(mover.code).toBeDefined()
    },
    { timeout: 10_000 },
  )
  flush()
}
const showing = (canvas: HTMLCanvasElement, x: number, y: number) => shown(canvas, 180 + x, 135 + y)

describe('Move live pixels', () => {
  it("a Move drag shows the layer's pixels at the pointer before the release", async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    expect(showing(canvas, 25, 15)).toEqual(RED)
    await pressAndMove(canvas, [25, 15], [29, 15], [33, 15])
    expect(showing(canvas, 34, 15)).toEqual(RED)
    expect(showing(canvas, 22, 15)).toEqual(WHITE)
    // the release applies the same result
    await fireEvent.pointerUp(canvas, { clientX: 213, clientY: 150, button: 0, pointerId: 1 })
    flush()
    expect(showing(canvas, 34, 15)).toEqual(RED)
    expect(showing(canvas, 22, 15)).toEqual(WHITE)
  })

  it('in a large picture the release shows the moved pixels in its first frame, not in slices', async () => {
    const limits = { ...canvasLimit }
    Object.assign(canvasLimit, { whole: 1000, sliced: 1000 })
    try {
      // four slices or more, a frame for each: the squares at 500–800 × 300–600 are not in the first
      const [W, H] = [1100, 700]
      const doc = new PictureDoc(W, H, solid(W, H, WHITE))
      const red = solid(W, H, [0, 0, 0, 0])
      for (let y = 300; y < 600; y++)
        for (let x = 700; x < 1000; x++) red.data.set(RED, (y * W + x) * 4)
      doc.addLayer(red, 'red')
      const { $ } = mountEditor({ doc })
      await moveTool()
      const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
      // fitted at 32 %: 352 × 224 in 400 × 300
      const on = (x: number, y: number) => [24 + x * 0.32, 38 + y * 0.32] as const
      const seen = (x: number, y: number) => {
        const [px, py] = on(x, y)
        return shown(canvas, Math.floor(px), Math.floor(py))
      }
      await waitFor(() => {
        flush()
        expect(seen(850, 450)).toEqual(RED)
      })
      let now = 0
      vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
      const at = ([clientX, clientY]: readonly [number, number]) => ({ clientX, clientY })
      const held = { button: 0, buttons: 1, pointerId: 1 }
      await fireEvent.pointerDown(canvas, { ...at(on(850, 450)), ...held })
      await fireEvent.pointerMove(canvas, { ...at(on(650, 450)), ...held })
      flush()
      expect(seen(650, 450)).toEqual(RED)
      await fireEvent.pointerUp(canvas, { ...at(on(650, 450)), button: 0, pointerId: 1 })
      for (const f of frames.splice(0)) f(0)
      expect(seen(650, 450)).toEqual(RED)
      expect(seen(950, 450)).toEqual(WHITE)
    } finally {
      Object.assign(canvasLimit, limits)
    }
  })

  it('a Move drag moves by whole pixels, live and at the release', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [25, 15], [29.4, 15.6])
    // live: every image lands on whole screen pixels at 100 % (the sampler above can't see half a pixel)
    const offsets = drawn.get(canvas)!.flatMap(({ m }) => [m[4], m[5]])
    expect(offsets.length).toBeGreaterThan(0)
    expect(offsets.filter((o) => !Number.isInteger(o))).toEqual([])
    await fireEvent.pointerUp(canvas, { clientX: 209.4, clientY: 150.6, button: 0, pointerId: 1 })
    flush()
    // the red square, 20–30 × 10–20, now at 24–34 × 11–21 with crisp edges
    const red = doc.layers[1]!.pixels
    const at = (x: number, y: number) => [
      ...red.data.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4),
    ]
    expect(at(24, 11)).toEqual(RED)
    expect(at(33, 20)).toEqual(RED)
    expect(at(23, 15)[3]).toBe(0)
    expect(at(34, 15)[3]).toBe(0)
    expect(at(28, 10)[3]).toBe(0)
    expect(at(28, 21)[3]).toBe(0)
  })

  it("a Move drag shows a selection's pixels at the pointer and what is beneath at their place", async () => {
    const doc = picture()
    doc.active = 1
    doc.selection = boxMask(40, 30, [20, 10, 25, 20])
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [22, 15], [22, 20], [22, 24])
    // the selected half moved down 9 px, the other half stayed
    expect(showing(canvas, 22, 25)).toEqual(RED)
    expect(showing(canvas, 22, 12)).toEqual(WHITE)
    expect(showing(canvas, 27, 12)).toEqual(RED)
  })

  it('a drag of several shows them at the pointer, the layer between in its place', async () => {
    // from below: white, red, a blue band over its right half, then a green block at 2–8 × 10–20
    const doc = new PictureDoc(40, 30, solid(40, 30, WHITE))
    const box = (x0: number, x1: number, color: number[]) => {
      const p = solid(40, 30, [0, 0, 0, 0])
      for (let y = 10; y < 20; y++)
        for (let x = x0; x < x1; x++) p.data.set(color, (y * 40 + x) * 4)
      return p
    }
    const GREEN = [0, 255, 0, 255]
    const red = doc.addLayer(box(20, 30, RED), 'red')
    doc.addLayer(box(25, 38, BLUE), 'blue')
    const green = doc.addLayer(box(2, 8, GREEN), 'green')
    const { $, component } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    const seen = () => {
      expect(showing(canvas, 25, 14)).toEqual(BLUE)
      expect(showing(canvas, 24, 14)).toEqual(RED)
      expect(showing(canvas, 21, 14)).toEqual(WHITE)
      expect(showing(canvas, 11, 14)).toEqual(GREEN)
      expect(showing(canvas, 3, 14)).toEqual(WHITE)
    }
    for (const grouped of [false, true]) {
      if (grouped) {
        // in a group that passes everything through, the same
        const { groupLayers } = await import('../src/layers/several')
        await component.enqueue(() => {
          doc.undo()
          groupLayers(doc, doc.layers.slice(1), 'Group')
        })
      }
      await component.enqueue(() => {
        doc.active = doc.layers.indexOf(green)
        doc.chosen = { active: green.id, ids: new Set([red.id, green.id]) }
      })
      flush()
      await pressAndMove(canvas, [5, 15], [7, 15], [9, 15])
      seen()
      await fireEvent.pointerUp(canvas, { clientX: 189, clientY: 150, button: 0, pointerId: 1 })
      flush()
      seen()
      expect(doc.history.steps[doc.history.position - 1]!.label).toBe('move')
    }
  })

  it('a drag of a layer under another keeps the upper layer on top', async () => {
    const doc = picture(true)
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [25, 15], [25, 22])
    expect(doc.active).toBe(1)
    // the red square at 20–30 × 17–27: under the blue at 30–38 it never shows; the blue stays
    expect(showing(canvas, 25, 24)).toEqual(RED)
    expect(showing(canvas, 32, 18)).toEqual(BLUE)
    expect(showing(canvas, 25, 12)).toEqual(WHITE)
  })

  it('a drag on a picture with the layer model shows the pixels at the pointer', async () => {
    const doc = picture()
    doc.layers[1]!.blend = 'multiply'
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await vi.waitFor(() => expect(showing(canvas, 25, 15)).toEqual(RED))
    await pressAndMove(canvas, [25, 15], [29, 15], [33, 15])
    await vi.waitFor(() => {
      flush()
      expect(showing(canvas, 34, 15)).toEqual(RED)
    })
    expect(showing(canvas, 22, 15)).toEqual(WHITE)
  })

  it('a Move drag of a layer with pixels outside the canvas shows them coming in', async () => {
    const doc = picture()
    // red kept outside the right edge at 40–45 × 10–20 (Pixels outside the canvas)
    doc.layers[1]!.outside = { x: 40, y: 10, pixels: solid(5, 10, RED) }
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    expect(showing(canvas, 36, 15)).toEqual(WHITE)
    await pressAndMove(canvas, [25, 15], [21, 15], [17, 15])
    // moved 8 px left: the square at 12–22, the outside part at 32–37, live
    expect(showing(canvas, 35, 15)).toEqual(RED)
    expect(showing(canvas, 14, 15)).toEqual(RED)
    expect(showing(canvas, 26, 15)).toEqual(WHITE)
    await fireEvent.pointerUp(canvas, { clientX: 197, clientY: 150, button: 0, pointerId: 1 })
    flush()
    const red = doc.layers[1]!
    expect([...red.pixels.data.subarray((15 * 40 + 35) * 4, (15 * 40 + 35) * 4 + 4)]).toEqual(RED)
    expect(red.outside).toBeUndefined()
  })

  it('with no canvas memory left, a drag of a layer with pixels outside the canvas moves the frame alone', async () => {
    const doc = picture()
    doc.layers[1]!.outside = { x: 40, y: 10, pixels: solid(5, 10, RED) }
    // the lifted 25 × 10 sprite gets no canvas (a browser's canvas memory used up)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      if (this.width === 25 && this.height === 10) return null
      return recorder(this) as unknown as CanvasRenderingContext2D
    } as never)
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [25, 15], [21, 15], [17, 15])
    // the layer as it was, no whole-layer buffer taken per drag
    const red = doc.layers[1]!
    expect(at(red.pixels, 25, 15)).toEqual(RED)
    await fireEvent.pointerUp(canvas, { clientX: 197, clientY: 150, button: 0, pointerId: 1 })
    flush()
    expect(at(red.pixels, 14, 15)).toEqual(RED)
    expect(at(red.pixels, 35, 15)).toEqual(RED)
  })

  it('a Move drag composites the picture once, not every frame', async () => {
    const doc = picture(true)
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    const flattens = vi.spyOn(doc, 'flattenBox')
    await pressAndMove(canvas, [25, 15], [25, 16])
    const first = flattens.mock.calls.length
    for (const y of [18, 20, 22, 24]) {
      await fireEvent.pointerMove(canvas, {
        clientX: 205,
        clientY: 135 + y,
        buttons: 1,
        pointerId: 1,
      })
      flush()
    }
    expect(flattens.mock.calls.length).toBe(first)
    expect(showing(canvas, 25, 26)).toEqual(RED)
    expect(showing(canvas, 25, 12)).toEqual(WHITE)
  })

  it('a Move drag of a shape layer shows its drawing at the pointer', async () => {
    const doc = picture()
    addShapeLayer(
      doc,
      { geometry: { kind: 'rect', box: [2, 2, 10, 10] }, fill: '#0000ff', stroke: null } as never,
      'Rectangle 1',
      'shapeRect',
    )
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [5, 5], [10, 15], [15, 22])
    expect(doc.layer.shape).toBeDefined()
    expect(showing(canvas, 15, 22)).toEqual(BLUE)
    expect(showing(canvas, 5, 5)).toEqual(WHITE)
  })

  it('a Move drag of a text layer shows its lettering at the pointer', async () => {
    const doc = picture()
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
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [5, 24], [10, 24], [15, 24])
    expect(showing(canvas, 15, 24)).toEqual([0, 0, 0, 255])
    expect(showing(canvas, 5, 24)).toEqual(WHITE)
  })

  it('an Alt-drag shows the duplicate at the pointer and the original in place', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 205,
      clientY: 150,
      button: 0,
      buttons: 1,
      pointerId: 1,
      altKey: true,
    })
    for (const x of [29, 33]) {
      await fireEvent.pointerMove(canvas, {
        clientX: 180 + x,
        clientY: 150,
        buttons: 1,
        pointerId: 1,
        altKey: true,
      })
      flush()
    }
    expect(doc.layers).toHaveLength(4)
    expect(showing(canvas, 34, 15)).toEqual(RED)
    expect(showing(canvas, 22, 15)).toEqual(RED)
  })

  it('a drag of a corner handle shows the scaled pixels', async () => {
    const doc = block()
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    // the bottom-right corner to (19, 15): half the size
    await pressAndMove(canvas, [34, 28], [25, 20], [19, 15])
    expect(showing(canvas, 10, 10)).toEqual(RED)
    expect(showing(canvas, 25, 20)).toEqual(WHITE)
  })

  it('with Snap to pixels the scaled pixels show sampled nearest, as the release samples them', async () => {
    const { $ } = mountEditor({ doc: block(), packs: [pixel] })
    await moveTool()
    await fireEvent.click(await found<HTMLInputElement>($, '[data-pe-snap-pixels]', 10_000))
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [34, 28], [25, 20], [19, 15])
    // the moved block's sprite, 30 × 26
    const sprite = drawn.get(canvas)!.filter(({ src }) => src.width === 30 && src.height === 26)
    expect(sprite.length).toBeGreaterThan(0)
    expect(sprite.map((d) => d.smooth)).not.toContain(true)
  })

  it('a drag just outside a corner shows the turned pixels', async () => {
    const doc = block()
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    // a quarter turn about the block's centre (19, 15), from just outside its top-right corner
    await pressAndMove(canvas, [44, -8], [46, 10], [42, 40])
    expect(showing(canvas, 19, 1)).toEqual(RED)
    expect(showing(canvas, 5, 15)).toEqual(WHITE)
  })

  // ---- review of 2026-12-04: the layer model's way, limits, commits ----

  /** the whole picture as the canvas shows it, row by row */
  const screen = (canvas: HTMLCanvasElement) =>
    Array.from({ length: 30 }, (_, y) =>
      Array.from({ length: 40 }, (_, x) => showing(canvas, x, y).join()).join(' '),
    )
  /** mid-drag, then the release at the same place: what the canvas shows at both */
  async function midAndRelease(
    canvas: HTMLCanvasElement,
    from: [number, number],
    to: [number, number][],
  ) {
    await pressAndMove(canvas, from, ...to)
    await vi.waitFor(() => flush())
    const mid = screen(canvas)
    const [x, y] = to.at(-1)!
    await fireEvent.pointerUp(canvas, {
      clientX: 180 + x,
      clientY: 135 + y,
      button: 0,
      pointerId: 1,
    })
    flush()
    return { mid, after: screen(canvas) }
  }
  /** the layer model loaded, as an advanced picture loads it */
  const modelLoaded = (doc: PictureDoc) =>
    waitFor(() => (flush(), expect(doc.full).not.toBeNull()), { timeout: 10_000 })

  it('a Move drag of a layer mask shows the masked picture', async () => {
    const doc = picture()
    const m = solid(40, 30, [0, 0, 0, 255])
    for (let y = 10; y < 20; y++) for (let x = 20; x < 30; x++) m.data.set(WHITE, (y * 40 + x) * 4)
    doc.layers[1]!.mask = makeLayer(m, '')
    doc.active = 1
    doc.target = 'mask'
    doc.selection = boxMask(40, 30, [0, 0, 40, 30])
    const { $ } = mountEditor({ doc })
    await modelLoaded(doc)
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    const { mid, after } = await midAndRelease(
      canvas,
      [25, 15],
      [
        [29, 15],
        [33, 15],
      ],
    )
    expect(showing(canvas, 29, 15)).toEqual(RED)
    expect(showing(canvas, 22, 15)).toEqual(WHITE)
    expect(showing(canvas, 15, 5)).toEqual(WHITE)
    expect(mid).toEqual(after)
  })

  it('a Move drag at 50 % opacity shows what the release gives', async () => {
    const doc = picture()
    doc.layers[1]!.opacity = 0.5
    doc.active = 1
    doc.selection = boxMask(40, 30, [20, 10, 25, 20])
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    const { mid, after } = await midAndRelease(
      canvas,
      [22, 15],
      [
        [24, 15],
        [25, 15],
      ],
    )
    expect(showing(canvas, 26, 15)).toEqual([255, 128, 128, 255])
    expect(mid).toEqual(after)
  })

  it('a Move drag of a layer with a drop shadow leaves no trail and cuts no shadow', async () => {
    const doc = picture()
    doc.layers[1]!.style = {
      dropShadow: { color: '#000000', opacity: 100, angle: 90, distance: 4, size: 2 },
    }
    const { $ } = mountEditor({ doc })
    await modelLoaded(doc)
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    const { mid, after } = await midAndRelease(
      canvas,
      [25, 15],
      [
        [22, 13],
        [18, 10],
      ],
    )
    expect(mid).toEqual(after)
  })

  it("the layer model's frames composite only the area they touch", async () => {
    const doc = picture()
    doc.layers[1]!.blend = 'multiply'
    const { $ } = mountEditor({ doc })
    await modelLoaded(doc)
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    const flattens = vi.spyOn(doc, 'flattenBox')
    await pressAndMove(canvas, [25, 15], [27, 15], [29, 15])
    await vi.waitFor(() => flush())
    expect(flattens).toHaveBeenCalled()
    for (const [[x0, y0, x1, y1]] of flattens.mock.calls)
      expect((x1 - x0) * (y1 - y0)).toBeLessThan(40 * 30)
    expect(showing(canvas, 30, 15)).toEqual(RED)
  })

  it('above the limits a drag shows only its frame, as before', async () => {
    const saved = { ...liveLimits }
    liveLimits.moved = 50
    try {
      const doc = picture()
      const { $ } = mountEditor({ doc })
      await moveTool()
      const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
      await pressAndMove(canvas, [25, 15], [29, 15], [33, 15])
      expect(showing(canvas, 22, 15)).toEqual(RED)
      expect(showing(canvas, 34, 15)).toEqual(WHITE)
      await fireEvent.pointerUp(canvas, { clientX: 213, clientY: 150, button: 0, pointerId: 1 })
      flush()
      expect(showing(canvas, 34, 15)).toEqual(RED)
    } finally {
      Object.assign(liveLimits, saved)
    }
  })

  it('Escape during a drag puts the picture back', async () => {
    const doc = picture(true)
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    const before = screen(canvas)
    await pressAndMove(canvas, [25, 15], [29, 15], [33, 15])
    await press('Escape')
    flush()
    expect(screen(canvas)).toEqual(before)
    expect(doc.history.steps.map((st) => st.label)).not.toContain('move')
  })

  it('Enter during a drag applies the pixels where they show', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    await pressAndMove(canvas, [25, 15], [29, 15], [33, 15])
    const mid = screen(canvas)
    await press('Enter')
    await fireEvent.pointerUp(canvas, { clientX: 213, clientY: 150, button: 0, pointerId: 1 })
    flush()
    expect(screen(canvas)).toEqual(mid)
    expect(doc.layers[1]!.pixels.data[(15 * 40 + 34) * 4]).toBe(255)
    expect(doc.layers[1]!.pixels.data[(15 * 40 + 22) * 4 + 3]).toBe(0)
  })

  it("Ctrl+J during a drag of a selection takes the selection's pixels where they show", async () => {
    const doc = picture()
    const red = doc.layers[1]!
    doc.active = 1
    doc.selection = boxMask(40, 30, [20, 10, 25, 20])
    const { $ } = mountEditor({ doc })
    await moveTool()
    const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
    // the red square's left half dragged 9 px down, the button held
    await pressAndMove(canvas, [22, 15], [22, 20], [22, 24])
    await press('j', { ctrlKey: true })
    await waitFor(() => expect(doc.history.steps.map((st) => st.label)).toContain('layerViaCopy'))
    const copy = doc.layers[doc.layers.indexOf(red) + 1]!.pixels.data
    expect([...copy.slice((25 * 40 + 22) * 4, (25 * 40 + 22) * 4 + 4)]).toEqual(RED)
    expect(copy.filter((v, i) => i % 4 === 3 && v > 0)).toHaveLength(5 * 10)
  })

  it.each([
    ['Copy', 'copy'],
    ['Cut', 'cut'],
    ['Ctrl+J', 'layerViaCopy'],
  ] as const)('%s during a drag takes the pixels where they show', async (_, how) => {
    /** the red channel and alpha at (x, 15) of a layer-sized picture */
    const at15 = (p: { width: number; data: Uint8ClampedArray }, x: number) => [
      p.data[(15 * p.width + x) * 4]!,
      p.data[(15 * p.width + x) * 4 + 3]!,
    ]
    const clip = (root: Element, type: 'copy' | 'cut') => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { setData: () => {}, types: [] } })
      root.dispatchEvent(event)
    }
    {
      const doc = picture()
      const red = doc.layers[1]!
      const { $, root } = mountEditor({ doc })
      await moveTool()
      const canvas = $<HTMLCanvasElement>('[data-pe-canvas]')!
      // the red square at 20–30 dragged 8 px right, the button held
      await pressAndMove(canvas, [25, 15], [29, 15], [33, 15])
      if (how === 'layerViaCopy') await press('j', { ctrlKey: true })
      else clip(root, how)
      await waitFor(() => {
        if (how === 'copy') expect(copied).toHaveLength(1)
        else expect(doc.history.steps.map((st) => st.label)).toContain(how)
      })
      await fireEvent.pointerUp(canvas, { clientX: 213, clientY: 150, button: 0, pointerId: 1 })
      flush()
      const got =
        how === 'layerViaCopy' ? doc.layers[doc.layers.indexOf(red) + 1]!.pixels : copied[0]!
      expect(at15(got, 34), how).toEqual([255, 255])
      expect(at15(got, 22)[1], how).toBe(0)
      // Cut clears what it copied; the others leave the moved square where it shows
      expect(at15(red.pixels, 34)[1], how).toBe(how === 'cut' ? 0 : 255)
      expect(at15(red.pixels, 22)[1], how).toBe(0)
    }
  })
})
