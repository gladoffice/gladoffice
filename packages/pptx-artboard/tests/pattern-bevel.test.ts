// SPDX-License-Identifier: Apache-2.0
// Pattern fills, group fills and bevels (docs/spec/parity/slides-replacement.md, row 245).
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { createDocument, createShape, type ShapeElement } from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)

/** the package with its first slide's XML rewritten */
function withSlide(bytes: Uint8Array, edit: (xml: string) => string): Uint8Array {
  const files = unzipSync(bytes)
  files['ppt/slides/slide1.xml'] = strToU8(edit(strFromU8(files['ppt/slides/slide1.xml']!)))
  return zipSync(files)
}

describe('pattern fills', () => {
  it('pattern fills round-trip through PowerPoint in their two colours', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Patterns' })
    doc.pages[0]!.elements.push(
      createShape({
        fill: '#c00000',
        fillPattern: { preset: 'dkUpDiag', fg: '#c00000', bg: '#ffffff' },
      }),
      createShape({
        x: 500,
        shapeId: 'prst:cube',
        fill: '#1f4e79',
        fillPattern: { preset: 'pct25', fg: '#1f4e79', bg: '#ddebf7' },
        stroke: '#000000',
        strokeWidth: 2,
      }),
      // a freeform keeps its pattern too
      createShape({
        x: 900,
        path: 'M0 0L100 50L0 100Z',
        fill: '#00b050',
        fillPattern: { preset: 'smCheck', fg: '#00b050', bg: '#000000' },
      }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    expect(slideXml(bytes)).toContain(
      '<a:pattFill prst="dkUpDiag"><a:fgClr><a:srgbClr val="C00000"></a:srgbClr></a:fgClr><a:bgClr><a:srgbClr val="FFFFFF"></a:srgbClr></a:bgClr></a:pattFill>',
    )
    const { doc: back, report } = await importPptx(bytes)
    const els = back.pages[0]!.elements as ShapeElement[]
    expect(els.map((e) => e.fillPattern)).toEqual([
      { preset: 'dkUpDiag', fg: '#c00000', bg: '#ffffff' },
      { preset: 'pct25', fg: '#1f4e79', bg: '#ddebf7' },
      { preset: 'smCheck', fg: '#00b050', bg: '#000000' },
    ])
    expect(els[0]!.fill).toBe('#c00000')
    expect(report.items.filter((i) => i.code === 'fill.pattern')).toEqual([])
  })
})

describe('group fills', () => {
  it('a shape with <a:grpFill/> takes its group’s fill', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Group fill' })
    doc.pages[0]!.elements.push(
      createShape({ x: 100, y: 100, fill: '#ff0000' }),
      createShape({ x: 400, y: 100, fill: '#ff0000' }),
    )
    const bytes = withSlide((await exportPptx(doc)).bytes, (xml) => {
      const shapes = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
      const children = shapes
        .slice(0, 2)
        .map((sp) =>
          sp.replace(
            /<a:solidFill><a:srgbClr val="FF0000"\/?>(<\/a:srgbClr>)?<\/a:solidFill>/,
            '<a:grpFill/>',
          ),
        )
      const group =
        '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Group 90"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
        '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/><a:chOff x="0" y="0"/><a:chExt cx="12192000" cy="6858000"/></a:xfrm>' +
        '<a:solidFill><a:srgbClr val="2E75B6"/></a:solidFill></p:grpSpPr>' +
        children.join('') +
        '</p:grpSp>'
      return xml.replace(shapes[0]!, group).replace(shapes[1]!, '')
    })
    expect(slideXml(bytes).match(/<a:grpFill\/>/g)).toHaveLength(2)
    const group = (await importPptx(bytes)).doc.pages[0]!.elements[0]!
    expect(group.type).toBe('group')
    const children = (group as { children: ShapeElement[] }).children
    expect(children.map((c) => c.fill)).toEqual(['#2e75b6', '#2e75b6'])
  })
})

describe('bevels', () => {
  it('a top bevel draws as a lighting gradient and round-trips', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Bevel' })
    doc.pages[0]!.elements.push(
      createShape({ fill: '#4472c4', bevel: { width: 12, height: 12, preset: 'circle' } }),
      createShape({
        x: 500,
        fill: '#ed7d31',
        shadow: { x: 4, y: 4, blur: 8, color: '#00000080' },
        bevel: { width: 6, height: 4, preset: 'angle' },
      }),
      // with a pattern, a dashed gradient outline, a turn and a glow, it stays valid
      createShape({
        x: 900,
        shapeId: 'prst:cube',
        rotation: 30,
        fill: '#70ad47',
        fillPattern: { preset: 'smGrid', fg: '#70ad47', bg: '#ffffff' },
        stroke: '#000000',
        strokeWidth: 3,
        strokeStyle: 'dashed',
        strokeGradient: {
          type: 'linear',
          angle: 90,
          stops: [
            { color: '#000000', offset: 0 },
            { color: '#ff0000', offset: 1 },
          ],
        },
        glow: { size: 6, color: '#ffc000' },
        bevel: { width: 8, height: 8, preset: 'circle' },
      }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    expect(slideXml(bytes)).toContain(
      '<a:sp3d><a:bevelT w="76200" h="76200" prst="circle"/></a:sp3d>',
    )
    const { doc: back, report } = await importPptx(bytes)
    const els = back.pages[0]!.elements as ShapeElement[]
    expect(els.map((e) => e.bevel)).toEqual([
      { width: 12, height: 12, preset: 'circle' },
      { width: 6, height: 4, preset: 'angle' },
      { width: 8, height: 8, preset: 'circle' },
    ])
    expect(els[2]).toMatchObject({
      shapeId: 'prst:cube',
      strokeStyle: 'dashed',
      fillPattern: { preset: 'smGrid' },
    })
    expect(els[0]!.fill).toBe('#4472c4')
    // drawn approximately, and said so; not as flat 3-D
    expect(report.items.map((i) => i.code)).toContain('shape.bevel')
    expect(report.items.map((i) => i.code)).not.toContain('shape.3d')
  })
})
