// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the canvas draws of a picture too large for a canvas of its size
// (docs/spec/image-editor.md, Beyond 8 bits and 50 megapixels › The composite of the view).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { canvasLimit } from '../src/editor/canvas'
import { largeView, reduce, type Source } from '../src/editor/large-view'
import type { Pixels } from '../src/pixels'
import type { Box } from '../src/transform'
import { at, mountEditor, solid, stubBrowser } from './harness'

// ---- a 2D context on real pixels: puts, clears and scaled draws (nearest pixel) ----
const buffers = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>()
let made: HTMLCanvasElement[] = []
function buffer(c: HTMLCanvasElement) {
  let b = buffers.get(c)
  if (!b || b.length !== c.width * c.height * 4)
    buffers.set(c, (b = new Uint8ClampedArray(c.width * c.height * 4)))
  return b
}
function context(canvas: HTMLCanvasElement) {
  const each = ([x, y, w, h]: number[], f: (i: number, u: number, v: number) => void) => {
    for (let row = Math.max(0, Math.round(y!)); row < Math.min(canvas.height, y! + h!); row++)
      for (let col = Math.max(0, Math.round(x!)); col < Math.min(canvas.width, x! + w!); col++)
        f((row * canvas.width + col) * 4, (col + 0.5 - x!) / w!, (row + 0.5 - y!) / h!)
  }
  const api: Record<string, unknown> = {
    canvas,
    clearRect: (...r: number[]) => each(r, (i) => buffer(canvas).fill(0, i, i + 4)),
    putImageData: (p: Pixels, x: number, y: number) => {
      const [left, right] = [Math.max(0, x), Math.min(canvas.width, x + p.width)]
      if (left >= right) return
      for (let row = Math.max(0, y); row < Math.min(canvas.height, y + p.height); row++) {
        const from = (row - y) * p.width - x
        buffer(canvas).set(
          p.data.subarray((from + left) * 4, (from + right) * 4),
          (row * canvas.width + left) * 4,
        )
      }
    },
    drawImage: (src: HTMLCanvasElement, ...r: number[]) =>
      each(r, (i, u, v) => {
        if (u < 0 || v < 0 || u >= 1 || v >= 1) return
        const from = { width: src.width, data: buffer(src) }
        const [red, green, blue, a] = at(
          from,
          Math.floor(u * src.width),
          Math.floor(v * src.height),
        )
        const b = buffer(canvas)
        const k = a! / 255
        ;[red!, green!, blue!].forEach((c, n) => (b[i + n] = c * k + b[i + n]! * (1 - k)))
        b[i + 3] = a! + b[i + 3]! * (1 - k)
      }),
  }
  return new Proxy(api, {
    get: (target, key: string) => (key in target ? target[key] : () => ({ data: [0, 0, 0, 0] })),
    set: () => true,
  })
}
const canvasOf = (width: number, height: number) =>
  Object.assign(document.createElement('canvas'), { width, height })

let frames: FrameRequestCallback[] = []
const flush = () => {
  for (let n = 0; frames.length && n < 50; n++) for (const f of frames.splice(0)) f(0)
}
const { whole, sliced } = canvasLimit
beforeEach(() => {
  stubBrowser()
  made = []
  frames = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    if (!made.includes(this)) made.push(this)
    return context(this) as unknown as CanvasRenderingContext2D
  } as never)
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
})
afterEach(async () => {
  Object.assign(canvasLimit, { whole, sliced })
  await vi.dynamicImportSettled()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const W = 1300
const H = 900
/** a colour that tells the pixel: x and y, each in two bytes */
const colour = (x: number, y: number) => [x & 255, y & 255, (x >> 8) | ((y >> 8) << 4), 255]
/** the picture of `colour`, made a box at a time, with the boxes asked for */
function picture(tint = 0) {
  const asked: Box[] = []
  const source: Source = (box) => {
    asked.push(box)
    const [x0, y0, x1, y1] = box
    const p = {
      width: x1 - x0,
      height: y1 - y0,
      data: new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4),
    }
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++)
        p.data.set(tint ? [tint, tint, tint, 255] : colour(x, y), ((y - y0) * p.width + x - x0) * 4)
    return p
  }
  return { source, asked }
}
const ALL: Box = [0, 0, W, H]
/** paints until no tile waits; the pixels of a 400 × 300 canvas */
function painted(view: ReturnType<typeof largeView>, zoom: number, x: number, y: number) {
  const canvas = canvasOf(400, 300)
  const ctx = canvas.getContext('2d')!
  for (let n = 0; n < 200; n++) {
    ctx.clearRect(0, 0, 400, 300)
    if (!view.paint(ctx, { zoom, x, y }, 1, 400, 300)) break
  }
  return { width: 400, height: 300, data: buffer(canvas) }
}

describe('reduce', () => {
  it('a halved picture averages its colours by their alpha', () => {
    const p = solid(3, 2, [200, 0, 0, 255])
    p.data.set([0, 0, 255, 0], 0)
    const half = reduce(p, 1, [0, 0, 3, 2])
    expect([half.width, half.height]).toEqual([2, 1])
    // three red pixels and a transparent blue one: red, three quarters opaque
    expect(at(half, 0, 0)).toEqual([200, 0, 0, 191])
    expect(at(half, 1, 0)).toEqual([200, 0, 0, 255])
  })
})

describe('the composite of the view', () => {
  it('at 100 % the part in view shows the picture pixel for pixel, also after a pan', () => {
    const view = largeView(W, H)
    const { source } = picture()
    view.put(ALL, source)
    const first = painted(view, 1, -700, -500)
    expect(at(first, 0, 0)).toEqual(colour(700, 500))
    expect(at(first, 399, 299)).toEqual(colour(1099, 799))
    const next = painted(view, 1, -W + 400, -H + 300)
    expect(at(next, 0, 0)).toEqual(colour(W - 400, H - 300))
    expect(at(next, 399, 299)).toEqual(colour(W - 1, H - 1))
  })
  it('no canvas is larger than the part in view and the reduced picture', () => {
    const view = largeView(8192, 6100)
    view.put([0, 0, 1, 1], () => solid(4, 4, [9, 9, 9, 255]))
    const most = () => Math.max(...made.map((c) => c.width * c.height))
    expect(most()).toBeLessThanOrEqual(2048 * 2048)
    view.paint(canvasOf(400, 300).getContext('2d')!, { zoom: 1, x: -3000, y: -3000 }, 1, 400, 300)
    // 400 × 300 at any offset lies in three tiles by three
    expect(made.filter((c) => c.width === 768 || c.height === 768 || c.height === 512).length).toBe(
      1,
    )
  })
  it('a pan composites only the tiles that come into view', () => {
    const view = largeView(W, H)
    const { source, asked } = picture()
    view.put(ALL, source)
    painted(view, 1, 0, 0)
    asked.length = 0
    painted(view, 1, -200, 0)
    expect(asked).toEqual([
      [512, 0, 768, 256],
      [512, 256, 768, 512],
    ])
  })
  it('a change shows in the part in view and in the reduced picture', () => {
    const view = largeView(W, H)
    view.put(ALL, picture().source)
    painted(view, 1, -700, -500)
    view.put([800, 600, 900, 700], picture(77).source)
    const near = painted(view, 1, -700, -500)
    expect(at(near, 100, 100)).toEqual([77, 77, 77, 255])
    expect(at(near, 99, 99)).toEqual(colour(799, 599))
    expect(at(near, 200, 200)).toEqual(colour(900, 700))
    expect(at(painted(view, 0.15, 0, 0), 127, 97)).toEqual([77, 77, 77, 255])
  })
  it('a change in slices shows first where the view is, and everywhere once they are done', () => {
    const view = largeView(W, H)
    view.put(ALL, picture(50).source)
    painted(view, 1, -700, -500)
    // every slice takes longer than a frame has
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
    const { source, asked } = picture(90)
    view.put(ALL, source, true)
    expect(asked).toEqual([])
    const canvas = canvasOf(400, 300)
    const paint = () =>
      view.paint(canvas.getContext('2d')!, { zoom: 1, x: -700, y: -500 }, 1, 400, 300)
    let frames = 0
    for (; asked.length < 4; frames++) expect(paint()).toBe(true)
    // the four slices of 512 px in view, one a frame
    expect(frames).toBe(4)
    expect(new Set(asked.map(([x, y]) => `${x},${y}`))).toEqual(
      new Set(['512,0', '512,512', '1024,0', '1024,512']),
    )
    const shown = { width: 400, data: buffer(canvas) }
    for (const [x, y] of [
      [0, 0],
      [399, 0],
      [0, 299],
      [399, 299],
    ] as const)
      expect(at(shown, x, y)).toEqual([90, 90, 90, 255])
    // a small change meanwhile is not undone by the slices that follow
    view.put([0, 0, 10, 10], picture(77).source)
    while (paint());
    const reduced = made.find((c) => c.width === W / 2)!
    const all = { width: W / 2, data: buffer(reduced) }
    expect(at(all, W / 2 - 1, H / 2 - 1)).toEqual([90, 90, 90, 255])
    // the slices left were read from the newest source
    expect(at(all, 0, 0)).toEqual([77, 77, 77, 255])
    expect(at(all, 200, 400)).toEqual([77, 77, 77, 255])
  })
  it('a tile not yet composited shows the reduced picture', () => {
    const view = largeView(W, H)
    view.put(ALL, picture(50).source)
    // every tile takes longer than a frame has
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
    const canvas = canvasOf(400, 300)
    expect(view.paint(canvas.getContext('2d')!, { zoom: 1, x: 0, y: 0 }, 1, 400, 300)).toBe(true)
    expect(at({ width: 400, data: buffer(canvas) }, 399, 299)).toEqual([50, 50, 50, 255])
  })
})

describe('the editor on a very large picture', () => {
  /** the editor on an 800 × 600 picture, once the canvas shows it; `colour`: its middle there */
  async function opened() {
    const doc = new PictureDoc(800, 600, solid(800, 600, [10, 20, 30, 255]))
    const { root, edit } = mountEditor({ doc })
    const colour = () => {
      flush()
      const display = root.querySelector<HTMLCanvasElement>('[data-pe-canvas]')!
      return at({ width: display.width, data: buffer(display) }, 200, 150)
    }
    await vi.waitFor(() => expect(colour()).toEqual([10, 20, 30, 255]))
    return { doc, colour, edit }
  }
  const ofItsSize = () => made.some((c) => c.width === 800 && c.height === 600)

  it('draws it without a canvas of its size, and its changes', async () => {
    canvasLimit.whole = 400 * 300
    const { doc, colour, edit } = await opened()
    await edit(() => doc.edit('brush', (p) => p.data.fill(255)))
    expect(colour()).toEqual([255, 255, 255, 255])
    expect(ofItsSize()).toBe(false)
  })
  it('a smaller one keeps the canvas of its size', async () => {
    await opened()
    expect(ofItsSize()).toBe(true)
  })
  it('seeded edits, undos and eyes, each during the slices of the one before, end on the canvas as the document holds them', async () => {
    canvasLimit.whole = canvasLimit.sliced = 400 * 300
    const size: [number, number] = [1100, 700]
    const doc = new PictureDoc(...size, solid(...size, [10, 20, 30, 255]))
    for (let i = 1; i < 4; i++) doc.addLayer(solid(...size, [60 * i, 0, 90, 120]), `layer ${i}`)
    const { edit } = mountEditor({ doc })
    await vi.waitFor(() => {
      flush()
      expect(made.some((c) => c.width === size[0] / 2)).toBe(true)
    })
    const reduced = made.find((c) => c.width === size[0] / 2)!
    const same = () =>
      Buffer.compare(
        Buffer.from(buffer(reduced)),
        Buffer.from(reduce(doc.flatten(), 1, [0, 0, ...size]).data),
      ) === 0
    // one slice a frame
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
    let seed = 7
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor((seed / 2147483648) * n)
    }
    let under = 0
    for (let n = 0; n < 30; n++) {
      await edit(() => {
        const act = random(6)
        const [x, y] = [random(size[0] - 90), random(size[1] - 90)]
        if (act === 0) doc.edit('brush', (p) => p.data.fill(random(256)))
        else if (act === 1) doc.setLayer(random(4), { opacity: random(11) / 10 })
        else if (act === 2) doc.undo()
        else if (act === 3) doc.redo()
        else
          doc.edit(
            'brush',
            (p) => {
              for (let row = y; row < y + 80; row++)
                p.data.fill(random(256), (row * size[0] + x) * 4, (row * size[0] + x + 80) * 4)
            },
            doc.layer,
            [x, y, x + 80, y + 80],
          )
      })
      for (let k = random(4); k > 0; k--) for (const f of frames.splice(0)) f(0)
      if (!same()) under++
      if (n % 5 === 4) {
        flush()
        expect(same(), `after edit ${n}`).toBe(true)
      }
    }
    // the edits did meet slices still waiting
    expect(under).toBeGreaterThan(5)
  })
  it.each([
    ['on one canvas', whole],
    ['in the large view', 400 * 300],
  ])('a canvas the browser emptied is drawn again, %s', async (_, limit) => {
    canvasLimit.whole = limit
    const { doc, colour, edit } = await opened()
    await edit(() => doc.edit('brush', (p) => p.data.fill(255)))
    expect(colour()).toEqual([255, 255, 255, 255])
    // a GPU reset: every canvas is empty, and hears of it once it can be drawn on again
    const canvases = [...made]
    for (const c of canvases) buffer(c).fill(0)
    for (const c of canvases) c.dispatchEvent(new Event('contextrestored'))
    expect(colour()).toEqual([255, 255, 255, 255])
  })
})
