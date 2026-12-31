// SPDX-License-Identifier: Apache-2.0
// The text parameters of text rise, text focus and text pop (docs/spec/motion.md, 9.35):
// `stagger`, `distance` and `blur`, each absent meaning the look the effects had before.
import { describe, expect, it } from 'vitest'
import type { ElementAnimation } from '../../types'
import { createPage, createText } from '../../utils/factory'
import { sampledStep } from '../../export/video/split'
import { segmentFrames, segmentTiming } from '../sample'
import { buildTimeline, compileEffect, type Step } from '../timeline'
import { staggerDefault } from './text-stagger'

const CTX = { width: 1920, height: 1080, seed: 'tp' }
const TEXT = 'Grand opening day'

const seg = (
  effect: string,
  params?: ElementAnimation['params'],
  split?: ElementAnimation['split'],
  duration = 900,
) =>
  compileEffect(
    { effect, duration, ...(params ? { params } : {}), ...(split ? { split } : {}) },
    { ...createText({ text: TEXT }), id: 't' },
    CTX,
    { text: TEXT },
  ).seg!

const first = (s: ReturnType<typeof seg>) => s.kf![0]!
const last = (s: ReturnType<typeof seg>) => s.kf!.at(-1)!

describe('text parameters (docs/spec/motion.md, 9.35)', () => {
  it('stagger sets the time between segments', () => {
    for (const effect of ['text-rise', 'text-blur', 'text-pop']) {
      const s = seg(effect, { stagger: 200 }, 'word', 2000)
      expect(s.st, effect).toBe(200)
      // three words: the stagger fits the run, so it is kept
      expect(segmentTiming(s, 2000, 3).st, effect).toBe(200)
      expect(seg(effect, { stagger: 0 }, 'word').st, effect).toBe(0)
      // out of range: clamped to 0–500
      expect(seg(effect, { stagger: 9000 }, 'word').st, effect).toBe(500)
    }
    // still shrunk so the last segment starts within the run
    const { d, st } = segmentTiming(seg('text-rise', { stagger: 500 }, 'grapheme'), 900, 15)
    expect(st * 14 + d).toBeCloseTo(900, 6)
  })

  it('on-twos and on-threes hold each segment for whole frames over its own easing', () => {
    const text = { ...createText({ text: TEXT }), id: 't' }
    const cases = [
      ['text-rise', 'word'],
      ['text-rise', 'line'],
      ['text-blur', 'grapheme'],
      ['text-pop', 'word'],
      ['fade-out', 'word'],
    ] as const
    for (const [effect, split] of cases)
      for (const [easing, fps] of [
        ['on-twos', 12],
        ['on-threes', 8],
      ] as const) {
        const compile = (own?: typeof easing) =>
          compileEffect(
            { effect, duration: 1200, split, params: { split }, ...(own ? { easing: own } : {}) },
            text,
            CTX,
            { text: TEXT },
          )
        const n = split === 'line' ? 2 : compile().seg!.n!
        const step = { ...compile(easing), duration: 1200 } as Step
        const s = (step.seg = { ...step.seg!, n })
        const { d, st } = segmentTiming(s, 1200, n)
        const frames = (d * fps) / 1000
        expect(frames, `${effect} ${easing}`).toBeCloseTo(Math.round(frames), 6)
        expect(st * (n - 1) + d).toBeLessThanOrEqual(1200 + 1e-6)
        const at = (ms: number) => segmentFrames(step, ms)[0]!
        const looks = Array.from({ length: Math.round(d) }, (_, ms) => JSON.stringify(at(ms)))
        expect(new Set(looks).size).toBeLessThanOrEqual(Math.round(frames))
        expect(new Set(looks).size).toBeGreaterThan(2)
        // over the effect's own easing: the held frame is that of the smooth effect
        const smooth = { ...compile(), duration: d } as Step
        smooth.seg = { ...smooth.seg!, n: 1 }
        const third = (3 * 1000) / fps
        const held = at(third + 20)
        for (const [key, value] of Object.entries(segmentFrames(smooth, third)[0]!))
          expect(held[key as 'yp'], `${effect} ${easing} ${key}`).toBeCloseTo(value as number, 1)
      }
  })

  it('distance sets how far a segment rises', () => {
    expect(first(seg('text-rise', { distance: 40 })).yp).toBe(40)
    expect(last(seg('text-rise', { distance: 40 })).yp).toBe(0)
    for (const effect of ['text-blur', 'text-pop']) {
      const s = seg(effect, { distance: 80 })
      expect(first(s).yp, effect).toBe(80)
      expect(last(s).yp ?? 0, effect).toBe(0)
    }
    expect(first(seg('text-rise', { distance: 1000 })).yp).toBe(300)
  })

  it('blur starts each segment blurred and ends sharp', () => {
    for (const effect of ['text-rise', 'text-blur', 'text-pop']) {
      const s = seg(effect, { blur: 24 })
      expect(first(s).blur, effect).toBe(24)
      expect(last(s).blur ?? 0, effect).toBe(0)
    }
    expect(first(seg('text-blur', { blur: 99 })).blur).toBe(40)
    // a blurred segment is drawn by the player in the video export, blur included
    const text = createText({ id: 'el', text: TEXT })
    text.animation = {
      effect: 'text-rise',
      duration: 900,
      delay: 0,
      trigger: 'auto',
      order: 0,
      params: { blur: 12 },
    }
    const step = buildTimeline({ ...createPage(), elements: [text] }, CTX).auto[0]!
    expect(
      sampledStep(
        step,
        () => false,
        (id) => id === 'el',
      ),
    ).toBe(true)
  })

  it("absent parameters keep today's look", () => {
    const rise = seg('text-rise')
    expect(rise).toMatchObject({ by: 'line', st: 90, m: 0.6, c: true })
    expect(first(rise)).toEqual({ o: 0, yp: 115 })
    expect(seg('text-rise', undefined, 'word').st).toBe(60)
    expect(seg('text-rise', undefined, 'grapheme').st).toBe(24)
    const blur = seg('text-blur')
    expect(blur).toMatchObject({ by: 'word', st: 60, m: 0.2 })
    expect(first(blur)).toEqual({ o: 0, opacity: 0, blur: 10 })
    expect(seg('text-blur', undefined, 'grapheme').st).toBe(24)
    const pop = seg('text-pop')
    expect(pop).toMatchObject({ by: 'word', st: 50, m: 0.5 })
    expect(pop.kf!.some((k) => 'yp' in k || 'blur' in k)).toBe(false)
    expect(seg('text-pop', undefined, 'grapheme').st).toBe(24)
    // the defaults written out give the same plan
    expect(seg('text-rise', { distance: 115, blur: 0 })).toEqual(rise)
    expect(seg('text-blur', { distance: 0, blur: 10 })).toEqual(blur)
    expect(seg('text-pop', { distance: 0, blur: 0 })).toEqual(pop)
  })

  it("the panel's stagger default is the split's", () => {
    for (const effect of ['text-rise', 'text-blur', 'text-pop'])
      for (const split of [undefined, 'line', 'word', 'grapheme'] as const)
        expect(staggerDefault(effect, split), `${effect} ${split}`).toBe(
          seg(effect, undefined, split).st,
        )
    expect(staggerDefault('text-rise', undefined)).toBe(90)
    expect(staggerDefault('fade', 'word')).toBeUndefined()
  })
})
