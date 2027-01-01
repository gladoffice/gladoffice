// SPDX-License-Identifier: Apache-2.0
// Effects the file plays by letter or by word, set so in PowerPoint's Effect Options
// (docs/spec/pptx-mapping.md, Animation presets, Letters as the file sets them).
import type { PptxPlayerModule } from '@gladoffice/artboard/capabilities'
import { effectOf } from '@gladoffice/artboard/animation/effects/index'
import { easedSegments, segmentCount } from '@gladoffice/artboard/animation/effects/kit'
import type { EffectContext } from '@gladoffice/artboard/animation/registry'
import { parProgram } from '@gladoffice/pptx-engine/anim-behaviors'
import { isShapeText, letterContext } from './preset-letters'

/**
 * What an effect's XML says of its letters, for the id after the `#` of its animation: `l50x`, a
 * letter every 50 ms, or `w50x`, a word; '' where it plays whole, or from the last letter.
 */
export function lettersId(presetXml: string | undefined): string {
  const build = presetXml && parProgram(presetXml)?.build
  return build && !build.backwards ? `${build.unit[0]}${Math.round(build.stepMs)}x` : ''
}

/** the same read back: the digest after it is padded, so an id without letters is never taken for one */
export function lettersOf(
  key: string | undefined,
): { by: 'grapheme' | 'word'; wait: number } | undefined {
  const m = /#([lw])(\d+)x[\da-z]{7}-/.exec(key ?? '')
  return m ? { by: m[1] === 'l' ? 'grapheme' : 'word', wait: Number(m[2]) } : undefined
}

/** an effect of ours on each letter or word of a text, or of a shape's text */
export const ownLetters: PptxPlayerModule['presetMotion'] = (a) => {
  const build = a.pptxPreset?.startsWith('#') && lettersOf(a.pptxPreset)
  const { keyframes, curve, sample, easing, holds } = effectOf(a.effect)
  if (!build || !keyframes || curve || sample) return undefined
  const { by, wait } = build
  const duration = Math.max(1, a.duration ?? 0)
  const count = (ctx: Pick<EffectContext, 'text'>) => segmentCount(ctx as EffectContext, by) ?? 0
  const inside = ({ kids = [], returns }: EffectContext) => !returns && isShapeText(kids)
  return {
    lasts: (text) => (count({ text }) ? duration + wait * (count({ text }) - 1) : duration),
    plays: (ctx) => inside(ctx) || (ctx.type === 'text' && !ctx.warped && count(ctx) > 0),
    members: (ctx) =>
      inside(ctx) ? [0, 1].map((index) => ({ index, at: 0, duration: ctx.duration })) : [],
    keyframes: () => [],
    runtime: (ctx) => {
      const n = count(ctx)
      if (!n) return {}
      const ease = typeof easing === 'function' ? easing(ctx) : easing
      const own = easedSegments(ctx, keyframes(letterContext(ctx)), ease, { n, st: wait, m: 0 })
      return { seg: { by, n, ...own, d: duration } }
    },
    holds: (ctx) => (typeof holds === 'function' ? holds(ctx) : !!holds),
  }
}
