// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// AI Upscale & Enhance's tiles and its page side (docs/spec/image-editor.md, AI Upscale & Enhance).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cutoutHandler, type CutReply, type Runtime } from '../src/protocol'
import {
  fitsMaxSide,
  MARGIN,
  NATIVE,
  tilePlan,
  upscaleSize,
  writeTile,
  type Tile,
} from '../src/upscale-tiles'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('AI Upscale & Enhance tiles', () => {
  it('tiles with a margin of the receptive field cover the picture exactly once', () => {
    expect(MARGIN).toBe(34)
    for (const [width, height, tile] of [
      [600, 300, 256],
      [256, 256, 256],
      [1, 1, 256],
      [97, 53, 16],
    ] as const) {
      const covered = new Uint8Array(width * height)
      for (const t of tilePlan(width, height, tile)) {
        for (let y = t.y; y < t.y + t.height; y++)
          for (let x = t.x; x < t.x + t.width; x++) covered[y * width + x]!++
        // the margin is the receptive field, or the picture's edge where it is nearer
        expect(t.x - t.inX).toBe(Math.min(MARGIN, t.x))
        expect(t.y - t.inY).toBe(Math.min(MARGIN, t.y))
        expect(t.inX + t.inWidth - (t.x + t.width)).toBe(Math.min(MARGIN, width - t.x - t.width))
        expect(t.inY + t.inHeight - (t.y + t.height)).toBe(
          Math.min(MARGIN, height - t.y - t.height),
        )
        expect(t.width).toBeLessThanOrEqual(tile)
        expect(t.height).toBeLessThanOrEqual(tile)
      }
      expect(covered.every((n) => n === 1)).toBe(true)
    }
    expect(tilePlan(600, 300)).toHaveLength(3 * 2)
  })

  it('the area filter halves a 4x tile to 2x and quarters it to the same size', () => {
    // a 2 × 2 tile with a 1 px margin on its left and top, in a 3 × 3 picture
    const t: Tile = { x: 1, y: 1, width: 2, height: 2, inX: 0, inY: 0, inWidth: 3, inHeight: 3 }
    const side = 3 * NATIVE
    const plane = side * side
    // channel c of output pixel (x, y): distinct values, some outside 0..1 (clamped)
    const value = (c: number, x: number, y: number) => ((x + 2 * y + 5 * c) % 13) / 10 - 0.1
    const output = new Float32Array(plane * 3)
    for (let c = 0; c < 3; c++)
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) output[c * plane + y * side + x] = value(c, x, y)
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    const expected = (scale: number, c: number, x: number, y: number) => {
      const block = NATIVE / scale
      let sum = 0
      for (let by = 0; by < block; by++)
        for (let bx = 0; bx < block; bx++)
          sum += clamp(Math.fround(value(c, NATIVE + x * block + bx, NATIVE + y * block + by)))
      return Math.round((sum / (block * block)) * 255)
    }
    for (const scale of [4, 2, 1] as const) {
      const width = 3 * scale
      const result = new Uint8ClampedArray(width * width * 4)
      writeTile(output, t, scale, result, width)
      for (let y = 0; y < width; y++)
        for (let x = 0; x < width; x++) {
          const at = (y * width + x) * 4
          const own = x >= scale && y >= scale
          for (let c = 0; c < 3; c++)
            expect(result[at + c], `${scale}x (${x}, ${y}) ${c}`).toBe(
              own ? expected(scale, c, x - scale, y - scale) : 0,
            )
          expect(result[at + 3]).toBe(own ? 255 : 0)
        }
    }
  })

  it('a choice above the largest side is refused', () => {
    expect(upscaleSize(640, 480, 2)).toEqual({ width: 1280, height: 960 })
    expect(upscaleSize(640, 480, 1)).toEqual({ width: 640, height: 480 })
    expect(fitsMaxSide(1024, 700, 4, 4096)).toBe(true)
    expect(fitsMaxSide(1025, 700, 4, 4096)).toBe(false)
    expect(fitsMaxSide(700, 2049, 2, 4096)).toBe(false)
    expect(fitsMaxSide(4096, 10, 1, 4096)).toBe(true)
  })

  it('the worker answers with tiles done and the upscaled picture', async () => {
    const replies: CutReply[] = []
    // a stub ×4 model: every output value is the input's first value
    const stub: Runtime = {
      backend: 'stub',
      async run(input, height, width = height) {
        return new Float32Array(3 * height * width * 16).fill(input[0]!)
      },
    }
    const open = vi.fn(
      async (_folders: { folder: string; ort: string }, _progress: unknown, _model: string) => stub,
    )
    const handle = cutoutHandler(open, (reply) => replies.push(reply))
    const data = new Uint8ClampedArray(300 * 10 * 4).fill(51)
    await handle({
      type: 'upscale',
      id: 7,
      folder: 'f/',
      ort: 'o/',
      width: 300,
      height: 10,
      data,
      scale: 2,
    })
    expect(open.mock.calls[0]![0]).toEqual({ folder: 'f/', ort: 'o/' })
    expect(open.mock.calls[0]![2]).toBe('realesr-general-x4v3_fp16.onnx')
    expect(replies.slice(0, 3)).toEqual([
      { type: 'tiles', id: 7, done: 0, total: 2 },
      { type: 'tiles', id: 7, done: 1, total: 2 },
      { type: 'tiles', id: 7, done: 2, total: 2 },
    ])
    const last = replies[3]!
    expect(last).toMatchObject({ type: 'upscaled', id: 7, width: 600, height: 20, backend: 'stub' })
    if (last.type === 'upscaled')
      expect([...last.data.slice(0, 8)]).toEqual([51, 51, 51, 255, 51, 51, 51, 255])
    // the cut-out opens its own model in the same handler
    await handle({
      type: 'cut',
      id: 8,
      folder: 'f/',
      ort: 'o/',
      width: 1,
      height: 1,
      data: new Uint8ClampedArray(4),
    })
    expect(open.mock.calls[1]![2]).toBe('u2netp_fp16.onnx')
  })

  it('a cancelled upscale stops the worker and resolves nothing', async () => {
    const workers: FakeWorker[] = []
    class FakeWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null
      onerror = null
      terminate = vi.fn()
      postMessage = vi.fn()
      constructor() {
        workers.push(this)
      }
    }
    vi.stubGlobal('Worker', FakeWorker)
    const { upscale } = await import('../src/upscale-client')
    const pixels = { width: 2, height: 1, data: new Uint8ClampedArray(8) }
    const abort = new AbortController()
    const onTiles = vi.fn()
    const job = upscale(pixels, 2, { onTiles, signal: abort.signal })
    expect(workers).toHaveLength(1)
    expect(workers[0]!.postMessage.mock.calls[0]![0]).toMatchObject({ type: 'upscale', scale: 2 })
    workers[0]!.onmessage?.({ data: { type: 'tiles', id: 1, done: 0, total: 1 } })
    expect(onTiles).toHaveBeenCalledWith(0, 1)
    abort.abort()
    await expect(job).rejects.toMatchObject({ name: 'AbortError' })
    expect(workers[0]!.terminate).toHaveBeenCalledOnce()
    // a late answer of the stopped worker is dropped
    const data = new Uint8ClampedArray(4 * 2 * 4)
    workers[0]!.onmessage?.({
      data: { type: 'upscaled', id: 1, width: 4, height: 2, data, backend: 'wasm' },
    })
    expect(onTiles).toHaveBeenCalledOnce()
    // the next request starts a new worker; one already aborted sends nothing
    void upscale(pixels, 4)
    expect(workers).toHaveLength(2)
    await expect(upscale(pixels, 1, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(workers[1]!.postMessage).toHaveBeenCalledOnce()
  })
})
