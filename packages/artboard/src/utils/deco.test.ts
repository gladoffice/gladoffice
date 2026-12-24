// SPDX-License-Identifier: Apache-2.0
// Decoration kinds for imports and older documents (docs/spec/template-semantics.md,
// Decoration inference): only the confident ones, and never over a role or a kind.
import { describe, expect, it } from 'vitest'
import { fillDeco } from './deco'
import { createDocument, createImage, createLine, createShape, createText } from './factory'
import { restId, sampleId } from './sample'

describe('decoration kinds on opening', () => {
  it('an import gets only confident decoration kinds and keeps its own', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const ground = createShape({ x: 0, y: 0, width: 1000, height: 800, fill: '#f4efe6' })
    const rule = createLine({ x: 100, y: 300, width: 800, height: 4 })
    const title = createText({ x: 100, y: 100, width: 800, height: 120, text: 'Quarterly review' })
    const photo = createImage({
      x: 500,
      y: 400,
      width: 400,
      height: 300,
      src: 'data:image/png;base64,',
    })
    const own = createShape({ x: 100, y: 600, width: 200, height: 100, deco: 'card' })
    const titled = createShape({ x: 0, y: 700, width: 1000, height: 20, role: 'icon' })
    const ink = createShape({
      x: 100,
      y: 500,
      width: 200,
      height: 60,
      path: 'M0 50 L100 40',
      ink: true,
    })
    doc.pages[0]!.elements = [ground, rule, title, photo, own, titled, ink]
    expect(fillDeco(doc)).toBe(2)
    expect(ground.deco).toBe('ground')
    expect(rule.deco).toBe('divider')
    // content, an unsure picture, a role, the user's ink and an authored kind stay as they are
    expect(title.deco).toBeUndefined()
    expect(photo.deco).toBeUndefined()
    expect(own.deco).toBe('card')
    expect(titled.deco).toBeUndefined()
    expect(ink.deco).toBeUndefined()
    // a second opening adds nothing
    expect(fillDeco(doc)).toBe(0)
  })

  it('a page with prints gets nothing', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const [page] = doc.pages
    const rule = () => createLine({ x: 100, y: 300, width: 800, height: 4 })
    const sample = { ...rule(), id: sampleId(rule()) }
    doc.pages = [
      { ...page!, elements: [rule()] },
      { ...page!, id: sampleId(page!), elements: [rule()] },
      { ...page!, id: restId(page!.id, page!), elements: [rule()] },
      { ...page!, elements: [rule(), sample] },
    ]
    expect(fillDeco(doc)).toBe(1)
    expect(doc.pages[0]!.elements[0]!.deco).toBe('divider')
  })

  it('an imported chart line drawn in segments is a drawing', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    // two slanted segments, the first ending where the second starts
    const a = createLine({ x: 150, y: 398, width: 100, height: 4, rotation: 30 })
    const b = createLine({
      x: 150 + 50 * Math.sqrt(3),
      y: 398,
      width: 100,
      height: 4,
      rotation: -30,
    })
    doc.pages[0]!.elements = [a, b]
    expect(fillDeco(doc)).toBe(2)
    expect([a.deco, b.deco]).toEqual(['drawing', 'drawing'])
  })
})
