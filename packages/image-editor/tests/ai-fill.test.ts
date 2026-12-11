// SPDX-License-Identifier: Apache-2.0
// The AI mode of Content-aware fill and the Spot healing brush (docs/spec/image-editor.md,
// Tools › Content-aware fill, AI mode), with a stand-in for the model (no model in unit tests).
import { afterEach, describe, expect, it, vi } from 'vitest'

// the stand-in workers count the messages they get; the native runtime's hello is not one
vi.mock('@gladoffice/heavy-files/native-page', () => ({ serveNativeOnnx: () => {} }))
import {
  AI_KEEP_MS,
  AI_MARGIN,
  AI_SIZE,
  aiRegion,
  fillByAi,
  fromModel,
  modelImage,
  modelMask,
  type RunModel,
} from '../src/ai-fill'

vi.mock('@gladoffice/cutout/folder', () => ({
  modelFolder: () => 'https://example.test/cutout/abc/',
  ortFolder: () => 'https://example.test/ort/def/',
}))

/** a picture of one colour */
function solid(width: number, height: number, rgba: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let q = 0; q < width * height; q++) data.set(rgba, q * 4)
  return { width, height, data }
}

/** a hole: the box [x0, y0, x1, y1) set to `value` */
function holeOf(width: number, height: number, [x0, y0, x1, y1]: number[], value = 255) {
  const hole = new Uint8Array(width * height)
  for (let y = y0!; y < y1!; y++) for (let x = x0!; x < x1!; x++) hole[y * width + x] = value
  return hole
}

/** a stand-in model: paints its hole (mask 0) pure green, keeps the rest */
const greenModel: RunModel = async ({ size, image, mask }) => {
  expect(image).toHaveLength(3 * size * size)
  expect(mask).toHaveLength(size * size)
  const out = new Uint8Array(image)
  for (let q = 0; q < size * size; q++)
    if (!mask[q]) {
      out[q] = 0
      out[size * size + q] = 255
      out[2 * size * size + q] = 0
    }
  return out
}

describe('AI fill: crop, scale, composite', () => {
  it('reads a square round the hole with at least the margin, inside the picture', () => {
    expect(aiRegion(holeOf(2000, 1500, [1000, 700, 1010, 760]), 2000, 1500)).toEqual([
      847, 572, 1163, 888,
    ])
    const [x0, y0, x1, y1] = aiRegion(holeOf(2000, 1500, [1000, 700, 1010, 760]), 2000, 1500)!
    expect(x1 - x0).toBe(y1 - y0)
    expect(1000 - x0).toBeGreaterThanOrEqual(AI_MARGIN)
    // near a corner the square is shifted inside; a small picture is read whole
    expect(aiRegion(holeOf(2000, 1500, [0, 0, 10, 10]), 2000, 1500)).toEqual([0, 0, 266, 266])
    expect(aiRegion(holeOf(300, 200, [100, 50, 140, 90]), 300, 200)).toEqual([0, 0, 296, 200])
    expect(aiRegion(new Uint8Array(100), 10, 10)).toBeNull()
  })

  it('grows the margin with a large hole', () => {
    const [x0, , x1] = aiRegion(holeOf(4000, 4000, [1000, 1000, 2000, 1100]), 4000, 4000)!
    expect(1000 - x0).toBeGreaterThanOrEqual(500)
    expect(x1 - 2000).toBeGreaterThanOrEqual(500)
  })

  it('scales a picture to the model size and back without shifting it', () => {
    const picture = solid(1000, 800, [10, 20, 30, 255])
    picture.data.set([250, 250, 250, 255], 0)
    const image = modelImage(picture)
    expect([image[AI_SIZE * AI_SIZE - 1], image[2 * AI_SIZE * AI_SIZE - 1]]).toEqual([10, 20])
    const answer = new Uint8Array(3 * AI_SIZE * AI_SIZE)
    for (let q = 0; q < AI_SIZE * AI_SIZE; q++) answer[q] = q % AI_SIZE < AI_SIZE / 2 ? 0 : 200
    const back = fromModel(answer, picture)
    expect(back[0]).toBe(0)
    expect(back[(1000 - 1) * 4]).toBe(200)
    // the left half stays left: the edge falls in the middle
    expect(back[490 * 4]).toBe(0)
    expect(back[510 * 4]).toBe(200)
  })

  it('gives the model planar RGB and a mask with 0 in the hole, grown by a pixel', () => {
    const picture = solid(100, 100, [10, 20, 30, 255])
    const image = modelImage(picture)
    expect(image).toHaveLength(3 * AI_SIZE * AI_SIZE)
    expect([image[0], image[AI_SIZE * AI_SIZE], image[2 * AI_SIZE * AI_SIZE]]).toEqual([10, 20, 30])
    // one picture pixel is about five model pixels; a thin hole is never lost
    const mask = modelMask(holeOf(100, 100, [50, 50, 51, 51]), 100, 100)
    const holes = mask.reduce((n, v) => n + (v === 0 ? 1 : 0), 0)
    expect(holes).toBeGreaterThan(25)
    expect(mask[0]).toBe(255)
    // a crop larger than the model: a one-pixel hole still marks a model pixel
    expect(modelMask(holeOf(2048, 2048, [1000, 1000, 1001, 1001]), 2048, 2048).includes(0)).toBe(
      true,
    )
  })

  it("scales the answer back with the picture's own alpha", () => {
    const picture = solid(10, 10, [0, 0, 0, 128])
    const answer = new Uint8Array(3 * AI_SIZE * AI_SIZE).fill(200)
    const back = fromModel(answer, picture)
    expect(Array.from(back.subarray(0, 4))).toEqual([200, 200, 200, 128])
  })

  it('changes only the selected pixels, mixed in by the selection value', async () => {
    const p = solid(600, 400, [200, 0, 0, 255])
    const mask = holeOf(600, 400, [300, 200, 320, 220])
    mask[(210 * 600 + 300) * 1] = 128
    const progress = vi.fn()
    const run = vi.fn<RunModel>(async (request, onProgress) => {
      onProgress?.(0.5)
      expect(request.folder).toBe('https://example.test/cutout/abc/')
      expect(request.ort).toBe('https://example.test/ort/def/')
      return greenModel(request)
    })
    expect(await fillByAi(p, mask, run, progress)).toBe(true)
    expect(run).toHaveBeenCalledOnce()
    expect(progress).toHaveBeenCalledWith(0.5)
    const at = (x: number, y: number) =>
      Array.from(p.data.subarray((y * 600 + x) * 4, (y * 600 + x) * 4 + 4))
    expect(at(310, 210)).toEqual([0, 255, 0, 255])
    // half selected: half way
    expect(at(300, 210)).toEqual([100, 128, 0, 255])
    // just outside the selection, though the model's grown mask covers it: unchanged
    expect(at(299, 210)).toEqual([200, 0, 0, 255])
    expect(at(321, 210)).toEqual([200, 0, 0, 255])
    expect(at(0, 0)).toEqual([200, 0, 0, 255])
  })

  it('is false with nothing selected and never runs the model', async () => {
    const run = vi.fn<RunModel>()
    expect(await fillByAi(solid(20, 20, [0, 0, 0, 255]), new Uint8Array(400), run)).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })

  describe('the kept worker', () => {
    /** stand-in workers: each answers its fills with the green model */
    class FakeWorker {
      static made: FakeWorker[] = []
      onmessage: ((event: { data: unknown }) => void) | null = null
      onerror: unknown = null
      onmessageerror: unknown = null
      terminated = false
      requests: unknown[] = []
      /** a new worker holds its answers while set */
      static holding = false
      hold = FakeWorker.holding
      constructor() {
        FakeWorker.made.push(this)
      }
      postMessage(request: Parameters<RunModel>[0]) {
        this.requests.push(request)
        if (!this.hold && !FakeWorker.holding) void this.answer(this.requests.length - 1)
      }
      /** the model's answer to request `i`, sent to whoever listens now */
      async answer(i: number, model: RunModel = greenModel) {
        const data = await model(this.requests[i] as Parameters<RunModel>[0])
        this.onmessage?.({ data: { data } })
      }
      terminate() {
        this.terminated = true
      }
    }
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    it('the AI fill reuses its worker for a fill within the idle time and lets it go after', async () => {
      vi.useFakeTimers()
      FakeWorker.made = []
      vi.stubGlobal('Worker', FakeWorker)
      const fill = () => fillByAi(solid(64, 64, [200, 0, 0, 255]), holeOf(64, 64, [10, 10, 20, 20]))
      expect(await fill()).toBe(true)
      // a second fill (the spot healing brush's next stroke) within the idle time: the same worker
      vi.advanceTimersByTime(AI_KEEP_MS - 1000)
      expect(await fill()).toBe(true)
      expect(FakeWorker.made).toHaveLength(1)
      expect(FakeWorker.made[0]!.requests).toHaveLength(2)
      // the idle time counts from the last fill; past it the worker goes
      vi.advanceTimersByTime(AI_KEEP_MS - 1000)
      expect(FakeWorker.made[0]!.terminated).toBe(false)
      vi.advanceTimersByTime(1000)
      expect(FakeWorker.made[0]!.terminated).toBe(true)
      // the next fill starts a new one
      expect(await fill()).toBe(true)
      expect(FakeWorker.made).toHaveLength(2)
      vi.advanceTimersByTime(AI_KEEP_MS)
    })

    it('cancelling an AI fill terminates the kept worker', async () => {
      FakeWorker.made = []
      vi.stubGlobal('Worker', FakeWorker)
      FakeWorker.holding = true
      const p = solid(64, 64, [200, 0, 0, 255])
      const before = p.data.slice()
      const job = new AbortController()
      const filling = fillByAi(
        p,
        holeOf(64, 64, [10, 10, 20, 20]),
        undefined,
        undefined,
        job.signal,
      )
      await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1))
      FakeWorker.holding = false
      job.abort(new DOMException('The action was cancelled.', 'AbortError'))
      await expect(filling).rejects.toThrow('cancelled')
      expect(FakeWorker.made[0]!.terminated).toBe(true)
      expect(p.data).toEqual(before)
      // the next fill starts a new worker
      expect(await fillByAi(p, holeOf(64, 64, [10, 10, 20, 20]))).toBe(true)
      expect(FakeWorker.made).toHaveLength(2)
    })

    it('two fills at once (two tabs) each get their own answer from the shared worker', async () => {
      vi.stubGlobal('Worker', FakeWorker)
      FakeWorker.holding = true
      // the worker an earlier test kept goes first: a cancelled fill lets it go
      const job = new AbortController()
      const asked = () => FakeWorker.made.reduce((n, w) => n + w.requests.length, 0)
      const before = asked()
      const gone = fillByAi(
        solid(8, 8, [0, 0, 0, 255]),
        holeOf(8, 8, [2, 2, 4, 4]),
        undefined,
        undefined,
        job.signal,
      )
      await vi.waitFor(() => expect(asked()).toBe(before + 1))
      job.abort(new DOMException('The action was cancelled.', 'AbortError'))
      await expect(gone).rejects.toThrow('cancelled')
      FakeWorker.made = []
      const red = solid(64, 64, [200, 0, 0, 255])
      const blue = solid(64, 64, [0, 0, 200, 255])
      const a = fillByAi(red, holeOf(64, 64, [10, 10, 20, 20]))
      await vi.waitFor(() => expect(FakeWorker.made[0]?.requests).toHaveLength(1))
      const b = fillByAi(blue, holeOf(64, 64, [10, 10, 20, 20]))
      const worker = FakeWorker.made[0]!
      FakeWorker.holding = false
      // a model that fills with the mean colour of the kept pixels (mask 0 = hole): each
      // picture's own colour, so an answer given to the wrong fill shows
      const own: RunModel = async ({ size, image, mask }) => {
        const n = size * size
        const sum = [0, 0, 0]
        let kept = 0
        for (let q = 0; q < n; q++)
          if (mask[q]) {
            kept++
            for (let c = 0; c < 3; c++) sum[c]! += image[c * n + q]!
          }
        const out = new Uint8Array(3 * n)
        for (let c = 0; c < 3; c++)
          out.fill(Math.round(sum[c]! / Math.max(1, kept)), c * n, (c + 1) * n)
        return out
      }
      // the worker answers in the order it was asked
      await worker.answer(0, own)
      expect(await a).toBe(true)
      await vi.waitFor(() => expect(worker.requests).toHaveLength(2))
      await worker.answer(1, own)
      expect(await b).toBe(true)
      const at = (p: typeof red, x: number, y: number) => [
        ...p.data.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 3),
      ]
      expect(at(red, 15, 15)[0]).toBeGreaterThan(at(red, 15, 15)[2]!)
      expect(at(blue, 15, 15)[2]).toBeGreaterThan(at(blue, 15, 15)[0]!)
      expect(FakeWorker.made).toHaveLength(1)
    })
  })

  it('leaves the picture as it was when cancelled, even if the model answers', async () => {
    const p = solid(64, 64, [200, 0, 0, 255])
    const before = p.data.slice()
    const job = new AbortController()
    const run: RunModel = async (request) => {
      job.abort(new DOMException('The action was cancelled.', 'AbortError'))
      return greenModel(request)
    }
    await expect(
      fillByAi(p, holeOf(64, 64, [10, 10, 20, 20]), run, undefined, job.signal),
    ).rejects.toThrow('cancelled')
    expect(p.data).toEqual(before)
  })
})
