// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement, LineElement, Page, ShapeElement } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { resolveStyle, type ResolvedStyle } from '../src/engine/resolve'
import { strokeSet, writeBackground, writeDeco } from '../src/engine/deco'
import { rolesOf } from '../src/engine/scheme'
import type { WriteCtx } from '../src/engine/text'
import type { LineValues, ShapeValues } from '../src/items/types'

const base = resolveStyle('bauhaus', { lines: 'hairline', shapes: 'square' })
const roles = rolesOf(base.values.colour, 'light')
const withValues = (
  lines: Partial<LineValues> = {},
  shapes: Partial<ShapeValues> = {},
): ResolvedStyle => ({
  ...base,
  values: {
    ...base.values,
    lines: { ...base.values.lines, ...lines },
    shapes: { ...base.values.shapes, ...shapes },
  },
})
const ctx = (style = base, lineScale = 1): WriteCtx => ({
  roles,
  style,
  page: { id: 'p', background: '#fff', elements: [] } as unknown as Page,
  skip: (el, p) => !!el.custom?.includes(p),
  lineScale,
})
const shape = (more: Partial<ShapeElement> = {}): ShapeElement =>
  ({
    id: 's',
    type: 'shape',
    shapeId: 'rect',
    x: 0,
    y: 0,
    width: 100,
    height: 10,
    rotation: 0,
    opacity: 1,
    fill: '#abcdef',
    strokeWidth: 0,
    ...more,
  }) as ShapeElement
const line = (more: Partial<LineElement> = {}): LineElement =>
  ({
    id: 'l',
    type: 'line',
    x: 0,
    y: 0,
    width: 100,
    height: 0,
    rotation: 0,
    opacity: 1,
    stroke: '#000000',
    strokeWidth: 7,
    strokeStyle: 'dashed',
    strokeKind: 'chalk',
    strokeParams: { wobble: 1, pressure: 1, grain: 1, taper: 1, segment: 0 },
    startCap: 'none',
    endCap: 'none',
    ...more,
  }) as LineElement

describe('grounds and accents', () => {
  it('fill the ground, keep a scrim alpha, and paint the page background', () => {
    const g = shape({ fill: '#00000066' })
    writeDeco(g, 'ground', ctx())
    expect(g.fill).toBe(`${roles.ground}66`)
    const grad = shape({
      fill: {
        type: 'linear',
        angle: 90,
        stops: [
          { color: '#111', offset: 0 },
          { color: '#222', offset: 1 },
        ],
      },
    })
    writeDeco(grad, 'ground', ctx())
    expect(grad.fill).toEqual({
      type: 'linear',
      angle: 90,
      stops: [
        { color: roles.ground, offset: 0 },
        { color: roles.surface, offset: 1 },
      ],
    })
    const page = { id: 'p', background: '#123456', elements: [] } as unknown as Page
    writeBackground(page, roles)
    expect(page.background).toBe(roles.ground)
    const mine = {
      id: 'p',
      background: '#123456',
      elements: [],
      custom: ['background'],
    } as unknown as Page
    writeBackground(mine, roles)
    expect(mine.background).toBe('#123456')
  })

  it('fill accent shapes and stroke accent lines in primary', () => {
    const s = shape()
    writeDeco(s, 'accent', ctx())
    expect(s.fill).toBe(roles.primary)
    const l = line()
    writeDeco(l, 'accent', ctx())
    expect(l.stroke).toBe(roles.primary)
  })

  it('the sketchy lines option fills accent shapes with hachure and another option removes it', () => {
    const sketchy = resolveStyle('naive-doodle')
    expect(sketchy.values.lines.fillSketch).toBe('hachure')
    const s = shape()
    writeDeco(s, 'accent', ctx(sketchy))
    expect(s.fillSketch).toEqual({ style: 'hachure' })
    // the fill stays the colour the strokes are drawn in
    expect(typeof s.fill).toBe('string')
    writeDeco(s, 'accent', ctx())
    expect('fillSketch' in s).toBe(false)
    // a hand-drawn fill set by hand stays
    const own = shape({ fillSketch: { style: 'dots' }, custom: ['fillSketch'] })
    writeDeco(own, 'accent', ctx(sketchy))
    expect(own.fillSketch).toEqual({ style: 'dots' })
  })
})

describe('cards', () => {
  it('round by the shapes radius', () => {
    const c = shape({ width: 200, height: 100 })
    writeDeco(c, 'card', ctx(withValues({}, { radius: 0.1 })))
    expect([c.fill, c.shapeId, c.adjust]).toEqual([roles.surface, 'rounded-rect', { adj: 10000 }])
    writeDeco(c, 'card', ctx(withValues({}, { radius: 0.9 })))
    expect(c.adjust).toEqual({ adj: 50000 })
    writeDeco(c, 'card', ctx(withValues({}, { radius: 0 })))
    expect(c.shapeId).toBe('rect')
    expect('adjust' in c).toBe(false)
    const oval = shape({ shapeId: 'ellipse' })
    writeDeco(oval, 'card', ctx(withValues({}, { radius: 0.2 })))
    expect(oval.shapeId).toBe('ellipse')
  })

  it('take the shadow, glow and outline of the shapes option, or lose them', () => {
    const style = withValues(
      { strokeKind: undefined, strokeParams: undefined, strokeStyle: 'dotted', caps: 'butt' },
      {
        shadow: { x: 0, y: 4, blur: 16, role: 'text', alpha: 0.5 },
        glow: { role: 'primary', size: 8 },
        outline: { width: 2, role: 'line' },
      },
    )
    const c = shape({ strokeKind: 'chalk' })
    writeDeco(c, 'card', ctx(style))
    expect(c.shadow).toEqual({ x: 0, y: 4, blur: 16, color: `${roles.text}80` })
    expect(c.glow).toEqual({ color: roles.primary, size: 8 })
    expect([c.stroke, c.strokeWidth, c.strokeStyle, c.strokeCap]).toEqual([
      roles.line,
      2,
      'dotted',
      'flat',
    ])
    expect('strokeKind' in c).toBe(false)
    writeDeco(
      c,
      'card',
      ctx(withValues({}, { shadow: undefined, glow: undefined, outline: undefined })),
    )
    expect(['shadow' in c, 'glow' in c, 'stroke' in c, c.strokeWidth]).toEqual([
      false,
      false,
      false,
      0,
    ])
    expect(['strokeStyle' in c, 'strokeCap' in c]).toEqual([false, false])
  })
})

describe('strokes', () => {
  it('write the lines option to divider lines, deleting what it lacks', () => {
    const l = line()
    writeDeco(
      l,
      'divider',
      ctx(withValues({ strokeKind: undefined, strokeParams: undefined, strokeStyle: 'solid' })),
    )
    expect([l.stroke, l.strokeWidth, l.strokeStyle]).toEqual([
      roles.line,
      base.values.lines.width.divider,
      'solid',
    ])
    expect(['strokeKind' in l, 'strokeParams' in l, 'strokeCompound' in l]).toEqual([
      false,
      false,
      false,
    ])
    const params = { wobble: 0.1, pressure: 0.3, grain: 0.3, taper: 0.2, segment: 0.3 }
    writeDeco(
      l,
      'divider',
      ctx(withValues({ strokeKind: 'darning', strokeParams: params, strokeCompound: 'dbl' })),
    )
    expect([l.strokeKind, l.strokeParams, l.strokeCompound]).toEqual(['darning', params, 'dbl'])
  })

  it('narrow a drawn kind by its footprint, never below 1.6', () => {
    const lines = {
      ...base.values.lines,
      width: { divider: 4, border: 4, ornamentLine: 4, connector: 4 },
    }
    expect(strokeSet('divider', { ...lines, strokeKind: 'darning' }, roles, 1).strokeWidth).toBe(
      1.6,
    )
    expect(
      strokeSet('divider', { ...lines, strokeKind: 'beads' }, roles, 1).strokeWidth,
    ).toBeCloseTo(4 / 1.3)
    expect(strokeSet('divider', { ...lines, strokeKind: 'hand-drawn' }, roles, 1).strokeWidth).toBe(
      4,
    )
    expect(
      strokeSet('divider', { ...lines, strokeKind: undefined }, roles, 1.92).strokeWidth,
    ).toBeCloseTo(7.68)
  })

  it('fill a divider bar and stroke an outlined one', () => {
    const bar = shape({ fill: '#000000' })
    writeDeco(bar, 'divider', ctx())
    expect(bar.fill).toBe(roles[base.values.lines.role])
    const outlined = shape({ fill: 'transparent', stroke: '#000000', strokeWidth: 3 })
    writeDeco(outlined, 'divider', ctx())
    expect([outlined.fill, outlined.stroke]).toEqual(['transparent', roles[base.values.lines.role]])
  })

  it('stroke borders and keep their fill, with caps on shapes', () => {
    const b = shape({
      fill: '#ffffff',
      stroke: '#000000',
      strokeWidth: 3,
      strokeGradient: { type: 'linear', angle: 0, stops: [] },
    })
    writeDeco(b, 'border', ctx(withValues({ caps: 'round' })))
    expect([b.fill, b.stroke, b.strokeCap, 'strokeGradient' in b]).toEqual([
      '#ffffff',
      roles.line,
      'round',
      false,
    ])
  })

  it('paint connectors muted when the lines role is line', () => {
    const l = line({ startCap: 'arrow', connector: { kind: 'elbow' } })
    writeDeco(l, 'connector', ctx(withValues({ role: 'line' })))
    expect([l.stroke, l.startCap, l.connector]).toEqual([roles.muted, 'arrow', { kind: 'elbow' }])
    const arrow = shape({ shapeId: 'right-arrow', fill: '#000000' })
    writeDeco(arrow, 'connector', ctx(withValues({ role: 'primary' })))
    expect(arrow.fill).toBe(roles.primary)
  })

  it('write every shape and line of a decoration group', () => {
    const group = {
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      opacity: 1,
      deco: 'divider',
      children: [line(), shape({ fill: 'transparent', stroke: '#000', strokeWidth: 2 })],
    } as CanvasElement
    writeDeco(group, 'divider', ctx())
    const [l, s] = (group as { children: (LineElement | ShapeElement)[] }).children
    expect([l!.stroke, s!.stroke]).toEqual([roles.line, roles.line])
  })

  it('leave hand-set properties', () => {
    const l = line({ custom: ['stroke', 'strokeKind'] })
    writeDeco(l, 'divider', ctx())
    expect([l.stroke, l.strokeKind]).toEqual(['#000000', 'chalk'])
  })
})

describe('drawings', () => {
  it('are never written', () => {
    for (const el of [shape({ deco: 'drawing' }), line({ deco: 'drawing' })]) {
      const before = structuredClone(el)
      writeDeco(el, 'drawing', ctx())
      expect(el).toEqual(before)
    }
  })
})
