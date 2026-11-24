// SPDX-License-Identifier: Apache-2.0
// Accents on accents and shader backgrounds under a colour option (docs/spec/stylepick.md 5.8.5).
import type {
  ArtboardDocument,
  CanvasElement,
  ShapeElement,
  TextElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { contrast } from '../src/core/color'
import type { ColourValues } from '../src/items/colour'
import { applyItems } from '../src/engine/items'
import { optionValues } from '../src/engine/resolve'
import { rolesOf } from '../src/engine/scheme'

const box = { rotation: 0, opacity: 1 }
const shape = (
  id: string,
  deco: ShapeElement['deco'],
  fill: string,
  [x, y, width, height]: number[],
  more: Partial<ShapeElement> = {},
): ShapeElement =>
  ({
    id,
    type: 'shape',
    deco,
    shapeId: 'rect',
    x,
    y,
    width,
    height,
    ...box,
    fill,
    strokeWidth: 0,
    ...more,
  }) as ShapeElement
const text = (
  id: string,
  role: TextElement['role'],
  color: string,
  [x, y]: number[],
): TextElement =>
  ({
    id,
    type: 'text',
    role,
    x,
    y,
    width: 400,
    height: 60,
    ...box,
    text: 'Find your own pace',
    fontFamily: 'A',
    fontSize: 40,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    color,
  }) as TextElement
const docOf = (background: string, elements: CanvasElement[]): ArtboardDocument =>
  ({
    schema: 4,
    id: 'd',
    name: 'd',
    width: 1000,
    height: 1400,
    pages: [{ id: 'p', background, elements }],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as ArtboardDocument
const OPTIONS = ['matcha-latte', 'rococo', 'melancholy', 'sepia', 'spring-blossom', 'autumn-forest']
const colour = (id: string) => ({
  colour: { id, values: optionValues<ColourValues>('colour', id)! },
})
const find = (d: ArtboardDocument, id: string) => d.pages[0]!.elements.find((e) => e.id === id)!
const shapeOf = (d: ArtboardDocument, id: string) => find(d, id) as ShapeElement
const textOf = (d: ArtboardDocument, id: string) => find(d, id) as TextElement

describe('accent on accent', () => {
  // a poster's sky panel with two mountains and a sun drawn as accents (Cape Town trail poster)
  const poster = () =>
    docOf('#783f32', [
      shape('sky', 'accent', '#fff0d8', [0, 0, 1000, 700]),
      shape('far', 'accent', '#783f32', [200, 200, 400, 400]),
      shape('near', 'accent', '#edba73', [380, 300, 320, 330]),
      shape('sun', 'accent', '#cfd0ac', [620, 120, 100, 100]),
      text('title', 'title', '#fff0d8', [60, 800]),
    ])

  it('an accent on an accent of another colour stays apart from it', () => {
    for (const id of OPTIONS) {
      const out = applyItems(poster(), colour(id)).doc
      const fill = (el: string) => shapeOf(out, el).fill as string
      for (const [top, under] of [
        ['far', 'sky'],
        ['near', 'far'],
        ['near', 'sky'],
        ['sun', 'sky'],
      ] as const) {
        const ratio = contrast(fill(top), fill(under))
        expect(ratio, `${id}: ${top} on ${under}`).toBeGreaterThan(1.5)
      }
    }
  })

  it('an accent on an accent of the same colour takes its colour', () => {
    const doc = docOf('#ffffff', [
      shape('band', 'accent', '#aa3322', [0, 0, 1000, 300]),
      shape('chip', 'accent', '#aa3322', [100, 100, 100, 50]),
    ])
    const out = applyItems(doc, colour('rococo')).doc
    expect(shapeOf(out, 'chip').fill).toBe(shapeOf(out, 'band').fill)
  })

  it('text on a shifted accent reads on its colour', () => {
    const doc = docOf('#ffffff', [
      shape('band', 'accent', '#ffeecc', [0, 0, 1000, 400]),
      shape('badge', 'accent', '#223344', [100, 100, 500, 200]),
      text('label', 'body', '#ffffff', [150, 150]),
    ])
    for (const id of OPTIONS) {
      const out = applyItems(doc, colour(id)).doc
      const ratio = contrast(textOf(out, 'label').color, shapeOf(out, 'badge').fill as string)
      expect(ratio, id).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('shader backgrounds', () => {
  // the Forward poster: a full-page ground with a caustics loop in the template's palette
  const poster = () =>
    docOf('#d84332', [
      shape('ground', 'ground', '#d84332', [0, 0, 1000, 1400], {
        animations: [
          {
            effect: 'shader-bg',
            duration: 20000,
            delay: 0,
            trigger: 'loop',
            order: 12,
            params: {
              preset: 'caustics',
              colors: '#d84332,#f4e8d0,#542b32,#e9a66e',
              intensity: 0.5,
            },
          },
        ],
      } as Partial<ShapeElement>),
      text('subtitle', 'subtitle', '#f4e8d0', [60, 300]),
      shape('base', 'card', '#542b32', [0, 1000, 1000, 400]),
      text('time', 'time', '#e9a66e', [60, 1100]),
    ])

  it('a shader background takes the colours of its fill', () => {
    for (const id of OPTIONS) {
      const out = applyItems(poster(), colour(id)).doc
      const ground = shapeOf(out, 'ground')
      const a = ground.animations![0]!
      expect(a.params).toMatchObject({ preset: 'caustics', intensity: 0.5 })
      const roles = rolesOf(optionValues<ColourValues>('colour', id)!, 'light')
      // the fill's own colour becomes the new fill, every other one the fill's pair
      expect(String(a.params!.colors).split(','), id).toEqual([
        ground.fill,
        roles.surface,
        roles.surface,
        roles.surface,
      ])
      // so the subtitle reads on every colour the shader draws
      for (const c of String(a.params!.colors).split(','))
        expect(contrast(textOf(out, 'subtitle').color, c), `${id} on ${c}`).toBeGreaterThanOrEqual(
          3,
        )
    }
  })
})

describe('text on a photo', () => {
  it('a text reaching well past the photo onto the ground reads on the ground', () => {
    // the Forward poster: a wide title box whose centre is just on the photo at the right
    const photo = {
      id: 'photo',
      type: 'image',
      role: 'picture',
      x: 490,
      y: 0,
      width: 510,
      height: 900,
      ...box,
      src: 'asset:x.webp',
    } as unknown as CanvasElement
    const title = { ...text('title', 'title', '#f4e8d0', [50, 80]), width: 900, fontSize: 120 }
    const doc = docOf('#d84332', [
      shape('ground', 'ground', '#d84332', [0, 0, 1000, 1400]),
      photo,
      title,
    ])
    for (const id of OPTIONS) {
      const out = applyItems(doc, colour(id)).doc
      const ground = shapeOf(out, 'ground').fill as string
      expect(contrast(textOf(out, 'title').color, ground), id).toBeGreaterThanOrEqual(3)
    }
  })
})
