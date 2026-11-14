// SPDX-License-Identifier: Apache-2.0
// Word swap (docs/spec/motion.md, 9.35): one text element shows several words in turn in
// the same place and ends on its own text; every static output shows its own text.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ElementAnimation } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import { pageToSvg } from '../../export/svg'
import { frameAt, type MotionKeyframe } from '../frame'
import { artboardPieces, type PieceStep } from '../pieces'
import { reduceTimeline } from '../reduce'
import { segmentText } from '../segment'
import { buildTimeline, compileEffect } from '../timeline'
import { EFFECTS } from './index'
import { textRise } from './text-rise'

const CTX = { width: 1920, height: 1080, seed: 'ws' }

const compile = (text: string, params: ElementAnimation['params'], duration = 2400) =>
  compileEffect(
    { effect: 'word-swap', duration, params },
    { ...createText({ text }), id: 't' },
    CTX,
    { text },
  )

/** a unit's offset from its place (yp, % of its height) at `t` ms of a 2400 ms run */
const yAt = (k: MotionKeyframe[], t: number, D = 2400) => frameAt(k, t / D).yp ?? 0

/** Web Animations as jsdom lacks them: each node's keyframes */
let played: { node: Element; keyframes: Keyframe[] }[] = []
beforeEach(() => {
  played = []
  Object.assign(Element.prototype, {
    animate(this: Element, keyframes: Keyframe[]) {
      played.push({ node: this, keyframes })
      return { cancel() {}, pause() {}, play() {} }
    },
  })
})
afterEach(() => delete (Element.prototype as { animate?: unknown }).animate)

const host = { css: (f: MotionKeyframe) => ({ offset: f.o }) as Keyframe, paused: () => true }

describe('word swap (docs/spec/motion.md, 9.35)', () => {
  it("word swap shows each word in turn and ends on the element's text", () => {
    const seg = compile('Stories', { words: 'Ideas|Brands' }).seg!
    expect(seg.sw!.map((w) => w.x)).toEqual(['Ideas', 'Brands'])
    expect(seg.c).toBe(true)
    // three turns of 800 ms: Ideas, then Brands, then the text itself
    const ideas = seg.sw![0]!.k[0]!
    const brands = seg.sw![1]!.k[0]!
    const own = seg.per![0]!.k!
    expect(yAt(ideas, 0)).toBeGreaterThanOrEqual(100)
    expect(yAt(ideas, 500)).toBe(0)
    expect(yAt(brands, 500)).toBeGreaterThanOrEqual(100)
    expect(yAt(own, 500)).toBeGreaterThanOrEqual(100)
    // Ideas has left upwards when Brands is in
    expect(yAt(ideas, 1300)).toBeLessThanOrEqual(-100)
    expect(yAt(brands, 1300)).toBe(0)
    expect(yAt(own, 1300)).toBeGreaterThanOrEqual(100)
    // the text ends in place, the words gone
    expect(own.at(-1)).toMatchObject({ o: 1, yp: 0 })
    expect(yAt(brands, 2400)).toBeLessThanOrEqual(-100)
    // a swap takes `swap` ms: the old word leaves while the new one rises
    const slow = compile('Stories', { words: 'Ideas', swap: 600 }).seg!
    expect(yAt(slow.sw![0]!.k[0]!, 1200 + 300)).toBeLessThan(0)
    expect(yAt(slow.per![0]!.k!, 1200 + 300)).toBeGreaterThan(0)
    // letter by letter: each grapheme of a word starts `stagger` ms after the one before
    const letters = compile('Stories', { words: 'Ideas', split: 'grapheme', stagger: 40 }).seg!
    expect(letters.by).toBe('grapheme')
    expect(letters.sw![0]!.k).toHaveLength(5)
    expect(letters.per).toHaveLength(7)
    expect(yAt(letters.per![0]!.k!, 1200 + 40)).toBeLessThan(yAt(letters.per![1]!.k!, 1200 + 40))

    // the player lays each word out as the text, in its place, and takes it out again
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="t"><p style="text-align:center">Stories</p></div>'
    const el = root.firstElementChild as HTMLElement
    const pieces = artboardPieces(host, null, segmentText)
    pieces.mount(el, { duration: 2400, seg } as PieceStep, 0)
    const copies = el.querySelectorAll('p')
    expect([...copies].map((p) => p.textContent)).toEqual(['Stories', 'Ideas', 'Brands'])
    expect((copies[1] as HTMLElement).style.position).toBe('absolute')
    expect(copies[1]!.getAttribute('aria-hidden')).toBe('true')
    expect((copies[1] as HTMLElement).style.textAlign).toBe('center')
    // each word's segment plays its own keyframes over the whole run
    expect(played.filter((a) => copies[1]!.contains(a.node))).toHaveLength(1)
    expect(played.filter((a) => copies[2]!.contains(a.node))).toHaveLength(1)
    expect(played.filter((a) => copies[0]!.contains(a.node))).toHaveLength(1)
    pieces.restore(el)
    expect(el.innerHTML).toBe('<p style="text-align:center">Stories</p>')
  })

  it('word swap with no words is a text rise', () => {
    const text = 'Stories'
    for (const params of [{}, { words: '' }, { words: ' | ' }] as ElementAnimation['params'][]) {
      const own = compile(text, params)
      const rise = compileEffect(
        { effect: 'text-rise', duration: 2400 },
        { ...createText({ text }), id: 't' },
        CTX,
        { text },
      )
      expect(own.seg).toEqual(rise.seg)
    }
    expect(compile(text, { split: 'grapheme' }).seg).toMatchObject({ by: 'grapheme', c: true })
    expect(textRise.id).toBe('text-rise')
  })

  it("a static export shows the element's own text", () => {
    const el = createText({ id: 'slot', text: 'Stories' })
    el.animation = {
      effect: 'word-swap',
      duration: 2400,
      delay: 0,
      trigger: 'auto',
      order: 0,
      params: { words: 'Ideas|Brands' },
    }
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements = [el]
    const svg = pageToSvg(doc, 0)
    expect(svg).toContain('Stories')
    expect(svg).not.toContain('Ideas')
    // PowerPoint flies the text in (lossy, listed); reduced motion fades it in
    expect(EFFECTS['word-swap']!.pptx).toEqual({
      effect: 'flyIn',
      direction: 'bottom',
      lossy: true,
    })
    const timeline = buildTimeline({ ...createPage(), elements: [el] }, CTX)
    const reduced = reduceTimeline(timeline, 'reduced').auto[0]!
    expect(reduced.seg).toBeUndefined()
    expect(reduced.kf?.[0]?.opacity).toBe(0)
  })

  it('words are at most 12 and 200 characters', () => {
    const many = Array.from({ length: 20 }, (_, i) => `w${i}`).join('|')
    expect(compile('Stories', { words: many }).seg!.sw).toHaveLength(12)
    const long = compile('Stories', { words: 'x'.repeat(300) }).seg!.sw!
    expect(long[0]!.x).toHaveLength(200)
  })
})
