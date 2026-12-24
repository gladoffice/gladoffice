// SPDX-License-Identifier: Apache-2.0
// What an opened file holds that a save drops (docs/spec/image-editor.md, What a file holds
// beside the picture): told by its bytes, and a PSD's by its layers.
import { writePsdUint8Array, type Layer as PsdLayer, type Psd } from 'ag-psd'
import { zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { riffChunk, riffWebp, writeAnimatedWebp } from '@gladoffice/platform/animated-image'
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { encodeIco } from '../src/formats/ico'
import { lossesOf, toldBy } from '../src/formats/losses'
import { pngLosses } from '../src/formats/png-info'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { docFrom } from '../src/doc'
import { install } from '../src/layers/model'
import { ascii, avifFile, box, icc, jpegFile, page, tiffBlock } from './file-parts'
import { solid } from './harness'

const still = encodePng(1, 1, new Uint8Array([1, 2, 3, 255]))
/** a PNG of `depth` bits a channel by its header, with more chunks after it */
const pngOf = (depth: number, ...chunks: Uint8Array[]) => {
  const png = concat([still.subarray(0, 33), ...chunks, still.subarray(33)])
  png[24] = depth
  return png
}
const iccp = (profile: Uint8Array) => pngChunk('iCCP', concat([ascii('P\0\0'), zlibSync(profile)]))

const losslessWebp = (webp: Uint8Array) => !!toldBy(webp).chosen

it('a lossless WebP is told by its picture chunk, in an animation by a frame', () => {
  for (const [chunk, lossless] of [
    ['VP8L', true],
    ['VP8 ', false],
  ] as const) {
    const webp = riffWebp([riffChunk(chunk, [1, 2, 3])])
    expect(losslessWebp(webp)).toBe(lossless)
    expect(losslessWebp(writeAnimatedWebp([{ webp, delay: 50 }], 4, 4, 0))).toBe(lossless)
  }
  expect(losslessWebp(still)).toBe(false)
})

describe('lossesOf', () => {
  it('a multi-page TIFF, an animated AVIF, 16 bits and AVIF metadata are named', async () => {
    expect(await lossesOf(tiffBlock([page(4), page(2)]))).toEqual(['pages'])
    expect(await lossesOf(tiffBlock([page(4, 16)]))).toEqual(['bits'])
    expect(await lossesOf(tiffBlock([page(4, 8, [[34665, 4, 0]])]))).toEqual(['metadata'])
    expect(await lossesOf(tiffBlock([page(4, 8, [[262, 3, 5]])]))).toEqual(['cmyk'])
    expect(await lossesOf(pngOf(16))).toEqual(['bits'])
    const deep = box('av1C', Uint8Array.of(0x81, 0, 0x40, 0))
    expect(await lossesOf(avifFile('avis', [deep], ['av01', 'Exif', 'mime']))).toEqual([
      'frames',
      'bits',
      'metadata',
    ])
  })

  it('a plain file loses nothing, and a damaged one still opens', async () => {
    expect(await lossesOf(still)).toEqual([])
    expect(await lossesOf(jpegFile())).toEqual([])
    expect(await lossesOf(tiffBlock([page(4)]))).toEqual([])
    expect(await lossesOf(avifFile('avif', [], ['av01']))).toEqual([])
    const cut = avifFile('avif', [], ['av01'])
    expect(await lossesOf(cut.subarray(0, cut.length - 3))).toEqual([])
    expect(await lossesOf(jpegFile({ icc: icc('p3').subarray(0, 100) }))).toEqual([])
  })

  it('a motion photo and an HDR gain map are named', async () => {
    const xmp = (body: string) => lossesOf(jpegFile({ xmp: `<rdf:Description ${body}/>` }))
    expect(await xmp('GCamera:MotionPhoto="1"')).toEqual(['motion'])
    expect(await xmp('GCamera:MotionPhoto="0"')).toEqual([])
    expect(await xmp('hdrgm:Version="1.0"')).toEqual(['hdr'])
  })

  it("a TIFF's reduced copy is no page", async () => {
    expect(await lossesOf(tiffBlock([page(4), page(2, 8, [[254, 4, 1]])]))).toEqual([])
  })

  it('a GeoTIFF is named', () => {
    const doubles = new Uint8Array(new Float64Array([10, 10, 0]).buffer)
    expect(lossesOf(tiffBlock([page(4, 8, [[33550, 12, doubles]])]))).toEqual(['geo'])
  })

  it('an icon of several drawings is named and its sizes are told', () => {
    const icon = (...sizes: number[]) =>
      encodeIco(sizes.map((size) => ({ size, png: Uint8Array.of(1) })))
    expect(toldBy(icon(24, 256, 16, 16))).toEqual({
      loses: ['drawings'],
      chosen: [['image/x-icon', { sizes: [16, 24, 256] }]],
    })
    expect(toldBy(icon(32))).toEqual({
      loses: [],
      chosen: [['image/x-icon', { sizes: [32] }]],
    })
  })

  it('a wide-gamut profile is named, sRGB is not', async () => {
    expect(await lossesOf(jpegFile({ icc: icc('p3') }))).toEqual(['colors'])
    expect(await lossesOf(jpegFile({ icc: icc('srgb') }))).toEqual([])
    expect(await lossesOf(jpegFile({ icc: icc('srgb', 'GRAY') }))).toEqual([])
    expect(await lossesOf(jpegFile({}, 4))).toEqual(['cmyk'])
    expect(pngLosses(pngOf(16, iccp(icc('p3'))))).toEqual(['bits', 'colors'])
    expect(pngLosses(pngOf(8, iccp(icc('srgb'))))).toEqual([])
    // the command line keeps the samples, and the profile with them
    expect(lossesOf(pngOf(8, iccp(icc('p3'))))).toEqual([])
    const colr = box('colr', ascii('nclx'), Uint8Array.of(0, 12, 0, 13, 0, 0, 0))
    expect(await lossesOf(avifFile('avif', [colr], ['av01']))).toEqual(['colors'])
  })
})

describe('a PSD', () => {
  const pixels = solid(4, 4, [10, 20, 30, 255])
  const read = (layer: Partial<PsdLayer>, more: Partial<Psd> = {}) =>
    decodePsd(
      writePsdUint8Array({
        width: 4,
        height: 4,
        imageData: pixels,
        children: [{ name: 'a', top: 0, left: 0, imageData: pixels, ...layer }],
        ...more,
      }),
    )
  const psd = (...of: Parameters<typeof read>) => read(...of).loses

  it('a PSD names what it loses, and our own PSD nothing', () => {
    expect(psd({})).toEqual([])
    expect(psd({ blendMode: 'linear burn' })).toEqual(['blends'])
    expect(psd({ clipping: true })).toEqual(['masks'])
    const satin = {
      enabled: true,
      present: true,
      showInDialog: true,
      size: { units: 'Pixels' as const, value: 3 },
    }
    // kept (psd-kept.test.ts)
    expect(psd({ effects: { satin } })).toEqual([])
    expect(
      psd(
        {},
        {
          imageResources: {
            gridAndGuidesInformation: { guides: [{ location: 2, direction: 'vertical' }] },
          },
        },
      ),
    ).toEqual(['guides'])
    expect(psd({}, { imageResources: { alphaChannelNames: ['Alpha 1'] } })).toEqual(['channels'])
    // the merged picture's own transparency, as Photoshop lists it
    expect(psd({}, { imageResources: { alphaChannelNames: ['Transparency'] } })).toEqual([])
    const path = { name: 'Path 1', paths: [] }
    expect(psd({}, { imageResources: { savedPaths: [path] } })).toEqual(['paths'])
    const comp = { id: 1, name: 'Comp 1', capturedInfo: 0 }
    expect(psd({}, { imageResources: { layerComps: { list: [comp] } } })).toEqual(['comps'])
    expect(psd({}, { imageResources: { layerComps: { list: [] } } })).toEqual([])
    const ours = encodePsd(
      [
        {
          name: 'styled',
          visible: true,
          opacity: 1,
          pixels,
          blend: 'multiply',
          style: {
            dropShadow: { color: '#000000', opacity: 75, angle: 120, distance: 5, size: 5 },
            stroke: { color: '#ff0000', size: 3, position: 'outside', opacity: 100 },
            outerGlow: { color: '#ffffbe', opacity: 75, size: 10 },
            colorOverlay: { color: '#00ff00', opacity: 50 },
          },
        },
        {
          name: 'shape',
          visible: true,
          opacity: 1,
          pixels,
          shape: { geometry: { kind: 'rect', box: [0, 0, 4, 4] }, fill: '#ff0000', stroke: null },
        },
      ],
      4,
      4,
      pixels,
    )
    expect(decodePsd(ours).loses).toEqual([])
  })

  const all = [0, 0, 255, 255]
  const blendingRanges = (dest: number[], channel = all) => ({
    compositeGrayBlendSource: all,
    compositeGraphBlendDestinationRange: dest,
    ranges: [{ sourceRange: all, destRange: channel }],
  })
  const mask = { top: 0, left: 0, right: 4, bottom: 4, defaultColor: 0, imageData: pixels }
  /** what a layer opened from a PSD, copied when `copy`, gives once saved and read again */
  const resaved = (layer: Partial<PsdLayer>, copy = false) => {
    const { layers } = read(layer)
    const doc = docFrom({ pixels, layers, type: '' }, 'Background')
    if (doc.advanced) install(doc)
    if (copy) doc.duplicateLayer(0)
    const { layers: again, undrawn } = decodePsd(encodePsd(doc.layers, 4, 4, pixels))
    expect(again.length).toBe(copy ? 2 : 1)
    const { psdKept, mask: m } = again.at(-1)!
    return { ...psdKept, ...m?.psdKept, undrawn }
  }

  it('a PSD keeps Fill opacity, Blend If, mask density and feather as they were', () => {
    // a byte in the file: 102 of 255
    expect(resaved({ fillOpacity: 0.4 })).toEqual({ fillOpacity: 0.4, undrawn: ['fill'] })
    expect(resaved({ fillOpacity: 1 })).toEqual({ undrawn: [] })
    for (const ranges of [
      blendingRanges([120, 160, 255, 255]),
      blendingRanges(all, [0, 0, 90, 90]),
    ])
      expect(resaved({ blendingRanges: ranges })).toEqual({
        blendingRanges: ranges,
        undrawn: ['blendIf'],
      })
    // what Photoshop writes for a layer without Blend If
    expect(resaved({ blendingRanges: blendingRanges(all) })).toEqual({ undrawn: [] })
    const soft = { userMaskDensity: 0.6, userMaskFeather: 8.5 }
    const group = { imageData: undefined, children: [{ name: 'in', imageData: pixels }] }
    for (const layer of [{ mask: { ...mask, ...soft }, fillOpacity: 0.4 }, { fillOpacity: 0.4 }])
      expect(resaved(layer, true)).toEqual(resaved(layer))
    expect(resaved({ mask: { ...mask, ...soft } })).toEqual({ ...soft, undrawn: ['maskEdges'] })
    expect(resaved({ mask: { ...mask, userMaskDensity: 1, userMaskFeather: 0 } })).toEqual({
      undrawn: [],
    })
    expect(read({ ...group, fillOpacity: 0.4 }).layers[1]!.psdKept).toEqual({ fillOpacity: 0.4 })
    for (const layer of [{ fillOpacity: 0.4 }, { mask: { ...mask, ...soft } }])
      expect(psd(layer)).toEqual([])
  })

  it('a layer merged into one with Fill opacity is saved as it was shown', () => {
    const { layers } = read({ fillOpacity: 0.4 })
    for (const blend of ['normal', 'multiply'] as const) {
      const top = { name: 'top', visible: true, opacity: 1, pixels: solid(4, 4, [9, 9, 9, 255]) }
      const doc = docFrom({ pixels, layers: [...layers, { ...top, blend }], type: '' }, '')
      if (doc.advanced) install(doc)
      doc.mergeDown(1)
      expect([doc.layers.length, doc.layers[0]!.psdKept]).toEqual([1, undefined])
      doc.undo()
      expect(doc.layers[0]!.psdKept).toEqual({ fillOpacity: 0.4 })
      doc.redo()
      expect(doc.layers[0]!.psdKept).toBeUndefined()
    }
  })

  it('a PSD names the Blend If and mask edges it cannot keep, and parts outside', () => {
    // a greyscale file's ranges do not fit the RGB channels we write
    expect(psd({ blendingRanges: blendingRanges([9, 9, 255, 255]) }, { colorMode: 1 })).toEqual([
      'blendIf',
    ])
    expect(psd({ mask: { ...mask, vectorMaskFeather: 3 } })).toEqual(['maskEdges'])
    expect(psd({ mask: { ...mask, fromVectorData: true, userMaskDensity: 0.6 } })).toEqual([
      'maskEdges',
    ])
    expect(psd({ left: -1 })).toEqual(['outside'])
    expect(psd({ top: 2 })).toEqual(['outside'])
    // nothing to see out there: no loss
    expect(psd({ left: 2, imageData: solid(4, 4, [0, 0, 0, 0]) })).toEqual([])
  })

  it('a 16-bit PSD is named', () => {
    // a flat 1 × 1 picture: header, no colour data, resources or layers, raw samples
    const flat = concat([
      ascii('8BPS\0\x01\0\0\0\0\0\0\0\x03\0\0\0\x01\0\0\0\x01\0\x10\0\x03'),
      new Uint8Array(12),
      [0, 0, 255, 255, 128, 0, 0, 0],
    ])
    expect(decodePsd(flat).loses).toEqual(['bits'])
  })
})
