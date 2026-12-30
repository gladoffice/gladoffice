// SPDX-License-Identifier: Apache-2.0
// Effects a save writes back as the file had them (docs/spec/pptx-mapping.md, Animation presets).
import { effectsOf, type ElementAnimation, type Page } from '@gladoffice/artboard/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import type { SlideAnimation } from '@gladoffice/pptx-engine'
import { playedAs } from './anim-presets'
import type { PptxSource } from './import'
import type { SlideContext } from './import-context'
import { readAs } from './import-motion'
import { canonical } from './save-compare'
import { repeats } from './triggers'

/** what an effect does; the save places it anew (its step, start and sound) */
const doing = (a: ReturnType<typeof readAs>) =>
  canonical({
    ...a,
    ...{ trigger: undefined, order: undefined, delay: undefined, at: undefined },
    ...{ clickOn: undefined, sound: undefined },
  })

const step = (a: ElementAnimation) => (a.clickOn !== undefined ? 2 : a.trigger === 'click' ? 1 : 0)

const PART = /<p:(?:txEl|graphicEl|subSp|bg)\b/

/** an effect of the file as the import reads it, without its notes */
export const readAgain = (a: SlideAnimation, size: { width: number; height: number }) =>
  readAs(a, { size, bySpid: new Map(), report: new Map() } as unknown as SlideContext)

/** an effect, or an option of one, that the page has only the nearest of */
const isNearest = (a: SlideAnimation) => {
  const played = playedAs(a)
  return !!played && !played.exact && !played.key
}
/** whether an effect written from the page does less than the file's did */
export const isLess = (a: SlideAnimation) => isNearest(a) || repeats(a.presetXml ?? '')

/**
 * The effects of a slide that Slides plays as their nearest or the engine reads as XML it has no
 * writer for (`items`, in playing order), by the animation of the page that is still each of them.
 * They are matched by what they do; of a shape's effects that do the same, in playing order, and only
 * while there are as many as in the file. One of a paragraph or another part of its shape is written
 * from the page, as the parts may be others by now.
 */
export function keptEffects(
  items: SlideAnimation[],
  page: Page,
  from: Pick<PptxSource['pages'][string], 'elements' | 'children'>,
  size: { width: number; height: number },
): Map<ElementAnimation, SlideAnimation> {
  const kept = new Map<ElementAnimation, SlideAnimation>()
  forEachElement(page, (el) => {
    const spids = from.elements[el.id] ?? from.children?.[el.id]
    if (!Array.isArray(spids) || spids.length !== 1) return
    const now = effectsOf(el).sort((a, b) => step(a) - step(b) || a.order - b.order)
    const was = items
      .filter((a) => a.spid === spids[0] && a.paragraph == null && !PART.test(a.presetXml ?? ''))
      .map((a) => ({ a, does: doing(readAgain(a, size)) }))
    for (const does of new Set(was.map((w) => w.does))) {
      const read = was.filter((w) => w.does === does)
      const still = now.filter((a) => doing(a) === does)
      if (still.length === read.length)
        still.forEach((now, i) => {
          const { a } = read[i]!
          if (a.presetXml || isNearest(a)) kept.set(now, a)
        })
    }
  })
  return kept
}
