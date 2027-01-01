// SPDX-License-Identifier: Apache-2.0
// Effects the file plays by letter or by word, set so in PowerPoint's Effect Options
// (docs/spec/pptx-mapping.md, Animation presets, Letters as the file sets them).
import type { PptxPlayerModule } from '@gladoffice/artboard/capabilities'
import { effectOf } from '@gladoffice/artboard/animation/effects/index'
import { easedSegments } from '@gladoffice/artboard/animation/effects/kit'
import { parProgram } from '@gladoffice/pptx-engine/anim-behaviors'
import { letterContext, letterCount, lettersWait } from './preset-letters'

/**
 * What an effect's XML says of its letters, for the id after the `#` of its animation: `l50x`, a
 * letter every 50 ms, or `w37p5x`, a word every 37.5; '' where it plays whole, or from the last letter.
 */
export function lettersId(presetXml: string | undefined): string {
  const build = presetXml && parProgram(presetXml)?.build
  if (!build || build.backwards) return ''
  return `${build.unit[0]}${String(Math.round(build.stepMs * 1000) / 1000).replace('.', 'p')}x`
}

/** the same read back: the digest after it is padded, so an id without letters is never taken for one */
export function lettersOf(
  key: string | undefined,
): { by: 'grapheme' | 'word'; wait: number } | undefined {
  const m = /#([lw])([\dp]+)x[\da-z]{7}-/.exec(key ?? '')
  return m
    ? { by: m[1] === 'l' ? 'grapheme' : 'word', wait: Number(m[2]!.replace('p', '.')) }
    : undefined
}

/** an effect of ours on each letter or word of a text, or of a shape's text */
export const ownLetters: PptxPlayerModule['presetMotion'] = (a) => {
  const build = a.pptxPreset?.startsWith('#') && lettersOf(a.pptxPreset)
  const { keyframes, curve, sample, easing, holds } = effectOf(a.effect)
  if (!build || !keyframes || curve || sample) return undefined
  const { by, wait } = build
  const duration = Math.max(1, a.duration ?? 0)
  return {
    lasts: (text) => duration + lettersWait(wait, text, by),
    plays: ({ inside, type, warped, text }) =>
      inside || (type === 'text' && !warped && letterCount(text, by) > 0),
    members: ({ inside, kids = [], duration }) =>
      inside ? kids.map((_, index) => ({ index, at: 0, duration })) : [],
    keyframes: () => [],
    runtime: (ctx) => {
      const n = letterCount(ctx.text, by)
      if (!n) return {}
      const ease = typeof easing === 'function' ? easing(ctx) : easing
      const own = easedSegments(ctx, keyframes(letterContext(ctx)), ease, { n, st: wait, m: 0 })
      return { seg: { by, n, ...own, d: duration } }
    },
    holds: (ctx) => (typeof holds === 'function' ? holds(ctx) : !!holds),
  }
}
