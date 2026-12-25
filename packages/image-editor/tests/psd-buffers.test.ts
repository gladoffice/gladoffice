// SPDX-License-Identifier: Apache-2.0
// What opening a PSD holds in memory (docs/spec/image-editor.md, Off the page).
import type { Psd } from 'ag-psd'
import { expect, it, vi } from 'vitest'
import { decodePsd } from '../src/formats/psd'
import { solid } from './harness'

let read: Psd
const buffers: (ArrayBufferLike | undefined)[] = []
vi.mock('ag-psd', async (original) => {
  const real = await original<typeof import('ag-psd')>()
  return {
    ...real,
    readPsd: (...args: Parameters<typeof real.readPsd>) => {
      read = real.readPsd(...args)
      buffers.push(...read.children!.map((l) => l.imageData?.data.buffer))
      return read
    },
  }
})

it("a PSD's layers are held once: a full one is not copied, a smaller one is let go once placed", async () => {
  const { writePsdUint8Array } = await import('ag-psd')
  const full = solid(4, 3, [10, 20, 30, 255])
  const small = solid(2, 2, [40, 50, 60, 255])
  const { layers } = decodePsd(
    writePsdUint8Array(
      {
        width: 4,
        height: 3,
        imageData: full,
        children: [
          { name: 'full', imageData: full },
          { name: 'small', left: 1, top: 1, imageData: small, mask: { imageData: small } },
        ],
      },
      { noBackground: true },
    ),
  )
  expect(layers[0]!.pixels).toEqual(full)
  expect(layers[0]!.pixels.data.buffer).toBe(buffers[0])
  expect([...layers[1]!.pixels.data.subarray(20, 24)]).toEqual([40, 50, 60, 255])
  expect(read.children!.map((l) => [l.imageData, l.mask?.imageData])).toEqual([
    [undefined, undefined],
    [undefined, undefined],
  ])
})
