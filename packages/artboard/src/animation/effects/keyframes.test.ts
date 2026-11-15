// SPDX-License-Identifier: Apache-2.0
// The keyframes effect (docs/spec/video.md, 5, Keyframes effect).
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, Page } from '../../types'
import { createImage, createPage } from '../../utils/factory'
import { effectRow } from '../catalogue'
import { samplePage } from '../sample'
import { EFFECTS } from './index'
import { frameCss } from '../keyframes'
import {
  KF_MAX_LENGTH,
  MAX_KEYFRAMES,
  type Keyframe,
  cleanKeyframes,
  keyframesAt,
  keyframesParam,
  parseKeyframes,
} from './keyframes'

const CTX = { width: 1920, height: 1080, seed: 'kf' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'keyframes',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
function one(a: Partial<ElementAnimation>) {
  const el: CanvasElement = {
    ...createImage({ x: 100, y: 100, width: 400, height: 300 }),
    id: 'el',
    animation: anim(a),
  }
  const p: Page = { ...createPage(), elements: [el] }
  return (t: number) => samplePage(p, t, CTX).get('el')!
}

describe('the keyframes effect', () => {
  it('the keyframes effect samples its keyframes', () => {
    const kf = keyframesParam([
      { offset: 0, x: -200, opacity: 0 },
      { offset: 0.5, x: 0, opacity: 1, scale: 1.5 },
      { offset: 1, x: 100, opacity: 1 },
    ])
    const at = one({ duration: 1000, delay: 200, params: { kf } })
    // before it plays: its first frame (as CSS fill-mode both)
    expect(at(0).x).toBe(-200)
    expect(at(0).opacity).toBe(0)
    expect(at(200).x).toBe(-200)
    expect(at(450).x).toBeCloseTo(-100, 0)
    expect(at(450).opacity).toBeCloseTo(0.5, 1)
    expect(at(700).x).toBeCloseTo(0, 0)
    expect(at(700).scale).toBeCloseTo(1.5, 2)
    // scale is named only at 0.5: at rest at both ends
    expect(at(450).scale).toBeCloseTo(1.25, 1)
    expect(at(1200).scale ?? 1).toBeCloseTo(1, 2)
    expect(at(1200).x).toBeCloseTo(100, 0)
  })

  it('a keyframe eases the segment that starts at it', () => {
    const list = cleanKeyframes([
      { offset: 0, y: 0, ease: 'steps(1)' },
      { offset: 1, y: 100 },
    ])
    expect(keyframesAt(list, 0.9).y).toBe(0)
    expect(keyframesAt(list, 1).y).toBe(100)
    const linear = cleanKeyframes([
      { offset: 0, y: 0 },
      { offset: 1, y: 100 },
    ])
    expect(keyframesAt(linear, 0.25).y).toBe(25)
  })

  it('malformed keyframes are cleaned: offsets clamped and sorted, limits, at most 64', () => {
    const list = cleanKeyframes([
      { offset: 2, opacity: 4 },
      { offset: -1, scale: -3, rotate: 'a', ease: 'nonsense' },
      null,
      { x: 1 },
      { offset: 0.5, x: Infinity, ease: 'cubic-bezier(0.2, 0, 0.2, 1)' },
    ])
    expect(list).toEqual([
      { offset: 0, scale: 0 },
      { offset: 0.5, ease: 'cubic-bezier(0.2, 0, 0.2, 1)' },
      { offset: 1, opacity: 1 },
    ])
    const many = Array.from({ length: 100 }, (_, i) => ({ offset: i / 99, x: i }))
    expect(cleanKeyframes(many)).toHaveLength(MAX_KEYFRAMES)
    expect(parseKeyframes('not json')).toEqual([])
    expect(parseKeyframes(undefined)).toEqual([])
    // no keyframes: the element is left as it is
    expect(one({ params: { kf: '[' } })(500)).toMatchObject({ visible: true })
  })

  it('is registered as an emphasis with a catalogue row and no parameters shown', () => {
    expect(EFFECTS.keyframes!.kind).toBe('emphasis')
    const row = effectRow('keyframes')!
    expect(row.group).toBe('emphasis')
    expect(row.label).toBe('Custom motion')
    expect(row.params ?? []).toEqual([])
  })

  it('the keyframes effect samples blur, skew and inset', () => {
    const list = cleanKeyframes([
      { offset: 0, blur: 20, skewX: -10, inset: [0, 100, 0, 0] },
      { offset: 1, blur: 0, skewX: 10, skewY: 4, inset: [0, 0, 0, 0] },
    ])
    const mid = keyframesAt(list, 0.5)
    expect(mid.blur).toBe(10)
    // skewY is named only at the end: at rest (0) at the start
    expect(mid.skew).toEqual([0, 2])
    expect(mid.inset).toEqual([0, 50, 0, 0])
    expect(keyframesAt(list, 0).skew).toEqual([-10, 0])
    // limits: blur 0–200, skew −89–89, inset 0–100 per side; a malformed inset is dropped
    expect(
      cleanKeyframes([
        { offset: 0, blur: 900, skewX: -200, skewY: 95, inset: [-5, 150, 50, 20] },
        { offset: 1, inset: [1, 2, 3] },
      ]),
    ).toEqual([
      { offset: 0, blur: 200, skewX: -89, skewY: 89, inset: [0, 100, 50, 20] },
      { offset: 1 },
    ])
    // the sampler's frame plays it: blur and the clip in the frame
    const kf = keyframesParam([
      { offset: 0, blur: 12, inset: [10, 10, 10, 10] },
      { offset: 1, blur: 0, inset: [0, 0, 0, 0] },
    ])
    const at = one({ duration: 1000, params: { kf } })
    expect(at(500).blur).toBe(6)
    expect(at(500).inset).toEqual([5, 5, 5, 5])
  })

  it('the keyframes effect samples brightness and saturate', () => {
    // a dip to dark and colour draining out (docs/spec/motion/film-post.md, 11.4)
    const list = cleanKeyframes([
      { offset: 0, brightness: 1, saturate: 1.6 },
      { offset: 1, brightness: 0.2, saturate: 0 },
      { offset: 0.5, brightness: 9, saturate: -1 },
    ])
    expect(list[1]).toEqual({ offset: 0.5, brightness: 4, saturate: 0 })
    const mid = keyframesAt(cleanKeyframes([{ offset: 1, brightness: 0.2, saturate: 0 }]), 0.5)
    expect(mid.bright).toBe(0.6)
    expect(mid.saturate).toBe(0.5)
    expect('brightness' in mid).toBe(false)
    // the player and the HTML export: in the CSS filter
    expect(frameCss(mid).filter).toContain('brightness(0.6)')
    expect(frameCss(mid).filter).toContain('saturate(0.5)')
  })

  it('a property missing at an end is at rest', () => {
    const list = cleanKeyframes([{ offset: 0.5, blur: 10, skewX: 20, inset: [20, 20, 20, 20] }])
    for (const p of [0, 1]) {
      const f = keyframesAt(list, p)
      expect(f.blur).toBe(0)
      expect(f.skew).toEqual([0, 0])
      expect(f.inset).toEqual([0, 0, 0, 0])
    }
    expect(keyframesAt(list, 0.25).blur).toBe(5)
    expect(keyframesAt(list, 0.25).inset).toEqual([10, 10, 10, 10])
  })

  it('frameCss writes skew as the player does', () => {
    // the player: `skew(xdeg,ydeg)` in `transform`, after a 3-D turn (player.ts css)
    expect(frameCss({ skew: [12, -3] }).transform).toBe('skew(12deg,-3deg)')
    expect(frameCss({ ry: 30, skew: [5, 0] }).transform).toBe(
      'perspective(1600px) rotateX(0deg) rotateY(30deg) skew(5deg,0deg)',
    )
    expect(frameCss({ x: 1 }).transform).toBeUndefined()
  })

  it('64 maximal keyframes fit the kf limit', () => {
    // every number at its longest JSON form within its limits (25 characters), the
    // longest easing the effect keeps
    const long = -0.0000012345678901234567
    expect(JSON.stringify(long)).toHaveLength(25)
    const ease = `cubic-bezier(0.1234567890123, -0.1234567890123, 0.1234567890123, -0.12345678)`
    expect(ease.length).toBeLessThan(80)
    const worst: Keyframe = {
      offset: 0.0000012345678901234567,
      x: long,
      y: long,
      scale: 0.0000012345678901234567,
      rotate: long,
      opacity: 0.0000012345678901234567,
      blur: 0.0000012345678901234567,
      skewX: long,
      skewY: long,
      brightness: 0.0000012345678901234567,
      saturate: 0.0000012345678901234567,
      inset: [
        0.0000012345678901234567, 0.0000012345678901234567, 0.0000012345678901234567,
        0.0000012345678901234567,
      ],
      ease,
    }
    const list = Array.from({ length: MAX_KEYFRAMES }, () => worst)
    expect(cleanKeyframes(list)).toEqual(list)
    const text = keyframesParam(list)
    // about 36 500 characters with the grade (33 000 before it): the limit leaves room for
    // any tool's spelling of them
    expect(text.length).toBeGreaterThan(30000)
    expect(text.length).toBeLessThan(KF_MAX_LENGTH * 0.75)
    // the longest clip: a 16-point polygon in place of the inset (masks-blend.md 10.3)
    const { inset: _inset, ...rest } = worst
    const poly = Array.from({ length: MAX_KEYFRAMES }, () => ({
      ...rest,
      polygon: Array.from({ length: 32 }, () => 0.0000012345678901234567),
    }))
    expect(cleanKeyframes(poly)).toEqual(poly)
    const polyText = keyframesParam(poly)
    expect(polyText.length).toBeGreaterThan(70000)
    expect(polyText.length).toBeLessThan(KF_MAX_LENGTH * 0.75)
  })
})

describe('keyframe clip shapes (docs/spec/motion/masks-blend.md, 10.3)', () => {
  it('the keyframes effect samples circle, ellipse, polygon and round', () => {
    const iris = cleanKeyframes([
      { offset: 0, circle: [0, 20, 80] },
      { offset: 1, circle: [142, 20, 80] },
    ])
    expect(keyframesAt(iris, 0.5).circle).toEqual([71, 20, 80])
    const oval = cleanKeyframes([
      { offset: 0, ellipse: [10, 20, 50, 50] },
      { offset: 1, ellipse: [30, 40, 70, 50] },
    ])
    expect(keyframesAt(oval, 0.5).ellipse).toEqual([20, 30, 60, 50])
    const split = cleanKeyframes([
      { offset: 0, polygon: [0, 0, 40, 0, 60, 100, 0, 100] },
      { offset: 1, polygon: [0, 0, 60, 0, 40, 100, 0, 100] },
    ])
    expect(keyframesAt(split, 0.5).polygon).toEqual([0, 0, 50, 0, 50, 100, 0, 100])
    const card = cleanKeyframes([
      { offset: 0, inset: [40, 40, 40, 40], round: 200 },
      { offset: 1, inset: [0, 0, 0, 0], round: 0 },
    ])
    expect(keyframesAt(card, 0.5)).toMatchObject({ inset: [20, 20, 20, 20], round: 100 })
    // a round alone rounds the whole box
    expect(keyframesAt(cleanKeyframes([{ offset: 0, round: 24 }]), 0.5)).toMatchObject({
      inset: [0, 0, 0, 0],
      round: 24,
    })
    // the sampler's frame plays it
    const kf = keyframesParam([
      { offset: 0, circle: [0, 50, 50] },
      { offset: 1, circle: [80, 50, 50] },
    ])
    expect(one({ duration: 1000, params: { kf } })(250).circle).toEqual([20, 50, 50])
  })

  it('a clip shape holds its nearest keyframe at the ends', () => {
    const list = cleanKeyframes([
      { offset: 0.25, circle: [10, 30, 30] },
      { offset: 0.75, circle: [50, 70, 70] },
    ])
    expect(keyframesAt(list, 0).circle).toEqual([10, 30, 30])
    expect(keyframesAt(list, 0.5).circle).toEqual([30, 50, 50])
    expect(keyframesAt(list, 1).circle).toEqual([50, 70, 70])
    const window = cleanKeyframes([{ offset: 0.5, ellipse: [20, 20, 10, 50] }])
    expect(keyframesAt(window, 0).ellipse).toEqual([20, 20, 10, 50])
    expect(keyframesAt(window, 1).ellipse).toEqual([20, 20, 10, 50])
  })

  it('keyframes keep one clip kind and one polygon size', () => {
    expect(
      cleanKeyframes([
        { offset: 0, circle: [10, 50, 50] },
        { offset: 0.5, inset: [0, 0, 0, 0], round: 8, ellipse: [1, 1, 1, 1] },
        { offset: 1, circle: [300, 50, 50] },
      ]),
    ).toEqual([
      { offset: 0, circle: [10, 50, 50] },
      { offset: 0.5 },
      // values clamped, as every keyframe value
      { offset: 1, circle: [200, 50, 50] },
    ])
    expect(
      cleanKeyframes([
        { offset: 0, polygon: [0, 0, 100, 0, 50, 100] },
        { offset: 0.5, polygon: [0, 0, 100, 0, 100, 100, 0, 100] },
        { offset: 1, polygon: [0, 0, 100, 0, 50, 900] },
        { offset: 1, polygon: [0, 0, 100] },
      ]),
    ).toEqual([
      { offset: 0, polygon: [0, 0, 100, 0, 50, 100] },
      { offset: 0.5 },
      { offset: 1, polygon: [0, 0, 100, 0, 50, 200] },
      { offset: 1 },
    ])
    // round goes with inset only
    expect(
      cleanKeyframes([
        { offset: 0, ellipse: [10, 10, 50, 50] },
        { offset: 1, round: 5 },
      ]),
    ).toEqual([{ offset: 0, ellipse: [10, 10, 50, 50] }, { offset: 1 }])
  })
})
