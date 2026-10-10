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
    const wood = textureFill('wood')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Fills' })
    doc.pages[0]!.elements.push(
      createShape({ fill: '#4472c4', fillImage: wood, stroke: '#000000', strokeWidth: 2 }),
      createShape({
        x: 500,
        shapeId: 'circle',
        fill: 'transparent',
        fillImage: { ...textureFill('marble', 0.5), transparency: 0.4 },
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
})
