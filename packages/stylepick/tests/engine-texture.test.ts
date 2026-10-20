// SPDX-License-Identifier: Apache-2.0
import type {
  ArtboardDocument,
  CanvasElement,
  Page,
  ShapeElement,
} from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { resolveStyle, type ResolvedStyle } from '../src/engine/resolve'
import { rolesOf } from '../src/engine/scheme'
import type { WriteCtx } from '../src/engine/text'
import { writeTexture } from '../src/engine/texture'
import { textureTile, type TextureValues } from '../src/items/texture'

const base = resolveStyle('bauhaus', { texture: 'paper' })
const roles = rolesOf(base.values.colour, 'light')
const doc = { width: 1000, height: 600 } as ArtboardDocument
const withTexture = (texture: TextureValues): ResolvedStyle => ({
  ...base,
  values: { ...base.values, texture },
})
const grain: TextureValues = { kind: 'grain-fine', scale: 1, strength: 0.1, role: 'text' }
const el = (id: string, deco?: string, more = {}): CanvasElement =>
  ({
    id,
    type: 'shape',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 1,
    fill: '#000',
    strokeWidth: 0,
    ...(deco ? { deco } : {}),
    ...more,
  }) as CanvasElement
const pageOf = (elements: CanvasElement[]): Page =>
  ({ id: 'p7', background: '#fff', elements }) as Page
const run = (page: Page, style = withTexture(grain), master = false) => {
  const ctx: WriteCtx = {
    roles,
    style,
    page,
    skip: (e, p) => !!e.custom?.includes(p),
    lineScale: 1,
  }
  writeTexture(page, doc, ctx, master)
  return page
}

describe('texture', () => {
  it('goes above the leading grounds with a fixed id, from the texture tile', () => {
    const page = run(pageOf([el('g1', 'ground'), el('g2', 'ground'), el('a'), el('g3', 'ground')]))
    expect(page.elements.map((e) => e.id)).toEqual(['g1', 'g2', 'p7-texture', 'a', 'g3'])
    const t = page.elements[2] as ShapeElement
    const tile = textureTile(grain, roles.text, 0)
    expect(t).toMatchObject({
      type: 'shape',
      deco: 'texture',
      shapeId: 'rect',
      x: 0,
      y: 0,
      width: 1000,
      height: 600,
      locked: true,
      fill: 'transparent',
      strokeWidth: 0,
    })
    expect(t.fillImage?.mode).toBe('tile')
    expect(t.fillImage?.tile).toEqual(tile!.tile)
  })

  it('replaces any texture, removes it for none, and is the same every time', () => {
    const page = run(pageOf([el('x', 'texture'), el('a'), el('y', 'texture')]))
    expect(page.elements.map((e) => e.id)).toEqual(['p7-texture', 'a'])
    const src = (page.elements[0] as ShapeElement).fillImage!.src
    run(page)
    expect(page.elements.map((e) => e.id)).toEqual(['p7-texture', 'a'])
    expect((page.elements[0] as ShapeElement).fillImage!.src).toBe(src)
    run(page, withTexture({ ...grain, kind: 'none' }))
    expect(page.elements.map((e) => e.id)).toEqual(['a'])
  })

  it('leaves a page whose texture the user set, and masters', () => {
    const page = run(pageOf([el('x', 'texture', { custom: ['fillImage'] }), el('a')]))
    expect(page.elements.map((e) => e.id)).toEqual(['x', 'a'])
    expect(run(pageOf([el('a')]), undefined, true).elements.map((e) => e.id)).toEqual(['a'])
  })
})
