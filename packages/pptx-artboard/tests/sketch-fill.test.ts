// SPDX-License-Identifier: Apache-2.0
// Hand-drawn fills and the two-pass outline in PowerPoint (docs/spec/editors/
// design-formatting.md, Hand-drawn fills and the two-pass outline): the drawn lines' fallback.
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createShape } from '@gladoffice/artboard/model'
import { exportPptx } from '../src/index'
import { drawnOutlineFreeform, sketchFillFreeform } from '../src/drawn'

const slideOf = async (doc: ReturnType<typeof createDocument>) =>
  strFromU8(unzipSync((await exportPptx(doc)).bytes)['ppt/slides/slide1.xml']!)

describe('hand-drawn fills in PowerPoint', () => {
  it('a sketch fill exports to PowerPoint as a freeform grouped with an unfilled shape', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Sketch' })
    doc.pages[0]!.elements.push(
      createShape({
        id: 'blob',
        shapeId: 'circle',
        x: 200,
        y: 200,
        width: 400,
        height: 300,
        fill: '#e4572e',
        fillSketch: { style: 'cross-hatch' },
        stroke: '#222222',
        strokeWidth: 3,
        strokeKind: 'hand-drawn',
        strokePasses: 2,
      }),
    )
    const xml = await slideOf(doc)
    const group = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(xml)![0]
    const shapes = group.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
    // fill pieces, the shape, its drawn outline: in that order
    expect(shapes).toHaveLength(3)
    expect(shapes[0]).toContain('<a:custGeom>')
    expect(shapes[0]).toMatch(/<a:solidFill><a:srgbClr val="E4572E"\/><\/a:solidFill>/)
    expect(shapes[1]).not.toContain('E4572E')
    expect(shapes[2]).toMatch(/<a:solidFill><a:srgbClr val="222222"\/>/)
    // one a:path per stroke
    const pieces = sketchFillFreeform(doc.pages[0]!.elements[0] as never)!
    expect(shapes[0]!.match(/<a:path /g)!.length).toBe(pieces.freeform.layers[0]!.pieces.length)
  })

  it('the two-pass outline exports both passes in its freeform', () => {
    const base = {
      id: 'card',
      shapeId: 'rect',
      width: 300,
      height: 200,
      strokeWidth: 4,
      strokeKind: 'hand-drawn' as const,
    }
    const once = drawnOutlineFreeform(createShape(base))!
    const twice = drawnOutlineFreeform(createShape({ ...base, strokePasses: 2 }))!
    expect(twice.layers[0]!.pieces.length).toBeGreaterThan(once.layers[0]!.pieces.length)
  })

  it('a picture or pattern fill wins over a hand-drawn one; no colour, no freeform', () => {
    const shape = (over: object) =>
      createShape({ id: 's', fill: '#123456', fillSketch: { style: 'hachure' }, ...over })
    expect(sketchFillFreeform(shape({}))).not.toBeNull()
    expect(
      sketchFillFreeform(shape({ fillPattern: { preset: 'pct5', fg: '#000', bg: '#fff' } })),
    ).toBeNull()
    expect(sketchFillFreeform(shape({ fill: 'transparent' }))).toBeNull()
  })
})
