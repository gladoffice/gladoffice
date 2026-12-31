// SPDX-License-Identifier: Apache-2.0
// Smart Upscale & Enhance on another editor's picture (docs/spec/image-editor.md, On a picture in
// Design and Slides), the codec, the dialog and the model mocked.
import { beforeEach, expect, it, vi } from 'vitest'
import { MAX_SIDE } from '../src/doc'
import { upscalePicture } from '../src/index'
import { blank, type Pixels } from '../src/pixels'

const mocks = vi.hoisted(() => ({
  decode: vi.fn(),
  encode: vi.fn(async (_p: unknown, type: string) => new Blob([], { type })),
  openUpscale: vi.fn(),
  upscale: vi.fn(),
}))
vi.mock('../src/codec', async (original) => ({
  ...(await original<object>()),
  decode: mocks.decode,
  encode: mocks.encode,
}))
vi.mock('@gladoffice/cutout/upscale-dialog', () => ({ openUpscale: mocks.openUpscale }))
vi.mock('@gladoffice/cutout/upscale', async (original) => ({
  ...(await original<object>()),
  jobTexts: async () => ({
    progress: (done: number, tiles: number, left?: number) =>
      left === undefined ? 'Upscaling…' : `${done} of ${tiles}`,
    failed: () => 'Upscale does not work on this device.',
    tooLarge: (max: number) => `Too large: at most ${max} px a side`,
  }),
  upscale: mocks.upscale,
}))

const opaque = (width: number, height: number): Pixels => {
  const p = blank(width, height)
  p.data.fill(255)
  return p
}
const options = { src: 'x', lang: () => 'en', onProgress: () => {} }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.decode.mockResolvedValue({ pixels: opaque(4, 3), type: 'image/jpeg' })
  mocks.openUpscale.mockResolvedValue({ scale: 4, estimateMs: 1000 })
  mocks.upscale.mockImplementation(async (p: Pixels, scale: number, opts) => {
    opts.onTiles(1, 2)
    return opaque(p.width * scale, p.height * scale)
  })
})

it("another editor's picture: the dialog's scale, the progress, the picture back in its own type", async () => {
  const said: string[] = []
  const result = await upscalePicture({ ...options, onProgress: (text) => said.push(text) })
  expect(mocks.openUpscale.mock.lastCall![0]).toMatchObject({ maxSide: MAX_SIDE })
  expect(said).toEqual(['Upscaling…', '1 of 2'])
  expect(mocks.encode.mock.lastCall![0]).toMatchObject({ width: 16, height: 12 })
  expect(result).toMatchObject({ blob: { type: 'image/jpeg' } })
  // a transparent result cannot be a JPEG
  mocks.upscale.mockResolvedValueOnce(blank(8, 6))
  expect(await upscalePicture(options)).toMatchObject({ blob: { type: 'image/png' } })
})

it('a closed dialog and a stopped job give nothing, a failed job says why', async () => {
  mocks.openUpscale.mockResolvedValueOnce(null)
  expect(await upscalePicture(options)).toBeNull()
  expect(mocks.upscale).not.toHaveBeenCalled()

  mocks.upscale.mockRejectedValueOnce(new Error('no device'))
  expect(await upscalePicture(options)).toEqual({
    failed: 'Upscale does not work on this device.',
  })

  const stop = new AbortController()
  mocks.upscale.mockImplementationOnce(async () => {
    stop.abort()
    throw stop.signal.reason
  })
  expect(await upscalePicture({ ...options, signal: stop.signal })).toBeNull()
})

it('a picture the codec opened smaller is left as it is, with the reason', async () => {
  mocks.decode.mockResolvedValueOnce({
    pixels: opaque(4, 2),
    type: 'image/png',
    scaled: { width: 6000, height: 3000 },
  })
  expect(await upscalePicture(options)).toEqual({
    failed: `Too large: at most ${MAX_SIDE} px a side`,
  })
  expect(mocks.openUpscale).not.toHaveBeenCalled()
})
