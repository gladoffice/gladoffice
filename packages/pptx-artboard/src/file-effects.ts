// SPDX-License-Identifier: Apache-2.0
// The effects of the file that the page has less of than the file (docs/spec/pptx-mapping.md,
// Animation presets, Kept as the file has them): what an import and the saves after it remember.
import { fnv1a } from '@gladoffice/artboard/animation/random'
import type { ElementAnimation } from '@gladoffice/artboard/model'
import type { SlideAnimation } from '@gladoffice/pptx-engine'
import { pagePath, playedAs } from './anim-presets'
import { canonical } from './save-compare'
import { repeats } from './triggers'

/** by their ids, which stand after the `#` of their animations' `pptxPreset` */
export type FileEffects = Record<
  string,
  {
    file: SlideAnimation
    read: ElementAnimation
    /** the last save wrote less of it, and said so */
    less?: boolean
  }
>

/** it plays as its nearest, and no preset names it */
const isNearest = (a: SlideAnimation) => {
  const played = playedAs(a)
  return !!played && !played.exact && !played.key
}

/** Remembers an effect that no preset says whole, and names it in the animation it was read as.
 * The id is of what the effect is: a page pasted into another deck finds no other effect there. */
export function remember(effects: FileEffects, file: SlideAnimation, read: ElementAnimation): void {
  if (!file.presetXml && !isNearest(file)) return
  const text = canonical(file)
  const id = `${fnv1a(text).toString(36)}-${text.length.toString(36)}`
  read.pptxPreset = `${read.pptxPreset ?? ''}#${id}`
  effects[id] = { file, read: { ...read } }
}

/** what an animation does; when and with what sound it starts is written anew */
const does = (a: ElementAnimation) =>
  canonical({
    ...a,
    ...{ trigger: undefined, order: undefined, delay: undefined, at: undefined },
    ...{ clickOn: undefined, sound: undefined, pptxPreset: undefined },
  })

/**
 * The effect of the file an animation is, to be written as it was (`kept`) while the animation does
 * what it was read as; `less`: what is written instead plays as the same, without all of it, which
 * the file had until now. An effect on a paragraph or another part is never kept, as the parts may
 * be others by now.
 */
export function fileEffect(
  effects: FileEffects,
  a: ElementAnimation,
  size: { width: number; height: number },
): { kept?: SlideAnimation; less?: boolean } {
  const id = a.pptxPreset?.split('#')[1] ?? ''
  const known = effects[id]
  if (!known) return {}
  const { file, read } = known
  // the file's path is in fractions of the slide, which may have another size since
  const was = read.path === undefined ? read : { ...read, path: pagePath(file.motionPath!, size) }
  const part =
    file.paragraph != null || /<p:(?:txEl|graphicEl|subSp|bg)\b/.test(file.presetXml ?? '')
  const kept = !part && does(was) === does(a)
  const less =
    !kept && a.effect === read.effect && (isNearest(file) || repeats(file.presetXml ?? ''))
  effects[id] = { file, read, less }
  return kept ? { kept: file } : { less: less && !known.less }
}
