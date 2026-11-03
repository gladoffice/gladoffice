// SPDX-License-Identifier: MIT
// Scroll fade on decoration only (docs/spec/motion.md, 9.34, owner decision 2026-11-03).
import { describe, expect, it } from 'vitest'
import { isDecorative } from '../scripts/decorative.mjs'
import { scrollFadeProblems } from '../scripts/validate-rules.mjs'
import { scrollFadeDecoOnly } from '../tools/scroll-fade-deco-only-core.mjs'

const fade = { effect: 'scroll-fade', duration: 1000, delay: 0, trigger: 'scroll', order: 3 }
const rise = { effect: 'rise', duration: 600, delay: 0, trigger: 'auto', order: 1 }
const lift = { effect: 'hover-lift', duration: 200, delay: 0, trigger: 'hover', order: 2 }
const el = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'shape',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  ...extra,
})
const text = (id: string, role?: string, extra: Record<string, unknown> = {}) =>
  el(id, { type: 'text', text: 'Hello', ...(role ? { role } : {}), ...extra })
const group = (id: string, children: unknown[], extra: Record<string, unknown> = {}) =>
  el(id, { type: 'group', children, ...extra })
const site = (elements: unknown[], motion?: Record<string, unknown>) => ({
  id: 'site',
  category: 'website',
  pages: [{ id: 'home', elements }],
  ...(motion ? { motion } : {}),
})

describe('scroll fade on decoration only (motion.md 9.34)', () => {
  it('decoration is an element with a kind, an untagged shape or picture, or a group of them', () => {
    expect(isDecorative(el('a', { deco: 'accent' }))).toBe(true)
    expect(isDecorative(el('b'))).toBe(true)
    expect(isDecorative(el('c', { type: 'image' }))).toBe(true)
    expect(isDecorative(group('g', [el('x'), el('y', { deco: 'ornament' })]))).toBe(true)
    expect(isDecorative(el('d', { type: 'image', role: 'picture' }))).toBe(false)
    expect(isDecorative(text('t', 'title'))).toBe(false)
    expect(isDecorative(text('u'))).toBe(false)
    expect(isDecorative(group('h', [el('x'), text('t', 'body')]))).toBe(false)
    expect(isDecorative(group('s', [el('x')], { role: 'section' }))).toBe(false)
  })

  it('validate rejects scroll-fade on a title, a picture, a button or a group with content', () => {
    const bad = [
      text('title', 'title', { animation: fade }),
      el('pic', { type: 'image', role: 'picture', animations: [fade] }),
      text('cta', 'cta', { animation: rise, animations: [fade] }),
      group('card', [text('t', 'body')], { animations: [fade] }),
    ]
    const problems = scrollFadeProblems(site(bad))
    expect(problems).toHaveLength(4)
    expect(problems[0]).toContain('page home title: scroll-fade on role:title')
    expect(problems[3]).toContain('group with content')
    // decoration may fade, inside a group too
    expect(
      scrollFadeProblems(
        site([
          el('blob', { deco: 'accent', animations: [fade] }),
          group('band', [el('ring', { animation: fade }), text('t', 'title', { animation: rise })]),
        ]),
      ),
    ).toEqual([])
  })

  it("the clean-up removes scroll-fade from content and keeps decoration, the other effects and the file's formatting", () => {
    const t = site(
      [
        text('title', 'title', { animation: rise, animations: [lift, fade] }),
        el('pic', { type: 'image', role: 'picture', animations: [fade] }),
        text('sub', 'subtitle', { animation: fade }),
        group('band', [el('blob', { deco: 'accent', animations: [fade] })]),
      ],
      { family: 'x', palette: ['rise', 'scroll-fade'], version: 3 },
    )
    const before = JSON.stringify(t, null, 2)
    const { text: out, removed, kept } = scrollFadeDecoOnly(before)
    expect(removed).toEqual({ 'role:title': 1, 'role:picture': 1, 'role:subtitle': 1 })
    expect(kept).toEqual({ 'deco:accent': 1 })
    const after = JSON.parse(out)
    const [title, pic, sub, band] = after.pages[0].elements
    expect(title.animation).toEqual(rise)
    expect(title.animations).toEqual([lift])
    expect(pic.animations).toBeUndefined()
    expect(sub.animation).toBeUndefined()
    expect(band.children[0].animations).toEqual([fade])
    // a decoration keeps the fade, so the palette keeps it
    expect(after.motion.palette).toEqual(['rise', 'scroll-fade'])
    // only the removed bytes change: the result reads as the same layout
    expect(out).toBe(JSON.stringify(after, null, 2))
    // nothing to do the second time
    expect(scrollFadeDecoOnly(out).text).toBe(out)
  })

  it('the clean-up drops scroll-fade from the palette when nothing keeps it', () => {
    const before = JSON.stringify(
      site([text('title', 'title', { animations: [fade] })], {
        palette: ['rise', 'scroll-fade', 'hover-lift'],
      }),
    )
    const after = JSON.parse(scrollFadeDecoOnly(before).text)
    expect(after.motion.palette).toEqual(['rise', 'hover-lift'])
    expect(after.pages[0].elements[0].animations).toBeUndefined()
  })
})
