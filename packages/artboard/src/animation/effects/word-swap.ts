// SPDX-License-Identifier: Apache-2.0
// Word swap (docs/spec/motion.md, 9.35): one text element shows several words in turn in
// the same place, each leaving upwards through a mask while the next rises in, and ends on
// its own text. The run is split evenly between the words and the text; each change takes
// `swap` ms. The player lays each word out as the text (pieces.ts, `sw`); every static
// output shows the element's own text.
import { easing } from '../easing'
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import { lossy, num } from './kit'
import { textRise } from './text-rise'

/** at most this many words before the text, and characters in all */
const MAX_WORDS = 12
const MAX_CHARS = 200
/** where a segment waits below its clip, and where it leaves to above it (% of its height) */
const BELOW = 115
const ABOVE = -140
/** keyframes sampled over each move (its easing drawn as straight pieces) */
const SAMPLES = 10

/** the words of `words` (|-separated), within the limits */
function swapWords(words: unknown): string[] {
  return String(words ?? '')
    .slice(0, MAX_CHARS)
    .split('|')
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, MAX_WORDS)
}

export const wordSwap: MotionEffect = {
  id: 'word-swap',
  kind: 'entrance',
  duration: 2400,
  easing: 'linear',
  params: { words: '', swap: 300, split: 'none', stagger: 24 },
  runtime: (ctx) => {
    const letters = ctx.params.split === 'grapheme' || ctx.split === 'grapheme'
    const words = swapWords(ctx.params.words)
    // no words: a text rise (its stagger by line or word is its own; 24 by grapheme, as here)
    if (!words.length)
      return textRise.runtime!(
        letters
          ? { ...ctx, split: 'grapheme', params: { stagger: ctx.params.stagger ?? 24 } }
          : { ...ctx, params: {} },
      )
    const by = letters ? 'grapheme' : 'word'
    const D = Math.max(1, ctx.duration)
    const turn = D / (words.length + 1)
    const d = Math.min(turn, Math.min(1000, Math.max(100, num(ctx.params.swap, 300))))
    const stagger = Math.min(500, Math.max(0, num(ctx.params.stagger, 24)))
    const inEase = easing(ctx.easing ?? 'reveal')
    const outEase = easing('leave')
    const r = (v: number) => Math.round(v * 1e5) / 1e5
    /**
     * the keyframes of each segment of a text shown in turn `j`: in at its turn's start
     * (none for the first, which is in from the start), out at the next turn's
     */
    const turnOf = (text: string, j: number, last: boolean): MotionKeyframe[][] => {
      const n = letters ? animatedSegments(text, by).length : 1
      const st = n > 1 ? Math.min(stagger, (turn - d) / (n - 1)) : 0
      return Array.from({ length: n }, (_, g) => {
        const kf: MotionKeyframe[] = [{ o: 0, yp: BELOW }]
        const move = (from: number, ease: (p: number) => number, at: number, to: number) => {
          for (let i = 0; i <= SAMPLES; i++) {
            const o = r(Math.min(1, (at + (d * i) / SAMPLES) / D))
            if (kf.at(-1)!.o === o) kf.pop()
            kf.push({ o, yp: r(from + (to - from) * ease(i / SAMPLES)) })
          }
        }
        move(BELOW, inEase, j * turn + g * st, 0)
        if (!last) move(0, outEase, (j + 1) * turn + g * st, ABOVE)
        const end = kf.at(-1)!
        if (end.o < 1) kf.push({ o: 1, yp: end.yp ?? 0 })
        return kf
      })
    }
    const text = ctx.text ?? ''
    const own = turnOf(text, words.length, true)
    const n = animatedSegments(text, by).length
    return {
      seg: {
        by,
        n,
        per: Array.from({ length: n }, (_, i) => ({ k: own[letters ? i : 0]! })),
        c: true,
        sw: words.map((x, j) => ({ x, k: turnOf(x, j, false) })),
      },
    }
  },
  reduced: 'fade',
  pptx: lossy('flyIn', 'bottom'),
  video: 'exact: the player draws it, frame by frame',
}
