// SPDX-License-Identifier: Apache-2.0
// Design → PowerPoint (docs/spec/conversions.md, 7. Slides and Design).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import { createDocument, createPage, createShape } from '../utils/factory'
import { slidesOfOneSize } from './pptx-pages'

describe('Design → PowerPoint', () => {
  it('a design exports a PowerPoint file with one slide per page at the page size', async () => {
    const doc = createDocument({ width: 1080, height: 1350, name: 'Poster' })
    doc.kind = 'design'
    doc.pages = [createPage(), createPage(), createPage()]
    // a longer page fits the first page's size
    doc.pages[1]!.height = 2700
    doc.pages[1]!.elements.push(createShape({ x: 40, y: 2500, width: 1000, height: 160 }))
    const before = structuredClone(doc)
    const { bytes } = await exportPptx(slidesOfOneSize(doc))
    // the document itself is not changed
    expect(doc).toEqual(before)
    const files = unzipSync(bytes)
    const slides = Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    expect(slides).toHaveLength(3)
    const size = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(strFromU8(files['ppt/presentation.xml']!))
    // a page px is 6350 EMU
    expect(size?.slice(1).map(Number)).toEqual([1080 * 6350, 1350 * 6350])
    const back = (await importPptx(bytes)).doc
    const shape = back.pages[1]!.elements.find((e) => e.type === 'shape')!
    expect(shape.y + shape.height).toBeLessThanOrEqual(1350.5)
    expect(shape.height).toBeCloseTo(80, 0)
  })

  it('a document whose pages share its size goes as it is', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    expect(slidesOfOneSize(doc)).toBe(doc)
  })
})
