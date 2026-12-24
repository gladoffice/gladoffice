// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { DIAGRAM_LAYOUTS, diagramDrawing, sampleDiagram } from '../src'
import { dataModelXml, drawingShapesXml } from '../src/ooxml'

describe('diagram drawing', () => {
  it('node text loses the control characters XML cannot hold', () => {
    const diagram = {
      layout: 'basic-list' as const,
      nodes: [{ id: 'a', text: 'Soft\u000bbreak\u0001\tend\uFFFF', level: 0 }],
    }
    const xml =
      dataModelXml(diagram, 1, 'rId1') + drawingShapesXml(diagramDrawing(diagram, 600, 400), 1)
    // eslint-disable-next-line no-control-regex -- the characters XML cannot hold
    expect(xml).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]/)
    expect(xml).toContain('Softbreak\tend')
  })

  it('every layout draws inside its box with one text shape per drawn node', () => {
    for (const layout of DIAGRAM_LAYOUTS) {
      const diagram = sampleDiagram(layout, 'Step')
      const shapes = diagramDrawing(diagram, 600, 400)
      for (const s of shapes) {
        expect(s.xPx, layout).toBeGreaterThanOrEqual(-0.01)
        expect(s.yPx, layout).toBeGreaterThanOrEqual(-0.01)
        expect(s.xPx + s.wPx, layout).toBeLessThanOrEqual(600.01)
        expect(s.yPx + s.hPx, layout).toBeLessThanOrEqual(400.01)
      }
      expect(
        shapes.filter((s) => s.texts).every((s) => s.texts![0] === 'Step'),
        layout,
      ).toBe(true)
      const xml = drawingShapesXml(shapes, 1).join('')
      expect(xml.match(/<dsp:sp /g)?.length, layout).toBe(shapes.length)
    }
  })
})
