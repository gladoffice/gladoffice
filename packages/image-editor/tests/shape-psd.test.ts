// SPDX-License-Identifier: Apache-2.0
// Shape layers in PSD (docs/spec/image-editor.md, Layer model › Shape layers): written as
// Photoshop's vector shape layers with their pixels, read back as shape layers.
import { readPsd, writePsdUint8Array } from 'ag-psd'
import { describe, expect, it } from 'vitest'
import type { LayerData } from '../src/codec'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { blank } from '../src/pixels'
import { drawShape, type ShapeSource } from '../src/shape/model'
import { at } from './harness'

const W = 40
const H = 30
const layer = (shape: ShapeSource, name: string): LayerData => ({
  name,
  visible: true,
  opacity: 1,
  pixels: drawShape(shape, W, H),
  shape,
})

describe('shape layers in PSD', () => {
  it('PSD keeps shape layers as vector shape layers', () => {
    const shapes: ShapeSource[] = [
      { geometry: { kind: 'rect', box: [2, 3, 12, 13] }, fill: '#ff0000', stroke: null },
      {
        geometry: { kind: 'rounded', box: [14, 2, 30, 14], radius: 4 },
        fill: '#00ff00',
        stroke: { color: '#0000ff', width: 2 },
      },
      {
        geometry: { kind: 'ellipse', box: [5, 15, 25, 29] },
        fill: null,
        stroke: { color: '#102030', width: 3, align: 'outside' },
      },
      {
        geometry: {
          kind: 'path',
          paths: [
            {
              closed: false,
              anchors: [
                { x: 30, y: 16, in: null, out: [34, 16], smooth: false },
                { x: 38, y: 28, in: [36, 20], out: null, smooth: true },
              ],
            },
          ],
        },
        fill: null,
        stroke: { color: '#808080', width: 2, cap: 'square', join: 'bevel', dash: [3, 1] },
      },
    ]
    const layers = shapes.map((s, i) => layer(s, `Shape ${i + 1}`))
    const bytes = encodePsd(layers, W, H, blank(W, H))
    // written as Photoshop's vector shape layers: fill, stroke, vector mask and live shapes
    const psd = readPsd(bytes, { skipCompositeImageData: true, skipThumbnail: true })
    const [r, rounded, ellipse, path] = psd.children!
    expect(ellipse!.vectorStroke?.lineAlignment).toBe('outside')
    expect(r!.vectorFill).toEqual({ type: 'color', color: { r: 255, g: 0, b: 0 } })
    expect(r!.vectorStroke).toMatchObject({
      strokeEnabled: false,
      fillEnabled: true,
      lineAlignment: 'inside',
    })
    expect(r!.vectorOrigination?.keyDescriptorList[0]?.keyOriginType).toBe(1)
    expect(rounded!.vectorOrigination?.keyDescriptorList[0]?.keyOriginType).toBe(2)
    expect(rounded!.vectorStroke).toMatchObject({
      strokeEnabled: true,
      lineWidth: { units: 'Pixels', value: 2 },
    })
    expect(path!.vectorMask!.paths[0]).toMatchObject({ open: true })
    expect(path!.vectorStroke?.lineAlignment).toBe('center')
    expect(path!.vectorStroke).toMatchObject({ lineCapType: 'square', lineJoinType: 'bevel' })
    expect(path!.vectorStroke?.lineDashSet?.map((v) => v.value)).toEqual([3, 1])
    expect(rounded!.vectorStroke).toMatchObject({ lineCapType: 'round', lineJoinType: 'round' })
    expect(path!.vectorOrigination).toBeUndefined()
    // read back: the same sources and pixels
    const back = decodePsd(bytes)
    expect(back.layers.map((l) => l.shape)).toEqual(shapes)
    back.layers.forEach((l, i) =>
      expect(Buffer.from(l.pixels.data).equals(Buffer.from(layers[i]!.pixels.data)), l.name).toBe(
        true,
      ),
    )
  })

  it('a vector layer without pixels opens drawn from its path', () => {
    // as another program may write it: a vector mask and a solid fill, no image
    const bytes = writePsdUint8Array(
      {
        width: W,
        height: H,
        children: [
          {
            name: 'Back',
            top: 0,
            left: 0,
            imageData: { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) },
          },
          {
            name: 'Triangle',
            vectorFill: { type: 'color', color: { fr: 0, fg: 0, fb: 1 } },
            vectorMask: {
              paths: [
                {
                  open: false,
                  fillRule: 'non-zero',
                  knots: [
                    { linked: false, points: [20, 2, 20, 2, 20, 2] },
                    { linked: false, points: [36, 28, 36, 28, 36, 28] },
                    { linked: false, points: [4, 28, 4, 28, 4, 28] },
                  ],
                },
              ],
            },
          },
        ],
      },
      { noBackground: true },
    )
    const back = decodePsd(bytes)
    const shape = back.layers[1]!.shape!
    expect(shape.fill).toBe('#0000ff')
    expect(shape.geometry.kind).toBe('path')
    expect(at(back.layers[1]!.pixels, 20, 20)).toEqual([0, 0, 255, 255])
    expect(at(back.layers[1]!.pixels, 3, 3)[3]).toBe(0)
  })
})
