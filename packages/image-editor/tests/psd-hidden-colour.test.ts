// SPDX-License-Identifier: Apache-2.0
// Hidden colours in a PSD (docs/spec/image-editor.md, Formats: a PSD's own layers are the
// working copy and keep them; its flattened composite does not), through the page's
// encodeLayers and the format worker's own answer.
import { readPsd } from 'ag-psd'
import { describe, expect, it, vi } from 'vitest'
import { withoutHiddenColour } from '@gladoffice/cutout/colour'
import { asLayers, encodeLayers, type LayerData } from '../src/codec'
import { answer, type FormatRequest } from '../src/formats/formats.worker'
import { decodePsd } from '../src/formats/psd'
import { composite } from '../src/layers/composite'
import { blank, flatten } from '../src/pixels'
import { atRest, packed, unpacked } from '../src/rest'

// the worker's answers without the Worker transport Node lacks
let sent: Extract<FormatRequest, { op: 'encode-psd' }>
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: typeof sent) => {
    sent = { ...request, layers: unpacked(structuredClone(packed(request.layers))) }
    return (await import('../src/formats/formats.worker')).answer(sent)
  },
}))

describe("a PSD's flattened picture", () => {
  const [W, H] = [60, 40]
  /** five layers: bytes of every kind, a faint one, a hidden one and one at rest */
  const layers = (): LayerData[] => {
    let seed = 7
    const noise = (width: number, height: number) => {
      const p = blank(width, height)
      for (let i = 0; i < p.data.length; i++) {
        seed = (seed * 1103515245 + 12345) % 2147483648
        // a third of the alphas 0, a third 255, over colours that stay hidden there
        p.data[i] = i % 4 === 3 ? ((seed >> 16) % 3) * 128 : seed >> 16
      }
      return p
    }
    const layer = { name: 'layer', visible: true, opacity: 1 }
    return [
      { ...layer, pixels: noise(W, H) },
      { ...layer, pixels: noise(W, H), opacity: 0.37 },
      { ...layer, pixels: noise(W, H), visible: false },
      { ...layer, pixels: atRest(W, H, 7, 9, noise(20, 11)) },
      { ...layer, pixels: noise(W, H), opacity: 0.8 },
    ]
  }
  const written = async (list: LayerData[]) => {
    const blob = await encodeLayers(list, W, H, 'image/vnd.adobe.photoshop')
    return Buffer.from(await blob.arrayBuffer())
  }

  it('the worker flattens Normal layers, and the file has the bytes of one flattened on the page', async () => {
    const bytes = await written(layers())
    expect(sent.pixels).toBeUndefined()
    const pixels = withoutHiddenColour(flatten(asLayers(layers()), W, H))
    const { bytes: before } = (await answer({ ...sent, layers: layers(), pixels })) as {
      bytes: Uint8Array
    }
    expect(Buffer.compare(bytes, Buffer.from(before))).toBe(0)
  })
  it('the page flattens layers with a blend mode', async () => {
    const list = layers()
    list[1]!.blend = 'multiply'
    await written(list)
    const pixels = withoutHiddenColour(composite(asLayers(list), W, H))
    expect(Buffer.compare(Buffer.from(sent.pixels!.data), Buffer.from(pixels.data))).toBe(0)
  })
})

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
