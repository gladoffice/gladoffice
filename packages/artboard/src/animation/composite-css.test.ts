// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The clip shapes as CSS (docs/spec/motion/masks-blend.md, 10.3): frameCss (the HTML and
// HyperFrames exports) and the player write the same clip-path for a frame.
import { afterEach, describe, expect, it } from 'vitest'
import { compileEffect } from './timeline'
import { artboardPlayer } from './player'
import { frameCss } from './keyframes'
import { combine, type MotionFrame } from './frame'
import { keyframesParam } from './effects/keyframes'

const CTX = { width: 1920, height: 1080, seed: 'test' }
const BOX = { x: 0, y: 0, width: 400, height: 200, rotation: 0, type: 'shape' as const }

const own = HTMLElement.prototype.animate
afterEach(() => {
  HTMLElement.prototype.animate = own
})

/** the clip-paths the player animates for a keyframes step of `kf` */
function playerClips(kf: object[]): string[] {
  const seen: Keyframe[][] = []
  HTMLElement.prototype.animate = function (frames: Keyframe[] | PropertyIndexedKeyframes) {
    seen.push(frames as Keyframe[])
    return { cancel() {}, pause() {}, play() {}, finished: Promise.resolve() } as never
  }
  const root = document.createElement('div')
  root.innerHTML = '<div data-el-id="a"></div>'
  const step = {
    id: 'a',
    effect: 'keyframes' as const,
    duration: 1000,
    delay: 0,
    ...compileEffect(
      { effect: 'keyframes', duration: 1000, params: { kf: keyframesParam(kf as never) } },
      { ...BOX, id: 'a' },
      CTX,
    ),
  }
  const p = artboardPlayer(root, { auto: [step], clicks: [] })
  p.reset()
  void p.playAuto()
  const frames = seen.find((f) => f.some((k) => k.clipPath)) ?? []
  p.cancel()
  return [frames[0]!.clipPath as string, frames.at(-1)!.clipPath as string]
}

describe('clip shapes as CSS (masks-blend.md 10.3)', () => {
  it('frameCss and the player write ellipse and a rounded inset alike', () => {
    const oval: MotionFrame = { ellipse: [10, 20, 30, 40] }
    const card: MotionFrame = { inset: [5, 5, 5, 5], round: 24 }
    expect(frameCss(oval)['clip-path']).toBe('ellipse(10% 20% at 30% 40%)')
    expect(frameCss(card)['clip-path']).toBe('inset(5% 5% 5% 5% round 24px)')
    expect(frameCss({ circle: [40, 50, 50] })['clip-path']).toBe('circle(40% at 50% 50%)')
    expect(
      playerClips([
        { offset: 0, ellipse: [10, 20, 30, 40] },
        { offset: 1, ellipse: [50, 50, 50, 50] },
      ]),
    ).toEqual(['ellipse(10% 20% at 30% 40%)', 'ellipse(50% 50% at 50% 50%)'])
    expect(
      playerClips([
        { offset: 0, inset: [5, 5, 5, 5], round: 24 },
        { offset: 1, inset: [0, 0, 0, 0], round: 0 },
      ]),
    ).toEqual(['inset(5% 5% 5% 5% round 24px)', 'inset(0% 0% 0% 0%)'])
  })

  it('an own width and height are scaled after the element’s own turn', () => {
    expect(frameCss({ wh: [0.5, -1], skew: [10, 0] }).transform).toBe(
      'scale(0.5,-1) skew(10deg,0deg)',
    )
  })

  it('a later clip of another kind replaces an earlier one', () => {
    const out = combine([
      { frame: { inset: [0, 0, 0, 0], round: 12 } },
      { frame: { ellipse: [30, 30, 50, 50] } },
    ])
    expect(out).toEqual({ ellipse: [30, 30, 50, 50] })
    expect(
      combine([{ frame: { circle: [5, 5, 5] } }, { frame: { inset: [1, 1, 1, 1], round: 3 } }]),
    ).toEqual({
      inset: [1, 1, 1, 1],
      round: 3,
    })
  })
})
