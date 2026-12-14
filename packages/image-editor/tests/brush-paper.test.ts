// SPDX-License-Identifier: Apache-2.0
// docs/spec/image-editor.md, Brush options UI › Paper is the picture's: saved in PNG and PSD
import { encodePng } from '@gladoffice/platform/png'
import { describe, expect, it } from 'vitest'
import type { LayerData } from '../src/codec'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { readPngInfo, readPngPaper, withPngInfo, withPngPaper } from '../src/formats/png-info'
import { solid } from './harness'

describe("the picture's paper", () => {
  it('a PNG keeps the paper beside its Info and reads it back', () => {
    const png = encodePng(2, 2, new Uint8Array(16).fill(255))
    expect(readPngPaper(png)).toBeUndefined()
    const saved = withPngPaper(withPngInfo(png, { title: 'Hills' }), 'xuan')
    expect(readPngPaper(saved)).toBe('xuan')
    expect(readPngInfo(saved)).toEqual({ title: 'Hills' })
    // saved again on another paper: one chunk, the new paper; smooth writes none
    const again = withPngPaper(saved, 'canvas')
    expect(readPngPaper(again)).toBe('canvas')
    expect(withPngPaper(again, 'smooth')).toEqual(withPngInfo(png, { title: 'Hills' }))
  })

  it('a PSD keeps the paper in its XMP and reads it back', () => {
    const layers: LayerData[] = [
      { name: 'Background', pixels: solid(4, 3, [255, 255, 255, 255]) } as LayerData,
    ]
    const flat = solid(4, 3, [255, 255, 255, 255])
    expect(decodePsd(encodePsd(layers, 4, 3, flat, 'watercolour')).paper).toBe('watercolour')
    expect(decodePsd(encodePsd(layers, 4, 3, flat)).paper).toBeUndefined()
  })
})
