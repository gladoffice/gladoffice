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

  it('the text of a chevron, a star or a circle lies in the part PowerPoint keeps for it', async () => {
    const deck = async (
      prst: string,
      xfrm = '',
      look = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>',
      wrap = '',
    ) => {
      const zip = await JSZip.loadAsync(
        (await exportPptx(createDocument({ width: 1920, height: 1080, name: 'Text' }))).bytes,
      )
      const path = 'ppt/slides/slide1.xml'
      const sp =
        `<p:sp><p:nvSpPr><p:cNvPr id="9" name="S"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${xfrm}>` +
        `<a:off x="1905000" y="952500"/><a:ext cx="1905000" cy="952500"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${look}</p:spPr>` +
        `<p:txBody><a:bodyPr${wrap}/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US"/><a:t>Pack</a:t></a:r></a:p></p:txBody></p:sp>`
      const xml = await zip.file(path)!.async('string')
      zip.file(path, xml.replace('</p:spTree>', `${sp}</p:spTree>`))
      const { doc } = await importPptx(await zip.generateAsync({ type: 'uint8array' }))
      const el = doc.pages[0]!.elements[0]!
      const t = el.type === 'group' ? el.children[1]! : el
      return [t.x, t.y, t.width, t.height].map(Math.round)
    }
    // 200 × 100 on the slide's 1280 wide, 300 × 150 px here
    expect(await deck('rect')).toEqual([0, 0, 300, 150])
    expect(await deck('chevron')).toEqual([75, 0, 150, 150])
    expect(await deck('ellipse')).toEqual([44, 22, 212, 106])
    expect(await deck('pie')).toEqual([0, 0, 300, 150])
    expect(await deck('homePlate')).toEqual([0, 0, 263, 150])
    expect(await deck('homePlate', ' flipH="1"')).toEqual([38, 0, 263, 150])
    // a centred line that does not wrap has the whole width about the same middle
    expect(await deck('homePlate', '', undefined, ' wrap="none"')).toEqual([-19, 0, 300, 150])
    // text alone, turned a quarter about the middle of its shape (450, 225)
    expect(await deck('homePlate', ' rot="5400000"', '<a:noFill/>')).toEqual([319, 131, 263, 150])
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
