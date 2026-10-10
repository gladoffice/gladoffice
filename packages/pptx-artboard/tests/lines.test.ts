// SPDX-License-Identifier: Apache-2.0
// Outline dashes (docs/spec/parity/slides-replacement.md, row 189).
import { describe, expect, it } from 'vitest'
import { createDocument, createLine, createShape, type ShapeElement } from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

describe('dash styles', () => {
  it('dash-dot outlines and lines round-trip as PowerPoint dashDot', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Lines' })
    doc.pages[0]!.elements.push(
      createShape({ stroke: '#000000', strokeWidth: 4, strokeStyle: 'dash-dot' }),
      createLine({ y: 500, strokeStyle: 'dash-dot' }),
    )
    const { bytes } = await exportPptx(doc)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements
    expect(back.map((e) => (e as { strokeStyle?: string }).strokeStyle)).toEqual([
      'dash-dot',
      'dash-dot',
    ])
  })
})

describe('shape and picture effects', () => {
  it('glow, soft edges and reflection round-trip through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Effects' })
    doc.pages[0]!.elements.push(
      createShape({
        fill: '#4472c4',
        glow: { color: '#ffc000', size: 20 },
        softEdge: 10,
        reflection: { size: 0.5, distance: 8, transparency: 0.5 },
      }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as ShapeElement
    expect(back.glow).toMatchObject({ color: '#ffc000', size: 20 })
    expect(back.softEdge).toBe(10)
    expect(back.reflection).toMatchObject({ size: 0.5, distance: 8, transparency: 0.5 })
  })
})
