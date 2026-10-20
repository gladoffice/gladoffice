// SPDX-License-Identifier: Apache-2.0
import type {
  ArtboardDocument,
  CanvasElement,
  ImageElement,
  Page,
  ShapeElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { resolveStyle, type ResolvedStyle } from '../src/engine/resolve'
import { swapOrnament } from '../src/engine/ornaments'
import { rolesOf } from '../src/engine/scheme'
import type { WriteCtx } from '../src/engine/text'
import type { OrnamentValues } from '../src/items/ornaments'

const base = resolveStyle('bauhaus')
const roles = rolesOf(base.values.colour, 'light')
const doc = { width: 1000, height: 600 } as ArtboardDocument
const page = { id: 'p', background: '#fff', elements: [] } as unknown as Page
const withPieces = (pieces: OrnamentValues['pieces']): ResolvedStyle => ({
  ...base,
  values: { ...base.values, ornaments: { pieces } },
})
const ctx = (s: ResolvedStyle): WriteCtx => ({
  roles,
  style: s,
  page,
  skip: (el, p) => !!el.custom?.includes(p),
  lineScale: 1,
})
const orn = (kind: string, more = {}): CanvasElement =>
  ({
    id: 'o1',
    type: 'shape',
    shapeId: 'star-5',
    x: 100,
    y: 50,
    width: 80,
    height: 40,
    rotation: 15,
    opacity: 0.8,
    fill: '#000',
    strokeWidth: 2,
    stroke: '#fff',
    deco: 'ornament',
    ornamentKind: kind,
    name: 'Leaf',
    ...more,
  }) as unknown as CanvasElement
const svgPiece = (w: number, h: number) => ({
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="5" height="5"><path d="M0 0H${w}" stroke="var(--role-primary)" fill="var(--role-accent)"/></svg>`,
  aspect: w / h,
})
const decoded = (el: CanvasElement) => decodeURIComponent((el as ImageElement).src.split(',')[1]!)

describe('ornaments', () => {
  it('become a shape piece stretched to the box', () => {
    const el = swapOrnament(
      orn('sticker'),
      doc,
      ctx(withPieces({ sticker: { shape: 'heart', role: 'accent' } })),
    )
    expect(el).toEqual({
      id: 'o1',
      type: 'shape',
      shapeId: 'heart',
      fill: roles.accent,
      strokeWidth: 0,
      x: 100,
      y: 50,
      width: 80,
      height: 40,
      rotation: 15,
      opacity: 0.8,
      deco: 'ornament',
      ornamentKind: 'sticker',
      name: 'Leaf',
    })
  })

  it('become an SVG image in the role colours, sized to the box', () => {
    const el = swapOrnament(
      orn('divider'),
      doc,
      ctx(withPieces({ divider: svgPiece(120, 10) })),
    ) as ImageElement
    expect(el.type).toBe('image')
    expect(el.src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    const svg = decoded(el)
    expect(svg).toContain(`stroke="${roles.primary}"`)
    expect(svg).toContain(`fill="${roles.accent}"`)
    expect(svg).not.toContain('var(')
    expect(svg).toMatch(/<svg[^>]* width="80" height="40"/)
    expect(svg).not.toMatch(/width="5"/)
    expect([el.x, el.y, el.width, el.height, el.rotation, el.naturalAspect]).toEqual([
      100, 50, 80, 40, 15, 2,
    ])
    expect([el.cropX, el.cropY, el.cropScale, el.radius]).toEqual([0.5, 0.5, 1, 0])
  })

  it('tile an edge along the long side, turned when the box stands', () => {
    const lying = decoded(
      swapOrnament(
        orn('edge', { width: 400, height: 20 }),
        doc,
        ctx(withPieces({ edge: svgPiece(120, 10) })),
      ),
    )
    // 400 / 240 → two pieces, each a <use> of one 240 × 20 piece
    expect(lying.match(/<use href="#edge"/g)).toHaveLength(2)
    expect(lying).toMatch(/<g id="edge"><svg[^>]* width="240" height="20"/)
    expect(lying).not.toContain('rotate(')
    const standing = decoded(
      swapOrnament(
        orn('edge', { width: 20, height: 400 }),
        doc,
        ctx(withPieces({ edge: svgPiece(120, 10) })),
      ),
    )
    expect(standing).toMatch(/<use href="#edge" y="240"\/>/)
    expect(standing).toContain('rotate(90)')
  })

  it('stretch a frame', () => {
    const svg = decoded(
      swapOrnament(orn('frame'), doc, ctx(withPieces({ frame: svgPiece(140, 100) }))),
    )
    expect(svg).toContain('preserveAspectRatio="none"')
  })

  it('flip a corner towards its own corner of the page', () => {
    const style = ctx(withPieces({ corner: svgPiece(40, 40) }))
    const tl = swapOrnament(orn('corner', { x: 10, y: 10 }), doc, style) as ImageElement
    expect([tl.flipH, tl.flipV, tl.rotation]).toEqual([false, false, 0])
    const br = swapOrnament(orn('corner', { x: 900, y: 500 }), doc, style) as ImageElement
    expect([br.flipH, br.flipV]).toEqual([true, true])
    const inGroup = swapOrnament(orn('corner', { x: 10, y: 10 }), doc, style, {
      x: 900,
      y: 0,
    }) as ImageElement
    expect([inGroup.flipH, inGroup.flipV]).toEqual([true, false])
  })

  it('hide a missing kind as the blank and bring it back with the same box', () => {
    const blank = swapOrnament(
      orn('edge', { flipH: true }),
      doc,
      ctx(withPieces({})),
    ) as ShapeElement
    expect(blank).toMatchObject({
      type: 'shape',
      shapeId: 'rect',
      fill: 'transparent',
      strokeWidth: 0,
      hidden: true,
    })
    const back = swapOrnament(
      blank,
      doc,
      ctx(withPieces({ edge: { shape: 'rect', role: 'primary' } })),
    )
    expect('hidden' in back).toBe(false)
    expect([back.x, back.y, back.width, back.height, back.rotation]).toEqual([100, 50, 80, 40, 15])
    const direct = swapOrnament(
      orn('edge', { flipH: true }),
      doc,
      ctx(withPieces({ edge: { shape: 'rect', role: 'primary' } })),
    )
    expect(back).toEqual(direct)
  })

  it('leave hand-set ornaments and ones without a kind', () => {
    const mine = orn('corner', { custom: ['fill'] })
    expect(swapOrnament(mine, doc, ctx(withPieces({ corner: svgPiece(40, 40) })))).toBe(mine)
    const kindless = orn('corner', { ornamentKind: undefined })
    expect(swapOrnament(kindless, doc, ctx(withPieces({ corner: svgPiece(40, 40) })))).toBe(
      kindless,
    )
  })

  it('carry a flip over only when set', () => {
    const style = ctx(withPieces({ edge: svgPiece(120, 10) }))
    const picture = swapOrnament(orn('edge'), doc, style) as ImageElement
    expect([picture.flipH, picture.flipV]).toEqual([false, false])
    const shape = swapOrnament(
      picture,
      doc,
      ctx(withPieces({ edge: { shape: 'rect', role: 'primary' } })),
    )
    expect(['flipH' in shape, 'flipV' in shape]).toEqual([false, false])
  })
})
