// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument, CanvasElement, Page } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { resolveStyle } from '../src/engine/resolve'
import {
  backdropOf,
  onAccent,
  pageGround,
  paint,
  paintFill,
  paintPattern,
  pickSet,
  rolesOf,
} from '../src/engine/scheme'

const doc = { width: 1000, height: 600 } as ArtboardDocument
const page = (elements: unknown[], background = '#ffffff') =>
  ({ id: 'p', background, elements }) as unknown as Page
const box = (id: string, x: number, y: number, w: number, h: number, more = {}) =>
  ({
    id,
    type: 'shape',
    x,
    y,
    width: w,
    height: h,
    rotation: 0,
    opacity: 1,
    fill: '#000',
    ...more,
  }) as CanvasElement

const ascii = resolveStyle('ascii').values.colour
const roles = rolesOf(resolveStyle('bauhaus').values.colour, 'light')

describe('light and dark', () => {
  it('reads the ground from a covering ground shape, else the background', () => {
    expect(pageGround(page([], '#FAFAFA'), doc)).toBe('#fafafa')
    expect(
      pageGround(page([box('g', 0, 0, 1000, 600, { deco: 'ground', fill: '#112233' })]), doc),
    ).toBe('#112233')
    expect(
      pageGround(page([box('g', 0, 0, 500, 600, { deco: 'ground', fill: '#112233' })]), doc),
    ).toBe('#ffffff')
    const gradient = {
      type: 'linear',
      angle: 0,
      stops: [
        { color: '#203040', offset: 0 },
        { color: '#fff', offset: 1 },
      ],
    }
    expect(pageGround(page([], gradient as never), doc)).toBe('#203040')
  })

  it('picks by luminance without a previous style', () => {
    expect(pickSet('#ffffff', ascii)).toBe('light')
    expect(pickSet('#111111', ascii)).toBe('dark')
  })

  it('keeps a dark from-style light set light on restyle', () => {
    expect(pickSet(ascii.light.ground.toLowerCase(), ascii, ascii)).toBe('light')
    expect(pickSet(ascii.dark.ground, ascii, ascii)).toBe('dark')
  })
})

describe('paint', () => {
  it('writes the role in lowercase and keeps an alpha below 1', () => {
    expect(paint(roles, 'primary')).toBe(roles.primary)
    expect(roles.primary).toMatch(/^#[0-9a-f]{6}$/)
    expect(paint(roles, 'primary', '#FF000080')).toBe(`${roles.primary}80`)
    expect(paint(roles, 'primary', 'rgba(0,0,0,.5)')).toBe(`${roles.primary}80`)
    expect(paint(roles, 'primary', '#f008')).toBe(`${roles.primary}88`)
    expect(paint(roles, 'primary', '#ff0000')).toBe(roles.primary)
    expect(paint(roles, 'primary', 'transparent')).toBe('transparent')
    expect(paint(roles, 'primary', 'none')).toBe('none')
  })

  it('keeps a gradient and pairs its odd stops', () => {
    const g = {
      type: 'linear',
      angle: 45,
      stops: [
        { color: '#000', offset: 0.1 },
        { color: '#fff', offset: 0.9 },
      ],
    }
    expect(paintFill(roles, 'surface', g as never)).toEqual({
      type: 'linear',
      angle: 45,
      stops: [
        { color: roles.surface, offset: 0.1 },
        { color: roles.ground, offset: 0.9 },
      ],
    })
  })

  it('takes a pattern foreground from the role and its background from the ground', () => {
    expect(paintPattern(roles, 'primary', { preset: 'pct5', fg: '#000', bg: '#fff' })).toEqual({
      preset: 'pct5',
      fg: roles.primary,
      bg: roles.ground,
    })
  })

  it('puts on-accent text in whichever of ground and text reads better on primary', () => {
    const r = { ...roles, primary: '#101010', ground: '#ffffff', text: '#202020' }
    expect(onAccent(r)).toBe('#ffffff')
    expect(onAccent({ ...r, primary: '#f0f0f0' })).toBe('#202020')
  })
})

describe('backdrops', () => {
  const t = box('t', 100, 100, 100, 40, { type: 'text' })
  it('finds a picture or an accent under the centre, nothing over a card', () => {
    const pic = { ...box('i', 0, 0, 400, 400), type: 'image', role: 'picture' } as CanvasElement
    expect(backdropOf(t, page([pic, t]))).toBe('picture')
    expect(backdropOf(t, page([box('a', 50, 50, 300, 300, { deco: 'accent' }), t]))).toBe('accent')
    expect(backdropOf(t, page([pic, box('c', 50, 50, 300, 300, { deco: 'card' }), t]))).toBeNull()
    expect(backdropOf(t, page([t, pic]))).toBeNull()
  })

  it('adds group offsets and ignores rotation', () => {
    const inner = box('t2', 10, 10, 20, 20, { type: 'text' })
    const group = {
      ...box('g', 500, 300, 100, 100),
      type: 'group',
      children: [inner],
    } as CanvasElement
    const accent = box('a', 500, 300, 40, 40, { deco: 'accent', rotation: 45 })
    expect(backdropOf(inner, page([accent, group]))).toBe('accent')
    expect(backdropOf(inner, page([box('a', 0, 0, 40, 40, { deco: 'accent' }), group]))).toBeNull()
  })
})
