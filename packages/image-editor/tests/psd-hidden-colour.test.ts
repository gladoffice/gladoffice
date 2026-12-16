// SPDX-License-Identifier: Apache-2.0
// Hidden colours in a PSD (docs/spec/image-editor.md, Formats: a PSD's own layers are the
// working copy and keep them; its flattened composite does not), through the page's
// encodeLayers and the format worker's own answer.
import { readPsd } from 'ag-psd'
import { describe, expect, it, vi } from 'vitest'
import { encodeLayers } from '../src/codec'
import { decodePsd } from '../src/formats/psd'
import type { FormatRequest } from '../src/formats/formats.worker'

// the worker's answers without the Worker transport jsdom lacks
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest) =>
    (await import('../src/formats/formats.worker')).answer(request),
}))

describe('a PSD and hidden colours', () => {
  it("a PSD's layers keep colour under fully transparent pixels and its composite does not", async () => {
    // a removed background: red under alpha 0 beside an opaque green pixel
    const pixels = {
      width: 2,
      height: 1,
      data: new Uint8ClampedArray([255, 0, 0, 0, 0, 255, 0, 255]),
    }
    const blob = await encodeLayers(
      [{ name: 'Cut-out', visible: true, opacity: 1, pixels }],
      2,
      1,
      'image/vnd.adobe.photoshop',
    )
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const composite = readPsd(bytes, {
      useImageData: true,
      skipLayerImageData: true,
      skipThumbnail: true,
    }).imageData!
    expect([...composite.data.subarray(0, 3)]).toEqual([0, 0, 0])
    expect([...composite.data.subarray(4, 8)]).toEqual([0, 255, 0, 255])
    const layer = decodePsd(bytes).layers[0]!.pixels
    expect([...layer.data]).toEqual([255, 0, 0, 0, 0, 255, 0, 255])
    // the editor's pixels keep their colours too
    expect([...pixels.data.subarray(0, 4)]).toEqual([255, 0, 0, 0])
  })
})
