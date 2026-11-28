// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ShapeElement } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { withFlyThroughPptx } from '../pptx'

function deck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage(), createPage()]
  const [a, b, c] = doc.pages.map((p) => p.id) as [string, string, string]
  doc.pages[1]!.transition = { effect: 'fade', duration: 500 }
  doc.pages[0]!.elements = [createText({ text: 'Title' })]
  doc.flyThrough = {
    kind: 'fixed',
    backdrop: '#102030',
    stops: { [c]: { duration: 2400 } },
    objects: [
      {
        element: {
          ...createShape({ fill: '#ffffff' }),
          id: 'moon',
          x: 0,
          y: 100,
          width: 200,
          height: 200,
        },
        states: { [a]: { x: 0 }, [c]: { x: 400, fill: '#000000', opacity: 0.5 } },
      },
    ],
  }
  void b
  return doc
}

describe('the fixed camera in PowerPoint', () => {
  it("a fixed camera deck exports to pptx with each object at its slide's state, named for Morph", async () => {
    const out = await withFlyThroughPptx(deck())
    expect(out.flyThrough).toBeUndefined()
    const moons = out.pages.map((p) => p.elements[0] as ShapeElement)
    expect(moons.map((m) => m.name)).toEqual(['!!fixed-moon', '!!fixed-moon', '!!fixed-moon'])
    expect(moons.map((m) => m.x)).toEqual([0, 200, 400])
    expect(moons.map((m) => m.opacity)).toEqual([1, 0.75, 0.5])
    // the stop in between mixes the two colours
    expect(moons.map((m) => m.fill)).toEqual(['#ffffff', '#808080', '#000000'])
    // each copy has an id of its own; the slide's own elements stay in front
    expect(new Set(moons.map((m) => m.id)).size).toBe(3)
    expect(out.pages[0]!.elements[1]!.type).toBe('text')
    expect(out.pages.map((p) => p.background)).toEqual(['#102030', '#102030', '#102030'])
    expect(out.pages.map((p) => p.transition)).toEqual([
      undefined,
      { effect: 'morph', duration: 1500 },
      { effect: 'morph', duration: 2400 },
    ])
  })
})
