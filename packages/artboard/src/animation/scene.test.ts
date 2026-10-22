// SPDX-License-Identifier: Apache-2.0
// Layered scenes (docs/spec/motion.md, 7.14): which pages part into layers under the
// depth-parallax camera, and the depths each layer takes.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ImageElement } from '../types'
import { createImage, createShape, createText } from '../utils/factory'
import { sceneDepths } from './depth'

const SIZE = { width: 1920, height: 1080 }
const photo = (id: string, x: number, y: number, w: number, h: number, more = {}) =>
  createImage({ id, x, y, width: w, height: h, src: `asset:${id}.webp`, ...more })
const words = (id: string, x: number, y: number, w: number, h: number, more = {}) =>
  createText({ id, text: 'Words', x, y, width: w, height: h, ...more })
const scene = (elements: CanvasElement[], cutouts: string[] = []) =>
  sceneDepths({ elements }, SIZE, (el: ImageElement) => cutouts.includes(el.id))

describe('layered scenes (7.14)', () => {
  it('a cut-out over a backdrop is a layered scene with the 2.5D pair', () => {
    const s = scene(
      [photo('ground', 0, 0, 1920, 1080), photo('subject', 700, 200, 500, 800)],
      ['subject'],
    )
    expect(s?.kind).toBe('cutout')
    expect(s?.depths).toEqual(
      new Map([
        ['subject', 0.5],
        ['ground', -0.6],
      ]),
    )
    // a cut-out over a still page (a texture behind it) floats nearest
    const still = scene(
      [photo('paper', 0, 0, 1920, 1080, { deco: 'texture' }), photo('subject', 700, 200, 500, 800)],
      ['subject'],
    )
    expect(still?.depths).toEqual(new Map([['subject', 1]]))
    // a cut-out over most of the page is an overlay (doodles, a trail): no scene
    expect(scene([photo('doodles', 0, 0, 1920, 1080)], ['doodles'])).toBeNull()
  })

  it('a hero picture with text over it is a scene: the backdrop far, the text and its panel near', () => {
    const s = scene([
      photo('hero', 0, 0, 1920, 1080),
      createShape({ id: 'panel', x: 100, y: 600, width: 900, height: 300 }),
      words('title', 140, 640, 800, 120, { role: 'title' }),
      words('footer', 100, 1020, 400, 30, { role: 'footer' }),
      // a band from edge to edge stays: its edges would show; its text still moves
      createShape({ id: 'band', deco: 'card', x: 0, y: 900, width: 1920, height: 100 }),
      words('label', 140, 920, 600, 60, { role: 'label' }),
      createShape({ id: 'star', deco: 'ornament', x: 1800, y: 40, width: 60, height: 60 }),
    ])
    expect(s?.kind).toBe('text')
    expect(s?.depths).toEqual(
      new Map([
        ['hero', -1],
        ['title', 0.3],
        ['panel', 0.3],
        ['label', 0.3],
      ]),
    )
  })

  it('an inset picture stays on the page plane while the backdrop slides', () => {
    const s = scene([photo('hero', 0, 0, 1920, 1080), photo('inset', 1200, 300, 500, 500)])
    expect(s?.kind).toBe('inset')
    expect(s?.depths).toEqual(
      new Map([
        ['hero', -1],
        ['inset', 0],
      ]),
    )
  })

  it('a picture beside its text is not a scene', () => {
    expect(scene([photo('half', 960, 0, 960, 1080), words('title', 100, 300, 760, 200)])).toBeNull()
    // nor is text under the picture in z-order, or a rotated backdrop
    expect(scene([words('title', 100, 300, 760, 200), photo('hero', 0, 0, 1920, 1080)])).toBeNull()
    expect(
      scene([photo('hero', 0, 0, 1920, 1080, { rotation: 4 }), words('title', 100, 300, 760, 200)]),
    ).toBeNull()
  })
})
