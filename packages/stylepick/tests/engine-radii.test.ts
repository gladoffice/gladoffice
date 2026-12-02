// SPDX-License-Identifier: Apache-2.0
// Per-element radius (docs/spec/stylepick.md 4.2 and 5.8.5, Button and badge plates).
import type {
  ArtboardDocument,
  CanvasElement,
  GroupElement,
  ImageElement,
  ShapeElement,
  TextElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { applyStyle } from '../src/engine/apply'
import { plateKind } from '@gladoffice/artboard/agent/plates'
import { applyItems } from '../src/engine/items'
import { resolveStyle, type ResolvedStyle } from '../src/engine/resolve'
import type { ShapeValues } from '../src/items/types'

const base = resolveStyle('bauhaus', { shapes: 'crisp', texture: 'none' })
const withShapes = (shapes: ShapeValues): ResolvedStyle => ({
  ...base,
  values: { ...base.values, shapes },
})

const common = { rotation: 0, opacity: 1, x: 0, y: 0 }
const plate = (id: string, more: Partial<ShapeElement> = {}): ShapeElement =>
  ({
    ...common,
    id,
    type: 'shape',
    shapeId: 'pill',
    deco: 'accent',
    width: 200,
    height: 48,
    fill: '#123456',
    strokeWidth: 0,
    ...more,
  }) as ShapeElement
const text = (id: string, role: string): TextElement =>
  ({
    ...common,
    id,
    type: 'text',
    role,
    text: 'Go',
    x: 20,
    y: 12,
    width: 160,
    height: 24,
    fontFamily: 'Inter',
    fontSize: 16,
    fontWeight: 400,
    color: '#ffffff',
  }) as TextElement
const group = (id: string, children: CanvasElement[]): GroupElement =>
  ({
    ...common,
    id,
    type: 'group',
    x: 100,
    y: 100,
    width: 200,
    height: 48,
    children,
  }) as GroupElement
const card = (): ShapeElement =>
  plate('card', { deco: 'card', shapeId: 'rect', x: 400, y: 300, width: 400, height: 300 })
const picture = (): ImageElement =>
  ({
    ...common,
    id: 'pic',
    type: 'image',
    role: 'picture',
    x: 400,
    y: 650,
    width: 300,
    height: 200,
    src: 'data:image/png;base64,AAAA',
    naturalAspect: 1.5,
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
    flipH: false,
    flipV: false,
  }) as ImageElement

const docWith = (elements: CanvasElement[]): ArtboardDocument =>
  ({
    schema: 6,
    id: 'd',
    name: 'Radii',
    width: 1200,
    height: 1000,
    kind: 'site',
    pages: [{ id: 'p', background: '#ffffff', elements }],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as ArtboardDocument

const all = (doc: ArtboardDocument): Map<string, CanvasElement> => {
  const out = new Map<string, CanvasElement>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      out.set(el.id, el)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(doc.pages[0]!.elements)
  return out
}
const SQUARE_CARDS_PILL_BUTTONS: ShapeValues = {
  radius: 0.1,
  mask: 'none',
  radii: { card: 0, button: 0.5, badge: 0.25, image: 0.05 },
}

describe('per-element radius', () => {
  it('a card takes radii.card over radius', () => {
    const els = all(applyStyle(docWith([card()]), withShapes(SQUARE_CARDS_PILL_BUTTONS)).doc)
    const c = els.get('card') as ShapeElement
    expect(c.shapeId).toBe('rect')
    expect(c.adjust).toBeUndefined()
    const round = all(applyStyle(docWith([card()]), withShapes({ radius: 0.1, mask: 'none' })).doc)
    expect((round.get('card') as ShapeElement).adjust).toEqual({ adj: 10000 })
  })

  it('a picture takes radii.image over radius', () => {
    const els = all(applyStyle(docWith([picture()]), withShapes(SQUARE_CARDS_PILL_BUTTONS)).doc)
    expect((els.get('pic') as ImageElement).radius).toBe(10)
  })

  it('a button plate takes radii.button and a badge plate radii.badge', () => {
    const doc = docWith([
      group('btn', [plate('btn-plate', { shapeId: 'rect' }), text('btn-label', 'cta')]),
      group('chip', [plate('chip-plate', { shapeId: 'rect' }), text('chip-label', 'tag')]),
    ])
    const els = all(applyStyle(doc, withShapes(SQUARE_CARDS_PILL_BUTTONS)).doc)
    expect(els.get('btn-plate')).toMatchObject({ shapeId: 'rounded-rect', adjust: { adj: 50000 } })
    expect(els.get('chip-plate')).toMatchObject({ shapeId: 'rounded-rect', adjust: { adj: 25000 } })
    // Swiss: a pill button turns square
    const square = all(
      applyStyle(
        docWith([group('btn', [plate('btn-plate'), text('btn-label', 'cta')])]),
        withShapes({ radius: 0, mask: 'none', radii: { button: 0 } }),
      ).doc,
    )
    expect(square.get('btn-plate')).toMatchObject({ shapeId: 'rect' })
    expect((square.get('btn-plate') as ShapeElement).adjust).toBeUndefined()
  })

  it('a plate without radii keeps the template corners', () => {
    const doc = docWith([
      group('btn', [plate('btn-plate'), text('btn-label', 'cta')]),
      group('chip', [
        plate('chip-plate', { deco: 'card', shapeId: 'rounded-rect', adjust: { adj: 12000 } }),
        text('chip-label', 'tag'),
      ]),
      // a small shape in the button is no plate
      group('btn2', [
        plate('dot', { shapeId: 'rect', width: 10, height: 10 }),
        text('btn2-label', 'cta'),
      ]),
    ])
    for (const shapes of [
      { radius: 0, mask: 'none' },
      { radius: 0.08, mask: 'rounded-rect' },
      { radius: 0, mask: 'blob-1' },
    ] as ShapeValues[]) {
      const els = all(applyStyle(doc, withShapes(shapes)).doc)
      expect(els.get('btn-plate')).toMatchObject({
        shapeId: 'pill',
        plateCorners: { shapeId: 'pill' },
      })
      expect((els.get('btn-plate') as ShapeElement).adjust).toBeUndefined()
      // a card plate's own card corners give way to the template's
      expect(els.get('chip-plate')).toMatchObject({
        shapeId: 'rounded-rect',
        adjust: { adj: 12000 },
        plateCorners: { shapeId: 'rounded-rect', adj: 12000 },
      })
      expect(els.get('dot')).not.toHaveProperty('plateCorners')
    }
  })

  it('a card holding a cta link is no button', () => {
    const big = { ...common, type: 'group', x: 0, y: 0, width: 600, height: 400 } as const
    const doc = docWith([
      // a card: tall beside its link
      {
        ...big,
        id: 'card-a',
        children: [plate('card-a-ground', { width: 600, height: 400 }), text('card-a-cta', 'cta')],
      } as GroupElement,
      // a booking panel: its cta among other texts
      group('card-b', [
        plate('card-b-ground'),
        text('card-b-title', 'heading'),
        text('card-b-cta', 'cta'),
      ]),
    ])
    const els = all(applyStyle(doc, withShapes(SQUARE_CARDS_PILL_BUTTONS)).doc)
    expect(els.get('card-a-ground')).toMatchObject({ shapeId: 'pill' })
    expect(els.get('card-b-ground')).toMatchObject({ shapeId: 'pill' })
    expect(els.get('card-a-ground')).not.toHaveProperty('plateCorners')
  })

  // the shapes of real buttons and bars (stylepick.md 5.8.5, the template scan)
  const sized = (width: number, height: number, label: number): GroupElement => ({
    ...group('g', [
      plate('g-plate', { width, height }),
      { ...text('g-label', 'cta'), width: width - 40, height: label },
    ]),
    width,
    height,
  })

  it('a button up to four label boxes and 96 px tall is a button', () => {
    for (const [w, h, label] of [
      [365, 60, 19], // website-hamburg-spielpunkt-coop-afternoon-g31140
      [468, 78, 22], // website-jaipur-little-table-play-g4491
      [330, 62, 19], // mobile-app-rio-afterglow-g30384
      [340, 57, 18], // mobile-app-bali-field-kit-g4213
      [620, 96, 44], // a slide's large button
    ] as const)
      expect(plateKind(sized(w, h, label)), `${w}x${h}`).toBe('button')
  })

  it('a bar over 96 px or four label boxes is no button', () => {
    for (const [w, h, label] of [
      [1000, 100, 22], // a full-width web bar over the cap
      [800, 100, 50], // over the cap though only two label boxes tall
      [1240, 96, 22], // within the cap, over four label boxes
    ] as const)
      expect(plateKind(sized(w, h, label)), `${w}x${h}`).toBeNull()
  })

  it('round trip: a square option then another equals the other directly', () => {
    const doc = docWith([group('btn', [plate('btn-plate'), text('btn-label', 'cta')])])
    const square = { id: 'square', values: { radius: 0, mask: 'none', radii: { button: 0 } } }
    const b = { id: 'b', values: { radius: 0.08, mask: 'rounded-rect' } as ShapeValues }
    const direct = applyItems(doc, { shapes: b }).doc
    const over = applyItems(applyItems(doc, { shapes: square }).doc, { shapes: b }).doc
    expect(over).toEqual(direct)
    expect(all(over).get('btn-plate')).toMatchObject({ shapeId: 'pill' })
  })

  it('a plate keeps corners set by hand, remembers them as drawn, and must lie over the group', () => {
    // hand-set corners (`adjust` in custom): no style changes the shape or its corners
    const hand = plate('btn-plate', {
      shapeId: 'rounded-rect',
      adjust: { adj: 25000 },
      custom: ['adjust'],
    })
    const square = { radius: 0, mask: 'none', radii: { button: 0 } } as ShapeValues
    for (const shapes of [square, { radius: 0, mask: 'none' } as ShapeValues]) {
      const els = all(
        applyStyle(docWith([group('btn', [hand, text('btn-label', 'cta')])]), withShapes(shapes))
          .doc,
      )
      expect(els.get('btn-plate')).toMatchObject({
        shapeId: 'rounded-rect',
        adjust: { adj: 25000 },
      })
    }
    // a card's hand-set corners stay too
    const handCard = plate('card', {
      deco: 'card',
      shapeId: 'rounded-rect',
      adjust: { adj: 8000 },
      custom: ['adjust'],
      width: 400,
      height: 300,
    })
    const cardEls = all(applyStyle(docWith([handCard]), withShapes(square)).doc)
    expect(cardEls.get('card')).toMatchObject({ shapeId: 'rounded-rect', adjust: { adj: 8000 } })
    // an adj over 50000 draws as the pill: remembered as 50000, which the .glad reader keeps
    const over = all(
      applyStyle(
        docWith([
          group('btn', [
            plate('btn-plate', { shapeId: 'rounded-rect', adjust: { adj: 60000 } }),
            text('btn-label', 'cta'),
          ]),
        ]),
        withShapes(square),
      ).doc,
    )
    expect(over.get('btn-plate')).toMatchObject({
      plateCorners: { shapeId: 'rounded-rect', adj: 50000 },
    })
    // a plate as large as the group but offset 120 px covers 40 % of it: no plate
    const offset = all(
      applyStyle(
        docWith([group('btn', [plate('btn-plate', { x: 120 }), text('btn-label', 'cta')])]),
        withShapes(square),
      ).doc,
    )
    expect(offset.get('btn-plate')).toMatchObject({ shapeId: 'pill' })
    expect(offset.get('btn-plate')).not.toHaveProperty('plateCorners')
  })

  it("applyItems with shapes writes the plate's corners and nothing else", () => {
    const doc = docWith([
      group('btn', [plate('btn-plate', { shapeId: 'rect' }), text('btn-label', 'cta')]),
    ])
    const { doc: out } = applyItems(doc, {
      shapes: { id: 'x', values: SQUARE_CARDS_PILL_BUTTONS },
    })
    const p = all(out).get('btn-plate') as ShapeElement
    expect(p).toMatchObject({ shapeId: 'rounded-rect', adjust: { adj: 50000 } })
    // colour was not chosen: the plate keeps its fill
    expect(p.fill).toBe('#123456')
  })
})
