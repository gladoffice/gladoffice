// SPDX-License-Identifier: Apache-2.0
// Effects a save writes back as the file had them (docs/spec/pptx-mapping.md, Animation presets).
import { effectsOf, type CanvasElement, type ElementAnimation } from '@gladoffice/artboard/model'
import type { SlideAnimation } from '@gladoffice/pptx-engine'
import type { PptxSource } from './import'
import { same } from './save-compare'

/** what an effect does; the save places it anew (its step, start and sound) */
const doing = (a: ElementAnimation) => ({
  ...a,
  ...{ trigger: undefined, order: undefined, delay: undefined, at: undefined },
  ...{ clickOn: undefined, sound: undefined },
})

/**
 * The effects of a slide that Slides plays as their nearest and the engine reads as XML it has no
 * writer for, by the animation that still stands for each on the page now. One of a paragraph or
 * another part of its shape is written from the page, as the parts may be others by now.
 */
export function keptEffects(
  items: SlideAnimation[],
  old: CanvasElement[],
  page: CanvasElement[],
  from: Pick<PptxSource['pages'][string], 'elements' | 'children'>,
): Map<ElementAnimation, SlideAnimation> {
  const kept = new Map<ElementAnimation, SlideAnimation>()
  const now = new Map<string, CanvasElement>()
  const index = (els: CanvasElement[]) => {
    for (const el of els) {
      now.set(el.id, el)
      if (el.type === 'group') index(el.children)
    }
  }
  index(page)
  const walk = (els: CanvasElement[], ids: PptxSource['pages'][string]['elements']) => {
    for (const was of els) {
      if (was.type === 'group') walk(was.children, from.children ?? {})
      const spids = ids[was.id]
      const el = now.get(was.id)
      if (!el || !Array.isArray(spids) || spids.length !== 1) continue
      const read = items.filter((a) => a.spid === spids[0])
      const effects = effectsOf(was)
      // a list's or a chart's build is several effects in the file and one here
      if (read.length !== effects.length) continue
      const left = effectsOf(el)
      read.forEach((a, i) => {
        if (!a.presetXml || /<p:(?:txEl|graphicEl|subSp|bg)\b/.test(a.presetXml)) return
        const at = left.findIndex((x) => same(doing(x), doing(effects[i]!)))
        if (at >= 0) kept.set(left.splice(at, 1)[0]!, a)
      })
    }
  }
  walk(old, from.elements)
  return kept
}
