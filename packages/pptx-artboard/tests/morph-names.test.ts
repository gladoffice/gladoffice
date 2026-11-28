// SPDX-License-Identifier: Apache-2.0
// Morph names on export (docs/spec/slides-stage.md, 11.6): a shape named `!!…` keeps that
// name in PowerPoint, so Morph pairs it across slides.
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument, createShape } from '@gladoffice/artboard/model'
import { exportPptx } from '../src/index'

describe('Morph names', () => {
  it("a shape's Morph name is written as its name", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Morph' })
    doc.pages[0]!.elements.push(
      createShape({ name: '!!fixed-moon', shapeId: 'circle' }),
      createShape({ name: 'Plain', x: 600 }),
    )
    const { bytes } = await exportPptx(doc)
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(xml).toMatch(/<p:cNvPr id="\d+" name="!!fixed-moon"/)
    expect(xml).not.toContain('name="Plain"')
  })
})
