// SPDX-License-Identifier: Apache-2.0
// A layered save goes to the format worker a layer at a time (docs/spec/image-editor.md, A save
// in parts), and a layer's PNG is filtered where that makes it smaller.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encodePng } from '@gladoffice/platform/png'
import { GLADIMAGE_MIMETYPE } from '@gladoffice/platform/zip-head'
import { asLayers, encodeLayers, type LayerData } from '../src/codec'
import {
  gladImageEntries,
  packGladImage,
  readGladImage,
  unpackGladImage,
} from '../src/formats/gladimage'
import { layerPng } from '../src/formats/layer-png'
import { encodePsd } from '../src/formats/psd'
import { composite } from '../src/layers/composite'
import { blank, type Pixels } from '../src/pixels'
import { atRest, packed, unpacked } from '../src/rest'
import { withoutHiddenColour } from '@gladoffice/cutout/colour'

/** the most bytes of raw pixels one request held, and the pixels the page handed over */
let most = 0
const rawIn = (v: unknown, seen = new Set<unknown>()): number => {
  if (!v || typeof v !== 'object' || seen.has(v)) return 0
  seen.add(v)
  if (v instanceof Uint8ClampedArray) return v.length
  if (ArrayBuffer.isView(v)) return 0
  return Object.values(v).reduce((sum: number, part) => sum + rawIn(part, seen), 0)
}
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: { op: string; layers: LayerData[] }, transfer: ArrayBuffer[] = []) => {
    const sent = structuredClone({ ...request, layers: packed(request.layers) }, { transfer })
    most = Math.max(most, rawIn(sent))
    const { answer } = await import('../src/formats/formats.worker')
    return answer({ ...sent, layers: unpacked(sent.layers) } as never)
  },
}))

const [W, H] = [60, 40]
let seed = 7
const random = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return (seed >> 16) % n
}
const noise = (width: number, height: number) => {
  const p = blank(width, height)
  for (let i = 0; i < p.data.length; i++) p.data[i] = i % 4 === 3 ? random(3) * 127 : random(256)
  return p
}
const grey = (width: number, height: number) => {
  const p = noise(width, height)
  for (let i = 0; i < p.data.length; i += 4)
    p.data.set([p.data[i]!, p.data[i]!, p.data[i]!, 255], i)
  return p
}
const layer = { name: 'layer', visible: true, opacity: 1 }
const stack = (): LayerData[] => {
  const twice = noise(W, H)
  return [
    { ...layer, pixels: twice },
    { ...layer, pixels: twice, opacity: 0.4 },
    { ...layer, parent: 9, pixels: atRest(W, H, 7, 9, noise(20, 11)) },
    { ...layer, id: 9, kind: 'group', blend: 'passThrough', pixels: blank(0, 0) },
    { ...layer, pixels: noise(W, H), outside: { x: -8, y: 3, pixels: noise(8, 9) } },
    {
      ...layer,
      blend: 'multiply',
      pixels: noise(W, H),
      mask: { visible: true, pixels: grey(W, H) },
    },
  ]
}
const save = async (layers: LayerData[], type: Parameters<typeof encodeLayers>[3]) =>
  new Uint8Array(await (await encodeLayers(layers, W, H, type)).arrayBuffer())
const same = (a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray) =>
  Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0

describe('a layered save', () => {
  beforeEach(() => {
    seed = 7
    most = 0
  })
  // a layer and its mask, or the layer with its pixels outside the canvas
  const ONE = 2 * W * H * 4

  it('a PSD sends the worker one layer at a time and has the bytes of one made in one go', async () => {
    const layers = stack()
    const bytes = await save(layers, 'image/vnd.adobe.photoshop')
    expect(most).toBeLessThanOrEqual(ONE)
    const flat = withoutHiddenColour(composite(asLayers(layers), W, H))
    expect(same(bytes, encodePsd(layers, W, H, flat))).toBe(true)
    // nothing of the document was handed over
    expect(layers[0]!.pixels.data.length).toBe(W * H * 4)
  })

  it('a .gladimage sends the worker one layer at a time and has the bytes of one made in one go', async () => {
    const layers = stack()
    const bytes = await save(layers, GLADIMAGE_MIMETYPE)
    expect(most).toBeLessThanOrEqual(W * H * 4)
    const whole = packGladImage(gladImageEntries({ width: W, height: H, layers, info: undefined }))
    expect(same(bytes, whole)).toBe(true)
    const back = readGladImage(unpackGladImage(bytes)).layers
    for (const [i, { kind, pixels, mask }] of layers.entries())
      if (!kind) {
        expect(same(back[i]!.pixels.data, pixels.data)).toBe(true)
        if (mask) expect(same(back[i]!.mask!.pixels.data, mask.pixels.data)).toBe(true)
      }
  })
})

describe("a layer's PNG", () => {
  const drawn = (w: number, h: number, at: (x: number, y: number) => number[]): Pixels => {
    const p = blank(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.data.set(at(x, y), (y * w + x) * 4)
    return p
  }
  const photo = (w: number, h: number) =>
    drawn(w, h, (x, y) => {
      const n = random(12)
      return [90 + 60 * Math.sin(x / 90) + n, 90 + 60 * Math.sin(y / 70) + n, 80 + n, 255]
    })
  const read = (png: Uint8Array, { width, height }: Pixels) => {
    const files = gladImageEntries({ width, height, layers: [{ ...layer, pixels: blank(1, 1) }] })
    const name = [...files.keys()].find((path) => path.startsWith('media/'))!
    return readGladImage(files.set(name, png)).layers[0]!.pixels
  }

  it.each([
    ['one pixel', () => noise(1, 1)],
    ['noise', () => noise(61, 47)],
    [
      'flat squares',
      () => drawn(200, 90, (x, y) => (((x >> 4) + (y >> 4)) % 2 ? [9, 9, 9, 255] : [0, 0, 0, 0])),
    ],
    ['a photo', () => photo(300, 200)],
    // over the size that is made both ways, in more than one part
    ['a large photo', () => photo(2200, 2000)],
  ])('%s keeps every pixel and is no larger than without filters', (_, make) => {
    const p = make()
    const png = layerPng(p)
    expect(same(read(png, p).data, p.data)).toBe(true)
    expect(png.length).toBeLessThanOrEqual(encodePng(p.width, p.height, p.data).length)
  })

  it('a photo is at least a quarter smaller than without filters', () => {
    const p = photo(300, 200)
    expect(layerPng(p).length).toBeLessThan(0.75 * encodePng(300, 200, p.data).length)
  })
})
