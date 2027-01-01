// SPDX-License-Identifier: Apache-2.0
// The effects of the file that the page has less of than the file (docs/spec/pptx-mapping.md,
// Animation presets, Kept as the file has them): what an import remembers.
import { fnv1a } from '@gladoffice/artboard/animation/random'
import type { ElementAnimation } from '@gladoffice/artboard/model'
import type { SlideAnimation } from '@gladoffice/pptx-engine'
import { pagePath, playedAs } from './anim-presets'
import { lettersId } from './file-letters'
import { canonical } from './save-compare'

export interface FileEffects {
  /** by the ids that stand after the `#` of their animations' `pptxPreset` */
  known: Record<string, { file: SlideAnimation; read: ElementAnimation }>
  /** which this save wrote less of, and said so: element and id. An element written as several
   * shapes has its effect on each. */
  told: Set<string>
}

/** it plays as its nearest, and no preset names it */
const isNearest = (a: SlideAnimation) => {
  const played = playedAs(a)
  return !!played && !played.exact && !played.key
}

/** Remembers an effect that no preset says whole, and names it in the animation it was read as.
 * The id is of what the effect is: a page pasted into another deck finds no other effect there. */
export function remember(effects: FileEffects, file: SlideAnimation, read: ElementAnimation): void {
  if (!file.presetXml && !isNearest(file)) return
  // the numbers of shapes and nodes say where it was, not what it is
  const text = canonical({ ...file, spid: 0 }).replace(
    /(\b(?:id|spid|grpId|tn val)=\\?")\d+/g,
    '$1',
  )
  // paragraphs start by delays that already hold the wait of the letters before them
  const letters = file.paragraph == null ? lettersId(file.presetXml) : ''
  const digest = fnv1a(text).toString(36)
  const id = `${letters}${letters ? digest.padStart(7, '0') : digest}-${text.length.toString(36)}`
  read.pptxPreset = `${read.pptxPreset ?? ''}#${id}`
  effects.known[id] = { file, read: structuredClone(read) }
}

/** what an animation does; when and with what sound it starts is written anew */
const does = (a: ElementAnimation) =>
  canonical({
    ...a,
    ...{ trigger: undefined, order: undefined, delay: undefined, at: undefined },
    ...{ clickOn: undefined, sound: undefined, pptxPreset: undefined },
  })

/**
 * The effect of the file an animation of element `of` is, to be written as it was (`kept`) while the
 * animation does what it was read as; `less`: it is written as what the page has of it, which this
 * save has not said yet. An effect on a paragraph or another part is never kept, as the parts may be others by
 * now. One of another deck (a page pasted from it) is not known here.
 */
export function fileEffect(
  effects: FileEffects | undefined,
  of: string,
  a: ElementAnimation,
  size: { width: number; height: number },
): { kept?: SlideAnimation; less?: boolean } {
  const id = a.pptxPreset?.split('#')[1]
  if (!effects || !id) return {}
  const known = effects.known[id]
  if (known) {
    const { file, read } = known
    // the file's path is in fractions of the slide, which may have another size since
    const was = read.path === undefined ? read : { ...read, path: pagePath(file.motionPath!, size) }
    const part =
      file.paragraph != null || /<p:(?:txEl|graphicEl|subSp|bg)\b/.test(file.presetXml ?? '')
    if (!part && does(was) === does(a)) return { kept: file }
    // another effect by now is the choice of who edits
    if (a.effect !== read.effect) return {}
  }
  const key = `${of}#${id}`
  const less = !effects.told.has(key)
  effects.told.add(key)
  return { less }
}
