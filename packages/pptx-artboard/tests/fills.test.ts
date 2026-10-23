// SPDX-License-Identifier: Apache-2.0
// Picture and texture fills (docs/spec/editors.md; parity row 187).
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createShape,
  textureFill,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

describe('picture and texture fills', () => {
  it('picture and texture fills round-trip through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const spec = {
      kind: 'wood',
      seed: 3,
      scale: 1,
      contrast: 0.5,
      blend: 'multiply',
      opacity: 0.6,
      base: '#a0703c',
    } as const
    const { texture: _, ...wood } = textureFill(spec)
    const doc = createDocument({ width: 1920, height: 1080, name: 'Fills' })
    doc.pages[0]!.elements.push(
      createShape({ fill: '#4472c4', fillImage: wood, stroke: '#000000', strokeWidth: 2 }),
      createShape({
        x: 500,
        shapeId: 'circle',
        fill: 'transparent',
        fillImage: { ...textureFill({ ...spec, kind: 'terrazzo' }, 0.25), transparency: 0.4 },
      }),
      createShape({ x: 900, fillImage: { src: wood.src, mode: 'stretch' } }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as ShapeElement[]
    expect(back[0]!.fillImage).toEqual({ ...wood, src: expect.stringMatching(/^data:image\/png/) })
    expect(back[0]!.stroke).toBe('#000000')
    expect(back[1]!.fillImage).toMatchObject({
      mode: 'tile',
      tile: { width: 64, height: 64 },
      transparency: 0.4,
    })
    expect(back[2]!.fillImage).toMatchObject({ mode: 'stretch' })
    expect(back[2]!.fillImage!.tile).toBeUndefined()
  })

  it('a texture fill round-trips through PowerPoint as a tiled picture at its scale', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const spec = {
      kind: 'linen',
      seed: 12,
      scale: 0.75,
      contrast: 0.6,
      blend: 'overlay',
      opacity: 0.8,
      base: '#c9b48a',
    } as const
    const doc = createDocument({ width: 1920, height: 1080, name: 'Textures' })
    const page = doc.pages[0]!
    const fill = textureFill(spec, 1)
    page.backgroundImage = textureFill({ ...spec, kind: 'paper', base: '#f4efe4' }, 1)
    page.elements.push(createShape({ width: 600, height: 400, fill: spec.base, fillImage: fill }))
    const { bytes } = await exportPptx(doc)
    const slide = new TextDecoder().decode(
      (await import('fflate')).unzipSync(bytes)['ppt/slides/slide1.xml']!,
    )
    // 256 px at 144 dpi is 256 page px: a 192 px tile is 75 %
    expect(slide).toMatch(/<a:tile [^>]*sx="75000" sy="75000"/)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!
    const shape = back.elements[0] as ShapeElement
    expect(shape.fillImage).toMatchObject({ mode: 'tile', tile: { width: 192, height: 192 } })
    // the same pixels: the tile's PNG comes back byte for byte
    expect(shape.fillImage!.src).toBe(fill.src)
    expect(back.backgroundImage).toMatchObject({ mode: 'tile', tile: { width: 192, height: 192 } })
  })
})
