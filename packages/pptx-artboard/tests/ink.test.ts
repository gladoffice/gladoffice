// SPDX-License-Identifier: Apache-2.0
// Ink (docs/spec/parity/slides-replacement.md, rows 101–103).
import { describe, expect, it } from 'vitest'
import { createDocument, createShape, type ShapeElement } from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

describe('ink', () => {
  it('pen and highlighter strokes round-trip through PowerPoint as freeforms the eraser still knows', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Ink' })
    const stroke = {
      shapeId: 'rect',
      ink: true,
      x: 100,
      y: 200,
      width: 400,
      height: 100,
      path: 'M0 0L50 100L100 0',
      fill: 'none',
      strokeWidth: 4,
    } as const
    doc.pages[0]!.elements.push(
      createShape({ ...stroke, name: 'Ink', stroke: '#c00000' }),
      createShape({
        ...stroke,
        y: 400,
        name: 'Highlighter',
        stroke: '#ffff00',
        strokeWidth: 24,
        opacity: 0.45,
      }),
    )
    const { bytes } = await exportPptx(doc)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as ShapeElement[]
    console.log(
      JSON.stringify(
        back.map((e) => ({
          type: e.type,
          name: e.name,
          fill: e.fill,
          path: e.path?.slice(0, 30),
          stroke: e.stroke,
          opacity: e.opacity,
          ink: e.ink,
        })),
      ),
    )
    expect(back).toHaveLength(2)
    for (const [i, el] of back.entries()) {
      expect(el.ink).toBe(true)
      expect(['none', 'transparent']).toContain(el.fill)
      expect(el.path).toBeTruthy()
      expect(el.stroke).toBe(i === 0 ? '#c00000' : '#ffff00')
    }
    expect(back[1]!.opacity).toBeCloseTo(0.45, 1)
  })
})
