// SPDX-License-Identifier: Apache-2.0
// Interaction states (docs/spec/stylepick.md 5.8.8, Interaction states).
import { DEFAULT_STATES, type ArtboardDocument } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { applyStyle } from '../src/engine/apply'
import { applyItems } from '../src/engine/items'
import { optionValues, resolveStyle } from '../src/engine/resolve'
import { motionFamily, statesOf } from '../src/engine/states'
import type { MotionValues } from '../src/items/motion'
import type { ShapeValues } from '../src/items/types'

const doc = (): ArtboardDocument =>
  ({
    schema: 6,
    id: 'd',
    name: 'States',
    width: 1200,
    height: 800,
    kind: 'site',
    pages: [{ id: 'p', background: '#ffffff', elements: [] }],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as ArtboardDocument

describe('interaction states', () => {
  it('a motion family gives the hover and press numbers', () => {
    expect(motionFamily('spring-pop')).toBe('spring')
    expect(motionFamily('stop-motion-type')).toBe('stop-motion')
    expect(motionFamily('unknown')).toBe('smooth')
    expect(motionFamily(undefined)).toBe('smooth')
    expect(statesOf(undefined, undefined, undefined)).toEqual(DEFAULT_STATES)
    const spring = statesOf('spring-bounce', undefined, undefined)
    expect(spring.hover).toMatchObject({ tint: 0.14, lift: 5, duration: 260 })
    expect(spring.press).toMatchObject({ lift: -1, duration: 90 })
    expect(statesOf('editorial', undefined, undefined).hover.lift).toBe(0)
    expect(statesOf('stop-motion', undefined, undefined).hover.easing).toBe('steps(2,end)')
  })

  it("an option's own states override its family", () => {
    const own: Pick<MotionValues, 'states'> = {
      states: { hover: { lift: 8, easing: 'linear' }, press: { tint: 0.3 } },
    }
    const st = statesOf('calm-fade', own, undefined)
    expect(st.hover).toMatchObject({ lift: 8, easing: 'linear', tint: 0.08 })
    expect(st.press.tint).toBe(0.3)
    // out of range is clamped, a bad easing falls back to the family's
    const wild = statesOf('calm-fade', { states: { hover: { lift: 99, easing: '}' } } }, undefined)
    expect(wild.hover.lift).toBe(24)
    expect(wild.hover.easing).toBe('cubic-bezier(.25,.1,.25,1)')
  })

  it('a soft shadow deepens the hover and a hard shadow sinks the press', () => {
    const soft = optionValues<ShapeValues>('shapes', 'float')!
    expect(statesOf('smooth-glide', undefined, soft).hover.shadow).toBe(
      Math.min(48, soft.shadow!.blur * 1.5),
    )
    const hard = optionValues<ShapeValues>('shapes', 'brutal')!
    const st = statesOf('smooth-glide', undefined, hard)
    expect(st.press.lift).toBe(-hard.shadow!.y)
    expect(st.hover.shadow).toBe(0)
    // no lift on hover, no shadow either
    expect(statesOf('editorial', undefined, soft).hover.shadow).toBe(0)
  })

  it('a hard shadow cast upwards still sinks the press', () => {
    const raised = { shadow: { x: 4, y: -6, blur: 0, role: 'text' as const, alpha: 1 } }
    expect(statesOf('smooth-glide', undefined, raised).press.lift).toBe(-6)
  })

  it('applyItems with motion or shapes records the states', () => {
    const motion = { id: 'spring-pop', values: optionValues<MotionValues>('motion', 'spring-pop')! }
    const a = applyItems(doc(), { motion }).doc
    expect(a.design?.states).toEqual(statesOf('spring-pop', motion.values, undefined))
    const shapes = { id: 'float', values: optionValues<ShapeValues>('shapes', 'float')! }
    const b = applyItems(a, { shapes }, { current: { motion: motion.values } }).doc
    expect(b.design?.states).toEqual(statesOf('spring-pop', motion.values, shapes.values))
    const style = resolveStyle('bauhaus')
    expect(applyStyle(doc(), style).doc.design?.states).toEqual(
      statesOf(style.items.motion, style.values.motion, style.values.shapes),
    )
  })

  it('applyItems with colour alone keeps them', () => {
    const motion = {
      id: 'showcase-reveal',
      values: optionValues<MotionValues>('motion', 'showcase-reveal')!,
    }
    const a = applyItems(doc(), { motion }).doc
    const colour = { id: 'jade', values: optionValues('colour', 'jade') as never }
    const b = applyItems(a, { colour }).doc
    expect(b.design?.states).toEqual(a.design?.states)
  })
})
