// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  createDiagram,
  DIAGRAM_LAYOUTS,
  diagramDrawing,
  OFFICE_PALETTE,
  sampleDiagram,
  themePalette,
  type DiagramLayout,
} from '../src'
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

  it('right-to-left texts are right-to-left paragraphs, and a list hangs from the right', () => {
    const d = createDiagram('vertical-bullet-list', ['عنوان', 'سطر?', 'Latin'], [0, 1, 1])
    const shapes = diagramDrawing(d, 600, 400).filter((s) => s.texts)
    expect(shapes.map((s) => [s.align, s.paras?.[0]?.rtl])).toEqual([
      ['center', true],
      ['right', true],
      ['right', undefined],
    ])
    const xml = drawingShapesXml(shapes, 1)
    expect(xml[1]).toContain('<a:pPr algn="r" rtl="1"/>')
    expect(xml[2]).toContain('<a:pPr algn="r"/>')
  })

  it('each paragraph of a node has the direction of its own letters in the file', () => {
    // a number has none of its own: the text's
    const d = createDiagram('basic-list', ['خطة\nReady?\n2026'])
    const said = (xml: string, text: string) =>
      new RegExp(`<a:pPr([^>]*)/>(?:(?!</a:p>).)*<a:t>${text}`).exec(xml)?.[1]?.includes('rtl="1"')
    for (const xml of [
      dataModelXml(d, 1, 'rId1'),
      drawingShapesXml(diagramDrawing(d, 600, 400), 1).join(''),
    ])
      expect(['خطة', 'Ready', '2026'].map((text) => !!said(xml, text))).toEqual([true, false, true])
  })

  it('a mind map and a flowchart take the theme’s colours, the other layouts Office’s', () => {
    const palette = themePalette({ accent1: '156082', dk1: '101010', lt1: 'FFFFFF' })
    const fills = (layout: DiagramLayout) =>
      diagramDrawing(sampleDiagram(layout, 'A'), 600, 400, palette).map((s) => s.fillHex)
    expect(fills('flowchart-down')).toContain('156082')
    expect(fills('flowchart-down')).not.toContain('4472C4')
    expect(fills('basic-list')).toContain('4472C4')
    expect(themePalette(null)).toEqual(OFFICE_PALETTE)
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
