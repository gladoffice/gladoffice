// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import { navRunCss } from './nav-state'
import type { NavState } from '../types'

const link = (navState: NavState, color = '#222222') =>
  createText({ text: 'Menu', color, navState })

/** the declarations of a style string, by property */
const decls = (css: string | null) =>
  new Map(
    (css ?? '')
      .split(';')
      .filter(Boolean)
      .map((d) => [d.slice(0, d.indexOf(':')), d.slice(d.indexOf(':') + 1)] as const),
  )

describe('nav states (docs/spec/motion.md, 9.30)', () => {
  it('a nav state draws its active device centred on the runs and none at rest', () => {
    const on = decls(navRunCss(link({ style: 'pill', active: true, color: '#c0392b' })))
    expect(on.get('background-color')).toBe('#c0392b')
    // the chip reaches past the word on both sides without moving it
    expect(on.get('padding')).toBe('.3em .75em')
    expect(on.get('margin')).toBe('0 -.75em')
    const rest = decls(navRunCss(link({ style: 'pill', color: '#c0392b' })))
    expect(rest.has('background-color')).toBe(false)
    expect(rest.get('margin')).toBe('0 -.75em')

    const dot = decls(navRunCss(link({ style: 'dot', active: true })))
    expect(dot.get('background-position')).toBe('50% 100%')
    expect(dot.get('background-size')).toBe('.3em .3em')
    expect(decls(navRunCss(link({ style: 'dot' }))).get('background-size')).toBe('0 0')
    // no nav state, no device
    expect(navRunCss(createText({ text: 'Menu' }))).toBeNull()
  })

  it('a transparent text keeps its glyphs transparent in its nav state', () => {
    // the design critic's ground page: the device stays, the glyphs stay invisible
    for (const style of ['pill', 'bracket', 'slash', 'weight', 'color'] as const) {
      const css = decls(navRunCss(link({ style, active: true, color: '#c0392b' }, 'transparent')))
      expect(css.has('color')).toBe(false)
    }
    expect(
      decls(navRunCss(link({ style: 'pill', active: true, color: '#c0392b' }, 'transparent'))).get(
        'background-color',
      ),
    ).toBe('#c0392b')
    expect(
      decls(
        navRunCss(link({ style: 'bracket', active: true, color: '#c0392b' }, 'transparent')),
      ).get('--nav-d'),
    ).toBe('#c0392b')
  })

  it('a filled nav state takes a readable text colour', () => {
    const dark = decls(navRunCss(link({ style: 'invert', active: true, color: '#1b1b1b' })))
    expect(dark.get('color')).toBe('#ffffff')
    // a light accent under dark text keeps the text's colour
    const light = decls(navRunCss(link({ style: 'pill', active: true, color: '#f3dd8a' })))
    expect(light.get('color')).toBe('#222222')
    // the colour styles colour the word itself; weight also makes it bolder
    const w = decls(navRunCss(link({ style: 'weight', active: true, color: '#0b5d8a' })))
    expect([w.get('color'), w.get('font-weight')]).toEqual(['#0b5d8a', 'bolder'])
  })
})
