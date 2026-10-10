// SPDX-License-Identifier: Apache-2.0
// PowerPoint's preset shapes (docs/spec/parity/slides-replacement.md, row 83): every one
// the library offers saves as its own `a:prstGeom` and opens as itself.
import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import {
  ADJUSTABLE,
  createDocument,
  createShape,
  SHAPES,
  shapeGeometry,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { presetPolygon } from '@gladoffice/pptx-render/preset-geometry'
import { exportPptx, importPptx } from '../src/index'

const presets = SHAPES.filter((s) => s.preset)

describe('preset shapes', () => {
  it('every library preset round-trips as itself, not as a freeform', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Presets' })
    doc.pages[0]!.elements.push(
      ...presets.map((s, i) =>
        createShape({
          shapeId: s.id,
          x: (i % 16) * 110 + 20,
          y: Math.floor(i / 16) * 90 + 20,
          width: 100,
          height: 70,
          ...(s.outline ? {} : { stroke: '#203040', strokeWidth: 2 }),
        }),
      ),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const slide = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(slide).not.toContain('<a:custGeom>')
    for (const s of presets) expect(slide).toContain(`<a:prstGeom prst="${s.preset}">`)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as ShapeElement[]
    expect(back.map((e) => e.shapeId)).toEqual(presets.map((s) => s.id))
    expect(back.filter((e) => e.path).map((e) => e.shapeId)).toEqual([])
    // the adjustments come back as the preset's defaults
    for (const e of back) {
      const defaults = ADJUSTABLE[e.shapeId]?.defaults
      if (defaults) expect(e.adjust, e.shapeId).toEqual(defaults)
    }
  })

  it('a preset keeps its yellow-handle values through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Adjusted' })
    doc.pages[0]!.elements.push(
      createShape({ shapeId: 'prst:cube', adjust: { adj: 40000 } }),
      createShape({ shapeId: 'prst:blockArc', adjust: { adj1: 10800000, adj2: 0, adj3: 10000 } }),
    )
    const back = (await importPptx((await exportPptx(doc)).bytes)).doc.pages[0]!
      .elements as ShapeElement[]
    expect(back.map((e) => [e.shapeId, e.adjust, e.path])).toEqual([
      ['prst:cube', { adj: 40000 }, undefined],
      ['prst:blockArc', { adj1: 10800000, adj2: 0, adj3: 10000 }, undefined],
    ])
  })

  it('draws the polygon presets where the slide renderer does', () => {
    // presets both draw as straight-edged polygons from the same formulas
    const polygons = [
      'snip1Rect',
      'snip2SameRect',
      'snip2DiagRect',
      'homePlate',
      'upArrow',
      'downArrow',
      'leftRightArrow',
      'upDownArrow',
      'quadArrow',
      'notchedRightArrow',
      'plus',
      'star4',
      'star8',
      'flowChartPreparation',
      'flowChartManualInput',
      'flowChartManualOperation',
      'flowChartMerge',
      'flowChartExtract',
      'flowChartOffpageConnector',
    ]
    for (const preset of polygons)
      for (const [w, h] of [
        [200, 100],
        [80, 160],
      ]) {
        const ours = shapeGeometry({ shapeId: `prst:${preset}`, width: w!, height: h! })
          .d.match(/-?\d+(\.\d+)?/g)!
          .map(Number)
        const points = new Set<string>()
        for (let i = 0; i < ours.length; i += 2)
          points.add(
            `${Math.round((ours[i]! * w!) / 100)},${Math.round((ours[i + 1]! * h!) / 100)}`,
          )
        const theirs = presetPolygon(preset, w!, h!)
        expect(theirs, preset).not.toBeNull()
        const missing: string[] = []
        for (let i = 0; i < theirs!.length; i += 2) {
          const p = `${Math.round(theirs![i]!)},${Math.round(theirs![i + 1]!)}`
          if (!points.has(p)) missing.push(p)
        }
        expect(missing, `${preset} ${w}×${h}`).toEqual([])
      }
  })
})
