// SPDX-License-Identifier: Apache-2.0
// Outline dashes (docs/spec/parity/slides-replacement.md, row 189).
import { describe, expect, it } from 'vitest'
import { createDocument, createLine, createShape } from '@gladoffice/artboard/model'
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
