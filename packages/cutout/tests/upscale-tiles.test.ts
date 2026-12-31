// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Smart Upscale & Enhance's tiles and its page side (docs/spec/image-editor.md, Smart Upscale & Enhance).
import type { Backend } from '@gladoffice/heavy-files/ort'
import { afterEach, describe, expect, it, vi } from 'vitest'

// the stand-in workers count the messages they get; the native runtime's hello is not one
vi.mock('@gladoffice/heavy-files/native-page', () => ({ serveNativeOnnx: () => {} }))
import { cutoutHandler, withFallback, type CutReply, type Runtime } from '../src/protocol'
import {
  fitsLimits,
  formatDuration,
  MARGIN,
  NATIVE,
  tilePlan,
  TILE_MODELS,
  toUnorm8,
  unorm8ToFloat,
  upscaleSize,
  upscaleTiles,
  workPixels,
  writeTile,
  type RunModel,
  type Tile,
} from '../src/upscale-tiles'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('Smart Upscale & Enhance tiles', () => {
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
      writeTile(toUnorm8(output, 3, side, side, NATIVE / scale), t, scale, result, width)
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
    expect(fitsLimits(1024, 700, 4, 4096)).toBe(true)
    expect(fitsLimits(1025, 700, 4, 4096)).toBe(false)
    expect(fitsLimits(700, 2049, 2, 4096)).toBe(false)
    expect(fitsLimits(4096, 10, 1, 4096)).toBe(true)
  })

  it('a choice above the largest area is refused, though each side fits', () => {
    // Chromium's 8192 px a side and 50 MP: 4096² at 2× is 8192², 67 MP
    expect(fitsLimits(4096, 4096, 2, 8192, 50_000_000)).toBe(false)
    expect(fitsLimits(2048, 2048, 4, 8192, 50_000_000)).toBe(false)
    expect(fitsLimits(4096, 3000, 2, 8192, 50_000_000)).toBe(true)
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
    // the time the model ran, for the estimate
    expect(last.type === 'upscaled' && typeof last.ms).toBe('number')
    // the colours the model's, the alpha the picture's own (51 everywhere here)
    if (last.type === 'upscaled')
      expect([...last.data.slice(0, 8)]).toEqual([51, 51, 51, 51, 51, 51, 51, 51])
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

  it('the estimate counts each tile with its margin', () => {
    // one tile, no margin to add
    expect(workPixels(256, 256)).toBe(256 * 256)
    // two tiles side by side: 256 + 34 and 34 + 44 columns, 10 rows each
    expect(workPixels(300, 10)).toBe((290 + 78) * 10)
  })

  it('durations read in minutes, or seconds under a minute', () => {
    expect(formatDuration(3_000, 'en')).toBe('10 sec')
    expect(formatDuration(42_000, 'en')).toBe('40 sec')
    expect(formatDuration(150_000, 'en')).toBe('3 min')
    expect(formatDuration(150_000, 'de')).toBe('3 Min.')
  })

  it('hidden colours leave no fringe, and the result keeps the picture’s alpha', async () => {
    // a stub ×4 model that writes each tile's first input value everywhere: what it sees
    const seen: number[][] = []
    const stub = async (input: Float32Array, height: number, width: number) => {
      seen.push([...input])
      return new Float32Array(3 * height * width * 16).fill(input[0]!)
    }
    const picture = (hidden: number) => {
      const data = new Uint8ClampedArray(4 * 2 * 4)
      for (let x = 0; x < 4; x++)
        for (let y = 0; y < 2; y++)
          data.set(x < 2 ? [200, 100, 50, 255] : [hidden, hidden, hidden, 0], (y * 4 + x) * 4)
      return { width: 4, height: 2, data }
    }
    const black = await upscaleTiles(stub, picture(0), 2)
    const white = await upscaleTiles(stub, picture(255), 2)
    // the model saw the visible colour where the picture is transparent, either way
    expect(seen[0]).toEqual(seen[1])
    expect(Buffer.from(black.data).equals(Buffer.from(white.data))).toBe(true)
    // the alpha is the picture's, sampled at 2×: opaque left, transparent right, between at the edge
    const alpha = (x: number) => black.data[(0 * 8 + x) * 4 + 3]
    expect([alpha(0), alpha(7)]).toEqual([255, 0])
    expect(alpha(4)).toBeGreaterThan(0)
    expect(alpha(4)).toBeLessThan(255)
    // keep size: the alpha exactly as it was
    const same = await upscaleTiles(stub, picture(0), 1)
    expect([0, 1, 2, 3].map((x) => same.data[x * 4 + 3])).toEqual([255, 255, 0, 0])
  })

  it('a cancel stops the tiles while another request waits', async () => {
    const replies: CutReply[] = []
    let ran = 0
    const stub: Runtime = {
      backend: 'stub',
      async run(_input, height, width = height) {
        ran++
        // the page cancels the first upscale while its first tile runs: a message, which the
        // worker reads only when it yields to its event loop (the model runs synchronously)
        if (ran === 1) setTimeout(() => void handle({ type: 'cancel', id: 1 }), 0)
        return new Float32Array(3 * height * width * 16)
      },
    }
    const handle = cutoutHandler(
      async () => stub,
      (reply) => replies.push(reply),
    )
    const wide = (id: number) =>
      handle({
        type: 'upscale',
        id,
        folder: 'f/',
        ort: 'o/',
        width: 600,
        height: 10,
        data: new Uint8ClampedArray(600 * 10 * 4),
        scale: 2,
      })
    await Promise.all([wide(1), wide(2)])
    // 3 tiles planned for each; 1 of the first ran, then all of the second
    expect(ran).toBe(4)
    expect(replies.find((r) => r.id === 1 && r.type !== 'tiles')).toMatchObject({ type: 'error' })
    expect(replies.at(-1)).toMatchObject({ type: 'upscaled', id: 2 })
  })

  it('a GPU that fails a tile moves the model to WebAssembly', async () => {
    const released: string[] = []
    const open = vi.fn(async (backend: Backend) => ({
      backend,
      async run() {
        if (backend === 'webgpu') throw new Error('out of GPU memory')
        return [1]
      },
      release: async () => void released.push(backend),
    }))
    const runtime = await withFallback(open, true)
    expect(runtime.backend).toBe('webgpu')
    expect(await runtime.run(new Float32Array(3), 1, 1)).toEqual([1])
    expect(runtime.backend).toBe('wasm')
    expect(released).toEqual(['webgpu'])
    // a GPU that cannot open the model: WebAssembly at once
    const failing = vi.fn(async (backend: Backend) => {
      if (backend === 'webgpu') throw new Error('no adapter')
      return { backend, run: async () => [2], release: async () => {} }
    })
    expect((await withFallback(failing, true)).backend).toBe('wasm')
  })

  it('the native runtime goes first and moves to the web path when it cannot open or run', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const released: string[] = []
    const gpuFailed = vi.fn()
    const open = vi.fn(async (backend: Backend) => ({
      backend,
      async run() {
        if (backend === 'native') throw new Error('native run failed')
        return [3]
      },
      release: async () => void released.push(backend),
    }))
    const runtime = await withFallback(open, true, true, gpuFailed)
    expect(runtime.backend).toBe('native')
    expect(await runtime.run(new Float32Array(3), 1, 1)).toEqual([3])
    // a native failure goes to WebGPU and leaves it on
    expect(runtime.backend).toBe('webgpu')
    expect(released).toEqual(['native'])
    expect(gpuFailed).not.toHaveBeenCalled()
    // then a WebGPU failure goes to WebAssembly and turns WebGPU off
    const gpuToo = vi.fn(async (backend: Backend) => ({
      backend,
      async run() {
        if (backend !== 'wasm') throw new Error(`${backend} run failed`)
        return [5]
      },
      release: async () => {},
    }))
    const both = await withFallback(gpuToo, true, true, gpuFailed)
    expect(await both.run(new Float32Array(3), 1, 1)).toEqual([5])
    expect(both.backend).toBe('wasm')
    expect(gpuFailed).toHaveBeenCalledOnce()
    expect(gpuToo.mock.calls.map(([backend]) => backend)).toEqual(['native', 'webgpu', 'wasm'])
    const failing = vi.fn(async (backend: Backend) => {
      if (backend === 'native') throw new Error('no native runtime')
      return { backend, run: async () => [4], release: async () => {} }
    })
    expect((await withFallback(failing, false, true)).backend).toBe('wasm')
    expect(failing.mock.calls.map(([backend]) => backend)).toEqual(['native', 'wasm'])
  })

  it('a model for a GPU only fails where none runs it, and WebAssembly never opens it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const open = vi.fn(async (backend: Backend) => ({
      backend,
      run: async (): Promise<number[]> => {
        throw new Error(`${backend} run failed`)
      },
      release: async () => {},
    }))
    await expect(withFallback(open, false, false, undefined, false)).rejects.toThrow(/No GPU/)
    const runtime = await withFallback(open, true, true, undefined, false)
    await expect(runtime.run(new Float32Array(3), 1, 1)).rejects.toThrow()
    expect(open.mock.calls.map(([backend]) => backend)).toEqual(['native', 'webgpu'])
  })

  it('a cut-out asked while an upscale runs answers between its tiles', async () => {
    const order: string[] = []
    let tiles = 0
    const stub: Runtime = {
      backend: 'stub',
      async run(_input, height, width = height) {
        if (height === 320) order.push('cut')
        else {
          order.push('tile')
          // Remove background asks while the first tile runs: a message, which the worker
          // reads only when it yields to its event loop (WebAssembly runs synchronously)
          if (++tiles === 1) setTimeout(() => (cutting = handle(cut)), 0)
        }
        return new Float32Array(3 * height * width * 16)
      },
    }
    const replies: CutReply[] = []
    const handle = cutoutHandler(
      async () => stub,
      (reply) => replies.push(reply),
    )
    const cut = {
      type: 'cut' as const,
      id: 2,
      folder: 'f/',
      ort: 'o/',
      width: 1,
      height: 1,
      data: new Uint8ClampedArray(4),
    }
    let cutting: Promise<void> | undefined
    await handle({
      type: 'upscale',
      id: 1,
      folder: 'f/',
      ort: 'o/',
      width: 600,
      height: 10,
      data: new Uint8ClampedArray(600 * 10 * 4),
      scale: 2,
    })
    await cutting
    // the cut-out ran after the tile under way, before the upscale's next one
    expect(order).toEqual(['tile', 'cut', 'tile', 'tile'])
    const finals = replies.filter((r) => r.type === 'mask' || r.type === 'upscaled')
    expect(finals.map((r) => r.id)).toEqual([2, 1])
  })

  it("a fresh session's first tile is left out of the estimate (its warm-up)", async () => {
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    let runs = 0
    const run = async (_input: Float32Array, height: number, width: number) => {
      // the first run of the session compiles: 1 s; every other run 10 ms
      clock += runs++ === 0 ? 1000 : 10
      return new Float32Array(3 * height * width * 16)
    }
    const pixels = () => ({ width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) })
    // one tile (the preview): it runs once more for its time, which is the estimate's
    expect((await upscaleTiles(run, pixels(), 2, { warm: false })).ms).toBe(10)
    expect(runs).toBe(2)
    // a warm session: every tile counts
    runs = 1
    expect((await upscaleTiles(run, pixels(), 2, { warm: true })).ms).toBe(10)
    // several tiles on a fresh session: the others' rate, over the whole work
    runs = 0
    const wide = { width: 600, height: 10, data: new Uint8ClampedArray(600 * 10 * 4) }
    const plan = tilePlan(600, 10)
    const work = (tiles: Tile[]) => tiles.reduce((sum, t) => sum + t.inWidth * t.inHeight, 0)
    expect((await upscaleTiles(run, wide, 2, { warm: false })).ms).toBeCloseTo(
      (20 * work(plan)) / work(plan.slice(1)),
    )
    expect(runs).toBe(3)
  })

  it('the worker is ended after a while with no request, freeing its memory', async () => {
    vi.useFakeTimers()
    const workers: {
      onmessage: ((event: { data: unknown }) => void) | null
      terminate: () => void
    }[] = []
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
    try {
      const { findSubject } = await import('../src/client')
      const pixels = { width: 1, height: 1, data: new Uint8ClampedArray(4) }
      const job = findSubject(pixels)
      workers[0]!.onmessage?.({
        data: { type: 'mask', id: 1, mask: new Uint8ClampedArray(1), backend: 'wasm' },
      })
      await job
      await vi.advanceTimersByTimeAsync(119_999)
      expect(workers[0]!.terminate).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(workers[0]!.terminate).toHaveBeenCalledOnce()
      // the next request starts a new worker
      void findSubject(pixels)
      expect(workers).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a cancelled upscale with another request waiting tells the worker to stop its tiles', async () => {
    const posted: unknown[] = []
    class FakeWorker {
      onmessage = null
      onerror = null
      terminate = vi.fn()
      postMessage = (message: unknown) => posted.push(message)
    }
    vi.stubGlobal('Worker', FakeWorker)
    const { upscale } = await import('../src/upscale-client')
    const { findSubject } = await import('../src/client')
    const pixels = { width: 2, height: 1, data: new Uint8ClampedArray(8) }
    const abort = new AbortController()
    const job = upscale(pixels, 2, { signal: abort.signal })
    void findSubject(pixels)
    abort.abort()
    await expect(job).rejects.toMatchObject({ name: 'AbortError' })
    expect(posted.at(-1)).toEqual({ type: 'cancel', id: 1 })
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

describe('Smart Denoise tiles', () => {
  /** a scale-1 stub that inverts its input and checks the sides the network needs */
  const inverting =
    (sides: [number, number][]): RunModel =>
    async (input, h, w) => {
      sides.push([h, w])
      expect(h % 16).toBe(0)
      expect(w % 16).toBe(0)
      expect(input).toHaveLength(3 * h * w)
      return input.map((v) => 1 - v)
    }

  it('a denoise tile is padded to a multiple of 16 and only its own part is kept', async () => {
    const width = 37
    const height = 21
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (i * 7) & 255
      data[i + 1] = (i * 3) & 255
      data[i + 2] = (i * 11) & 255
      data[i + 3] = 255
    }
    const sides: [number, number][] = []
    const picture = { width, height, data: new Uint8ClampedArray(data) }
    const result = await upscaleTiles(inverting(sides), picture, 1, { model: 'denoise' })
    expect(sides).toEqual([[32, 48]])
    expect(result.width).toBe(width)
    expect(result.height).toBe(height)
    for (let i = 0; i < data.length; i += 4) {
      expect(result.data[i]).toBe(255 - data[i]!)
      expect(result.data[i + 2]).toBe(255 - data[i + 2]!)
    }
    expect(TILE_MODELS.denoise).toMatchObject({ native: 1, margin: 32, multiple: 16 })
  })

  it("the tile runner runs a scale-1 model tile by tile with the picture's alpha", async () => {
    const width = 40
    const height = 24
    const data = new Uint8ClampedArray(width * height * 4).fill(40)
    for (let i = 3; i < data.length; i += 8) data[i] = 200
    const sides: [number, number][] = []
    const picture = { width, height, data: new Uint8ClampedArray(data) }
    const result = await upscaleTiles(inverting(sides), picture, 1, { model: 'denoise', tile: 16 })
    expect(sides).toHaveLength(3 * 2)
    expect(result.data[0]).toBe(215)
    expect(result.data[3]).toBe(200)
    expect(result.data[7]).toBe(40)
    expect(workPixels(width, height, 'denoise')).toBeGreaterThan(width * height)
  })

  it('the worker runs the denoise model by its own file', async () => {
    const replies: CutReply[] = []
    const stub: Runtime = { backend: 'stub', run: async (input) => input }
    const open = vi.fn(
      async (_folders: { folder: string; ort: string }, _progress: unknown, _model: string) => stub,
    )
    const handle = cutoutHandler(open, (reply) => replies.push(reply))
    await handle({
      type: 'upscale',
      model: 'denoise',
      id: 3,
      folder: 'f/',
      ort: 'o/',
      width: 20,
      height: 10,
      data: new Uint8ClampedArray(20 * 10 * 4).fill(90),
      scale: 1,
    })
    expect(open.mock.calls[0]![2]).toBe('nafnet-sidd-w32_fp16.onnx')
    expect(replies.at(-1)).toMatchObject({ type: 'upscaled', id: 3, width: 20, height: 10 })
  })

  it('a denoise job runs on the native runtime first with float32 tiles and finishes on the web path when native fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const calls: { backend: Backend; input: Float32Array; h: number; w: number }[] = []
    const fake = (fail: (backend: Backend, run: number) => boolean) => {
      let runs = 0
      return vi.fn(async (backend: Backend) => ({
        backend,
        async run(input: Float32Array, h: number, w = h) {
          calls.push({ backend, input, h, w })
          if (fail(backend, runs++)) throw new Error(`${backend} run failed`)
          return input.map((v) => 1 - v)
        },
        release: async () => {},
      }))
    }
    const job = async (openBackend: ReturnType<typeof fake>) => {
      const replies: CutReply[] = []
      const handle = cutoutHandler(
        () => withFallback(openBackend, false, true),
        (reply) => replies.push(reply),
      )
      const data = new Uint8ClampedArray(300 * 20 * 4)
      for (let i = 0; i < data.length; i++) data[i] = (i * 13) & 255
      await handle({
        type: 'upscale',
        model: 'denoise',
        id: 1,
        folder: 'f/',
        ort: 'o/',
        width: 300,
        height: 20,
        data,
        scale: 1,
      })
      return replies.at(-1) as Extract<CutReply, { type: 'upscaled' }>
    }
    // the app's GPU runs every tile, as float32 padded to the network's multiple of 16
    const native = await job(fake(() => false))
    expect(native).toMatchObject({ type: 'upscaled', backend: 'native', width: 300, height: 20 })
    expect(calls.every((c) => c.backend === 'native' && c.input instanceof Float32Array)).toBe(true)
    expect(calls.every((c) => c.h % 16 === 0 && c.w % 16 === 0)).toBe(true)
    const tiles = calls.length
    expect(tiles).toBe(2)
    // a native run that fails on the second tile moves the rest of the job to WebAssembly,
    // and the picture is the same
    calls.length = 0
    const moved = fake((backend, run) => backend === 'native' && run === 1)
    const fallback = await job(moved)
    expect(moved.mock.calls.map(([backend]) => backend)).toEqual(['native', 'wasm'])
    expect(calls.map((c) => c.backend)).toEqual(['native', 'native', 'wasm'])
    expect(fallback.backend).toBe('wasm')
    expect([...fallback.data]).toEqual([...native.data])
  })

  it('an app that takes 8-bit tiles gets them as bytes, and the picture is the same as from float32', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    // a ×4 stand-in whose values leave 0..1 and differ inside each 2×2 block
    const model = (input: Float32Array, h: number, w: number) => {
      const out = new Float32Array(3 * 16 * h * w)
      for (let c = 0; c < 3; c++)
        for (let y = 0; y < 4 * h; y++)
          for (let x = 0; x < 4 * w; x++)
            out[(c * 4 * h + y) * 4 * w + x] =
              input[(c * h + (y >> 2)) * w + (x >> 2)]! * 1.3 - 0.1 + ((x + y) % 3) * 0.011
      return out
    }
    const calls: string[] = []
    const open = (bytes: boolean, failOn = -1) => {
      let runs = 0
      return async (backend: Backend) => ({
        backend,
        async run(input: Float32Array, h: number, w = h) {
          calls.push(`${backend} float32`)
          return model(input, h, w)
        },
        ...(bytes &&
          backend === 'native' && {
            async runBytes(input: Uint8Array, h: number, w: number, block: number) {
              calls.push(`${backend} bytes`)
              if (runs++ === failOn) throw new Error('native run failed')
              return toUnorm8(model(unorm8ToFloat(input), h, w), 3, 4 * h, 4 * w, block)
            },
          }),
        release: async () => {},
      })
    }
    const job = async (openBackend: ReturnType<typeof open>) => {
      const replies: CutReply[] = []
      const handle = cutoutHandler(
        () => withFallback(openBackend, false, true),
        (reply) => replies.push(reply),
      )
      const data = new Uint8ClampedArray(300 * 20 * 4)
      for (let i = 0; i < data.length; i++) data[i] = (i * 29) & 255
      const request = { id: 1, folder: 'f/', ort: 'o/', width: 300, height: 20, data }
      await handle({ type: 'upscale', ...request, scale: 2 })
      return replies.at(-1) as Extract<CutReply, { type: 'upscaled' }>
    }
    const float32 = await job(open(false))
    expect(calls).toEqual(['native float32', 'native float32'])
    calls.length = 0
    const bytes = await job(open(true))
    expect(calls).toEqual(['native bytes', 'native bytes'])
    expect([...bytes.data]).toEqual([...float32.data])
    // a native run that fails moves the job to WebAssembly's float32 from that tile
    calls.length = 0
    const moved = await job(open(true, 1))
    expect(calls).toEqual(['native bytes', 'native bytes', 'wasm float32'])
    expect([...moved.data]).toEqual([...float32.data])
  })
})
