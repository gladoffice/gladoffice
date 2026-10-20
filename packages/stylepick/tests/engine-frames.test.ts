// SPDX-License-Identifier: Apache-2.0
import { NEUTRAL_FILTERS, type ImageElement, type Page } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { resolveStyle, type ResolvedStyle } from '../src/engine/resolve'
import { writeFrame } from '../src/engine/frames'
import { rolesOf } from '../src/engine/scheme'
import type { WriteCtx } from '../src/engine/text'
import type { PhotoValues, ShapeValues } from '../src/items/types'

const base = resolveStyle('bauhaus', { shapes: 'square', photos: 'natural' })
const roles = rolesOf(base.values.colour, 'light')
const style = (shapes: Partial<ShapeValues>, photos: PhotoValues = {}): ResolvedStyle => ({
  ...base,
  values: { ...base.values, shapes: { radius: 0, mask: 'none', ...shapes }, photos },
})
const ctx = (s: ResolvedStyle): WriteCtx => ({
  roles,
  style: s,
  page: { id: 'p', background: '#fff', elements: [] } as unknown as Page,
  skip: (el, p) => !!el.custom?.includes(p),
  lineScale: 1,
})
const image = (more: Partial<ImageElement> = {}): ImageElement =>
  ({
    id: 'i',
    type: 'image',
    role: 'picture',
    x: 0,
    y: 0,
    width: 300,
    height: 200,
    rotation: 0,
    opacity: 1,
    src: 'data:image/png;base64,AAAA',
    cropX: 0.3,
    cropY: 0.4,
    cropScale: 1.5,
    radius: 7,
    mask: 'heart',
    flipH: true,
    flipV: false,
    filters: { ...NEUTRAL_FILTERS, sepia: 40 },
    ...more,
  }) as ImageElement

describe('frames', () => {
  it('cut by mask class', () => {
    const a = image()
    writeFrame(a, ctx(style({ radius: 0.1, mask: 'rounded-rect' })), false)
    expect(['mask' in a, a.radius]).toEqual([false, 20])
    writeFrame(a, ctx(style({ radius: 0.5, mask: 'circle' })), false)
    expect(['mask' in a, a.radius]).toEqual([false, 'circle'])
    writeFrame(a, ctx(style({ radius: 0, mask: 'hexagon' })), false)
    expect([a.mask, a.radius]).toEqual(['hexagon', 0])
    writeFrame(a, ctx(style({ radius: 0.02, mask: 'none' })), false)
    expect(['mask' in a, a.radius]).toEqual([false, 4])
  })

  it('take the border, shadow and glow, or lose them', () => {
    const a = image()
    writeFrame(
      a,
      ctx(
        style({
          imageBorder: { width: 3, role: 'surface', alpha: 0.4 },
          shadow: { x: 1, y: 2, blur: 3, role: 'text', alpha: 1, inner: true },
          glow: { role: 'primary', size: 9 },
        }),
      ),
      false,
    )
    expect([a.borderColor, a.borderWidth]).toEqual([`${roles.surface}66`, 3])
    expect(a.shadow).toEqual({ x: 1, y: 2, blur: 3, color: roles.text, inner: true })
    expect(a.glow).toEqual({ color: roles.primary, size: 9 })
    writeFrame(a, ctx(style({})), false)
    expect(['borderColor' in a, 'borderWidth' in a, 'shadow' in a, 'glow' in a]).toEqual([
      false,
      false,
      false,
      false,
    ])
  })

  it('treat photos only with photo colour on', () => {
    const duo: PhotoValues = {
      filters: { contrast: 110 },
      recolor: { kind: 'duotone-from-palette', dark: 'text', light: 'primary' },
    }
    const a = image()
    writeFrame(a, ctx(style({}, duo)), false)
    expect([a.filters.sepia, 'recolor' in a]).toEqual([40, false])
    writeFrame(a, ctx(style({}, duo)), true)
    expect(a.filters).toEqual({ ...NEUTRAL_FILTERS, contrast: 110 })
    expect(a.recolor).toEqual({ kind: 'duotone', colors: [roles.text, roles.primary] })
    writeFrame(a, ctx(style({}, { recolor: { kind: 'biLevel', threshold: 50 } })), true)
    expect(a.recolor).toEqual({ kind: 'biLevel', threshold: 50 })
    writeFrame(a, ctx(style({}, {})), true)
    expect(['recolor' in a, a.filters]).toEqual([false, NEUTRAL_FILTERS])
  })

  it('never move the picture', () => {
    const a = image()
    writeFrame(a, ctx(style({ radius: 0.5, mask: 'circle' })), true)
    expect([a.src, a.cropX, a.cropY, a.cropScale, a.flipH, a.flipV]).toEqual([
      'data:image/png;base64,AAAA',
      0.3,
      0.4,
      1.5,
      true,
      false,
    ])
  })
})
