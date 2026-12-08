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

  it('a dense dot fill over the point budget keeps every dot', () => {
    const el = createShape({
      id: 'dotty',
      shapeId: 'rect',
      width: 400,
      height: 400,
      fill: '#335577',
      fillSketch: { style: 'dots', angle: 0, gap: 8, width: 1.5, roughness: 0 },
    })
    const f = sketchFillFreeform(el)!
    const dots = f.freeform.layers[0]!.pieces
    expect(dots).toHaveLength(2500)
    // each dot is still a ring with an inside (simplified, never a line)
    for (const piece of dots) expect(piece[0]!.length).toBeGreaterThanOrEqual(8)
  })

  it('a translucent rgb() ink keeps its colour and alpha in PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Ink' })
    doc.pages[0]!.elements.push(
      createShape({
        id: 'pink',
        width: 200,
        height: 100,
        fill: 'rgba(255, 0, 0, 0.5)',
        fillSketch: { style: 'hachure' },
      }),
    )
    const xml = await slideOf(doc)
    const fills = /<p:grpSp>[\s\S]*?<p:sp>([\s\S]*?)<\/p:sp>/.exec(xml)![1]!
    expect(fills).toMatch(/<a:srgbClr val="FF0000"><a:alpha val="50196"\/><\/a:srgbClr>/)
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
