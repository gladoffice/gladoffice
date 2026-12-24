// SPDX-License-Identifier: Apache-2.0
// Design → PowerPoint (docs/spec/conversions.md, 7. Slides and Design).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportPptx, importPptx } from '@gladoffice/pptx-artboard'
import { createDocument, createPage, createShape, createText } from '../utils/factory'
import { pptxDocument } from './pptx-pages'

/** the presentation's slide size in EMU */
const slideSize = (bytes: Uint8Array) =>
  /<p:sldSz cx="(\d+)" cy="(\d+)"/
    .exec(strFromU8(unzipSync(bytes)['ppt/presentation.xml']!))
    ?.slice(1)
    .map(Number)

describe('Design → PowerPoint', () => {
  it('a design exports a PowerPoint file with one slide per page at the page size', async () => {
    const doc = createDocument({ width: 1080, height: 1350, name: 'Poster' })
    doc.kind = 'design'
    doc.pages = [createPage(), createPage(), createPage()]
    // a longer page fits the first page's size
    doc.pages[1]!.height = 2700
    doc.pages[1]!.elements.push(createShape({ x: 40, y: 2500, width: 1000, height: 160 }))
    const before = structuredClone(doc)
    const { bytes } = await exportPptx(pptxDocument(doc))
    // the document itself is not changed
    expect(doc).toEqual(before)
    const files = unzipSync(bytes)
    const slides = Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
    expect(slides).toHaveLength(3)
    const size = /<p:sldSz cx="(\d+)" cy="(\d+)"/.exec(strFromU8(files['ppt/presentation.xml']!))
    // a design px is a CSS px, 9525 EMU
    expect(size?.slice(1).map(Number)).toEqual([1080 * 9525, 1350 * 9525])
    // it comes back as a deck, whose px are 6350 EMU: the same inches, 1.5 times the px
    const back = (await importPptx(bytes)).doc
    const shape = back.pages[1]!.elements.find((e) => e.type === 'shape')!
    expect(shape.y + shape.height).toBeLessThanOrEqual(1350 * 1.5 + 0.5)
    expect(shape.height).toBeCloseTo(80 * 1.5, 0)
  })

  it('a deck whose pages share its size goes as it is', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    expect(pptxDocument(doc)).toBe(doc)
  })

  it('an A4 design exports as an A4 PowerPoint slide, 9525 EMU a px', async () => {
    const doc = { ...createDocument({ width: 794, height: 1123 }), kind: 'design' as const }
    doc.pages[0]!.elements = [
      createShape({ x: 100, y: 200, width: 300, height: 150 }),
      {
        ...createText({ text: 'Body', fontSize: 16, x: 100, y: 500, width: 400 }),
        insets: { l: 10, t: 0, r: 0, b: 0 },
      },
    ]
    const { bytes } = await exportPptx(pptxDocument(doc))
    // 8.27 × 11.69 in, A4 to the pixel
    expect(slideSize(bytes)).toEqual([794 * 9525, 1123 * 9525])
    const slide = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(slide).toContain(`<a:off x="${100 * 9525}" y="${200 * 9525}"/>`)
    expect(slide).toContain(`<a:ext cx="${300 * 9525}" cy="${150 * 9525}"/>`)
    // 16 CSS px of type is 12 pt
    expect(slide).toMatch(/sz="1200"/)
    // the text's own margins keep their inches too
    expect(slide).toContain(`lIns="${10 * 9525}"`)
    // PowerPoint keeps inches, not px: it opens as a deck at 6350 EMU a px
    const back = (await importPptx(bytes)).doc
    expect(back.kind).toBe('deck')
    expect([back.width / 144, back.height / 144].map((n) => n.toFixed(2))).toEqual([
      '8.27',
      '11.70',
    ])
  })

  // PowerPoint's slides are 1 to 56 inches a side
  it('a design too small or too large for a PowerPoint slide is scaled whole into its limits', async () => {
    const banner = { ...createDocument({ width: 728, height: 90 }), kind: 'design' as const }
    banner.guides = [{ orient: 'h', pos: 45 }]
    banner.pages[0]!.elements = [
      createText({ text: 'Sale', fontSize: 15, x: 91, y: 45, width: 300 }),
      createShape({
        ...{ x: 364, y: 45, width: 182, height: 30, stroke: '#112233', strokeWidth: 3 },
        shadow: { x: 3, y: 0, blur: 6, color: '#000000' },
        glow: { color: '#ff0000', size: 6 },
      }),
    ]
    // 0.94 in high: 16/15 of its inches, 10,160 EMU a px
    const { bytes } = await exportPptx(pptxDocument(banner))
    expect(slideSize(bytes)).toEqual([728 * 10160, 914400])
    const slide = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(slide).toMatch(/sz="1200"/)
    expect(slide).toContain(`<a:off x="${364 * 10160}" y="${45 * 10160}"/>`)
    expect(slide).toContain(`<a:ln w="${3 * 10160}"`)
    expect(slide).toContain(`blurRad="${6 * 10160}" dist="${3 * 10160}"`)
    expect(slide).toContain(`<a:glow rad="${6 * 10160}"`)
    const back = (await importPptx(bytes)).doc
    expect(back.guides).toEqual([{ orient: 'h', pos: 72 }])

    // a strip of 83 in is 56 in, and as narrow in proportion
    const strip = { ...createDocument({ width: 800, height: 8000 }), kind: 'design' as const }
    const long = await exportPptx(pptxDocument(strip))
    expect(slideSize(long.bytes)).toEqual([5.6 * 914400, 56 * 914400])
  })

  it('a deck out of the limits is scaled with its masters, layouts and comments', () => {
    const deck = { ...createDocument({ width: 720, height: 72 }), kind: 'deck' as const }
    const shape = () => createShape({ x: 36, y: 18, width: 72, height: 36 })
    deck.masters = [
      { id: 'm', name: 'Master', kind: 'master', page: { ...createPage(), elements: [shape()] } },
    ]
    const box = { role: 'title' as const, x: 36, y: 18, width: 72, height: 36, fontSize: 20 }
    deck.layouts = [{ id: 'l', name: 'Title', placeholders: [box] }]
    deck.pages[0]!.comments = [{ id: 'c', author: 'Ann', text: 'Hi', at: '', x: 36, y: 18 }]
    const twice = pptxDocument(deck)
    expect(twice).toMatchObject({ width: 1440, height: 144 })
    const placed = { x: 72, y: 36, width: 144, height: 72 }
    expect(twice.masters![0]!.page.elements[0]).toMatchObject(placed)
    expect(twice.layouts![0]!.placeholders[0]).toMatchObject({ ...placed, fontSize: 40 })
    expect(twice.pages[0]!.comments![0]).toMatchObject({ x: 72, y: 36 })
  })

  it('a deck keeps 6350 EMU a px, and its px through PowerPoint and back', async () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages[0]!.elements = [createShape({ x: 100, y: 200, width: 300, height: 150 })]
    const { bytes } = await exportPptx(pptxDocument(doc))
    expect(slideSize(bytes)).toEqual([1920 * 6350, 1080 * 6350])
    const back = (await importPptx(bytes)).doc
    expect([back.width, back.height]).toEqual([1920, 1080])
    const shape = back.pages[0]!.elements.find((e) => e.type === 'shape')!
    expect([shape.x, shape.y, shape.width, shape.height]).toEqual([100, 200, 300, 150])
  })
})
