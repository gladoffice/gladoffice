// SPDX-License-Identifier: Apache-2.0
// Adjustment handles (docs/spec/parity/slides-replacement.md, row 175).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createShape,
  shapeGeometry,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

describe('adjustment handles', () => {
  it('rounded rectangles, arrows and donuts keep their yellow-handle values through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Adjust' })
    doc.pages[0]!.elements.push(
      createShape({ shapeId: 'rounded-rect', adjust: { adj: 40000 } }),
      createShape({ shapeId: 'arrow-right', y: 300, adjust: { adj1: 30000, adj2: 80000 } }),
      createShape({ shapeId: 'ring', y: 600, adjust: { adj: 10000 } }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as ShapeElement[]
    expect(back.map((e) => [e.shapeId, e.adjust, e.path])).toEqual([
      ['rounded-rect', { adj: 40000 }, undefined],
      ['arrow-right', { adj1: 30000, adj2: 80000 }, undefined],
      ['ring', { adj: 10000 }, undefined],
    ])
  })

  it('a plain rounded rectangle saves as roundRect with adj 12000 and comes back the same', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Bars' })
    doc.pages[0]!.elements.push(createShape({ shapeId: 'rounded-rect', width: 600, height: 100 }))
    const { bytes } = await exportPptx(doc)
    const xml = await (await JSZip.loadAsync(bytes)).file('ppt/slides/slide1.xml')!.async('string')
    expect(xml).toContain(
      '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 12000"/></a:avLst></a:prstGeom>',
    )
    expect(xml).not.toContain('<a:custGeom>')
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as ShapeElement
    expect(back).toMatchObject({ shapeId: 'rounded-rect', adjust: { adj: 12000 } })
    expect(back.path).toBeUndefined()
    // it draws the same corners: 12 px both ways
    expect(shapeGeometry(back).d).toBe(
      shapeGeometry({ shapeId: 'rounded-rect', width: back.width, height: back.height }).d,
    )
  })

  it('a PowerPoint chevron opens with its own adjustment, not baked into a path', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Chevron' })
    doc.pages[0]!.elements.push(createShape({ shapeId: 'chevron-right', adjust: { adj: 20000 } }))
    const back = (await importPptx((await exportPptx(doc)).bytes)).doc.pages[0]!
      .elements[0] as ShapeElement
    expect(back).toMatchObject({ shapeId: 'chevron-right', adjust: { adj: 20000 } })
    expect(back.path).toBeUndefined()
  })
})
