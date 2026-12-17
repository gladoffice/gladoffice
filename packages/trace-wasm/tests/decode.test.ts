// SPDX-License-Identifier: Apache-2.0
// The worker's decode (docs/spec/svg-editor.md, Trace image › How it traces), with the browser's
// bitmap and canvas replaced by fakes that record the sizes asked for.
import { afterEach, expect, it, vi } from 'vitest'
import { decodePicture } from '../src/decode'

const SCAN = { width: 20000, height: 15000 }

function fakeBrowser() {
  const decoded: { resizeWidth?: number | undefined; resizeHeight?: number | undefined }[] = []
  vi.stubGlobal(
    'createImageBitmap',
    async (_blob: Blob, { resizeWidth, resizeHeight }: Record<string, number> = {}) => {
      decoded.push({ resizeWidth, resizeHeight })
      // one side given: the other keeps the bitmap's aspect, as browsers do
      const width =
        resizeWidth ?? Math.round(((resizeHeight ?? SCAN.height) * SCAN.width) / SCAN.height)
      return { width, height: Math.round((width * SCAN.height) / SCAN.width), close() {} }
    },
  )
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          drawImage() {},
          getImageData: (_x: number, _y: number, width: number, height: number) => ({
            data: new Uint8ClampedArray(width * height * 4),
          }),
        }
      }
    },
  )
  return decoded
}

afterEach(() => vi.unstubAllGlobals())

it('a picture larger than the quality limit is decoded at the traced size', async () => {
  const decoded = fakeBrowser()
  const { rgba, source } = await decodePicture(new Blob(), 2048, SCAN)
  expect(decoded).toEqual([{ resizeWidth: 2048 }])
  expect([rgba.width, rgba.height]).toEqual([2048, 1536])
  expect(source).toEqual(SCAN)
})

it('a photo the <img> measured rotated keeps its aspect and the quality limit', async () => {
  const decoded = fakeBrowser()
  const { rgba } = await decodePicture(new Blob(), 2048, { width: 15000, height: 20000 })
  expect(decoded).toEqual([{ resizeHeight: 2048 }])
  expect([rgba.width, rgba.height]).toEqual([2048, 1536])
})

it('a picture of unknown size or within the limit is decoded at its own size', async () => {
  const decoded = fakeBrowser()
  const { rgba, source } = await decodePicture(new Blob(), 2048)
  expect(decoded).toEqual([{}])
  expect([rgba.width, rgba.height]).toEqual([2048, 1536])
  expect(source).toEqual(SCAN)
  await decodePicture(new Blob(), 2048, { width: 800, height: 600 })
  expect(decoded[1]).toEqual({})
})
