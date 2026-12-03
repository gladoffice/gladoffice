// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement, Page } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import { resolveStyle, type ResolvedStyle } from '../src/engine/resolve'
import { writeMotion } from '../src/engine/motion'
import { rolesOf } from '../src/engine/scheme'
import type { WriteCtx } from '../src/engine/text'
import type { MotionValues } from '../src/items/motion'

const style = resolveStyle('bauhaus', { motion: 'spring-pop' })
const roles = rolesOf(style.values.colour, 'light')
const M = style.values.motion
const old = { effect: 'fade', duration: 1, delay: 1, trigger: 'click', order: 9 }
const el = (id: string, x: number, y: number, more: Record<string, unknown>): CanvasElement =>
  ({
    id,
    type: 'text',
    x,
    y,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 1,
    animation: old,
    ...more,
  }) as unknown as CanvasElement
const run = (elements: CanvasElement[], s: ResolvedStyle = style, more: Partial<Page> = {}) => {
  const page = {
    id: 'p',
    background: '#fff',
    elements,
    transition: { effect: 'fade', duration: 1 },
    ...more,
  } as Page
  const ctx: WriteCtx = {
    roles,
    style: s,
    page,
    skip: (e, p) => !!e.custom?.includes(p),
    lineScale: 1,
  }
  writeMotion(page, ctx)
  return page
}
const withMotion = (m: Partial<MotionValues>): ResolvedStyle => ({
  ...style,
  values: { ...style.values, motion: { ...M, ...m } },
})
const byId = (page: Page, id: string) => page.elements.find((e) => e.id === id)!

describe('motion', () => {
  it('enters in reading order with stagger and part durations', () => {
    const page = run([
      el('pic', 0, 300, { type: 'image', role: 'picture' }),
      el('body', 500, 100, { role: 'body' }),
      el('head', 0, 100, { role: 'title' }),
    ])
    expect(byId(page, 'head').animation).toEqual({
      effect: 'zoom',
      duration: 450,
      delay: 0,
      trigger: 'auto',
      order: 0,
    })
    expect(byId(page, 'body').animation).toEqual({
      effect: 'fly-up',
      duration: 400,
      delay: 90,
      trigger: 'auto',
      order: 1,
    })
    expect(byId(page, 'pic').animation).toEqual({
      effect: 'zoom',
      duration: 500,
      delay: 90,
      trigger: 'auto',
      order: 2,
    })
  })

  it('gives buttons and numbers the emphasis after the entrances', () => {
    const page = run([
      el('cta', 0, 50, { role: 'cta' }),
      el('stat', 0, 10, { role: 'stat' }),
      el('t', 0, 0, { role: 'body' }),
    ])
    expect(byId(page, 'stat').animations).toEqual([
      { effect: 'pulse', duration: 400, delay: 0, trigger: 'auto', order: 3 },
    ])
    expect(byId(page, 'cta').animations).toEqual([
      { effect: 'pulse', duration: 400, delay: 0, trigger: 'auto', order: 4 },
    ])
    expect(
      'animations' in
        byId(
          run(
            [el('cta', 0, 0, { role: 'cta', animations: [old] })],
            withMotion({ emphasis: null }),
          ),
          'cta',
        ),
    ).toBe(false)
  })

  it('deletes animation where the entrance is none, on grounds and inside groups', () => {
    const none = withMotion({ entrance: { ...M.entrance, text: null } })
    expect('animation' in byId(run([el('b', 0, 0, { role: 'body' })], none), 'b')).toBe(false)
    expect('animation' in byId(run([el('g', 0, 0, { type: 'shape', deco: 'ground' })]), 'g')).toBe(
      false,
    )
    const child = el('c', 0, 0, { role: 'body' })
    const group = el('grp', 0, 0, { type: 'group', children: [child] })
    const page = run([group])
    expect(byId(page, 'grp').animation).toMatchObject({ effect: 'fly-up', order: 0 })
    expect('animation' in child).toBe(false)
  })

  it('keeps a hand-set animation and its rank, and leaves video and role-less elements', () => {
    const mine = { ...old, effect: 'wipe' }
    const page = run([
      el('a', 0, 0, { role: 'body' }),
      el('m', 0, 10, { role: 'body', animation: mine, custom: ['animation'] }),
      el('b', 0, 20, { role: 'body' }),
      el('v', 0, 30, { type: 'media', role: 'video' }),
      el('x', 0, 40, { type: 'shape' }),
    ])
    expect(byId(page, 'm').animation).toEqual(mine)
    expect(byId(page, 'b').animation!.order).toBe(2)
    expect(byId(page, 'v').animation).toEqual(old)
    expect(byId(page, 'x').animation).toEqual(old)
  })

  it('stop-motion options enter in four visible steps, never a smooth fade (e-ink)', () => {
    for (const motion of ['stop-motion', 'stop-motion-type']) {
      const page = run(
        [el('head', 0, 100, { role: 'title' }), el('body', 0, 300, { role: 'body' })],
        resolveStyle('e-ink', { motion }),
      )
      for (const id of ['head', 'body'])
        expect(byId(page, id).animation?.easing, `${motion} ${id}`).toBe('steps(4)')
    }
    // a smooth option keeps the effect's own easing
    expect(byId(run([el('head', 0, 100, { role: 'title' })]), 'head').animation).not.toHaveProperty(
      'easing',
    )
  })

  it('sets the transition unless the user chose one', () => {
    expect(run([]).transition).toEqual({ effect: 'cover', duration: 500 })
    expect('transition' in run([], withMotion({ transition: null }))).toBe(false)
    expect(run([], style, { custom: ['transition'] }).transition).toEqual({
      effect: 'fade',
      duration: 1,
    })
  })
})
