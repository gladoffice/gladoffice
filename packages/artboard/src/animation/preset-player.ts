// SPDX-License-Identifier: Apache-2.0
// PowerPoint's own frames of an imported preset (docs/spec/pptx-mapping.md, Animation presets):
// the player that computes them is in pptx-artboard and loads for a deck that has such an
// effect; until it has, and for any other effect, the effect the import chose plays.
import { pptxPlayer, type PptxPlayerModule } from '../host/capabilities'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { rotatePoint } from '../utils/geometry'
import { forEachElement } from '../utils/pages'
import { effectsOf } from './effects'
import { effectOf } from './effects/index'
import type { MotionEffect } from './registry'

/**
 * the presets it has, by class and PowerPoint's id: those that move, scale, turn and fade, and
 * those that uncover the shape or change its text; and those that change a colour, unless the file has another colour
 * than the gallery's, which its key (`#…`) does not say
 */
const PLAYED = new RegExp(
  '^(?:(?:entr|exit):(?:15|17|19|23|25|28|30|31|35|37|38|41|42|43|45|47|49|50|52|53|55|56' +
    '|3|4|5|6|8|9|12|13|14|16|18|20|21|26)|emph:(?:9|10|15|18|34|35|36)):' +
    '|^emph:(?:1|3|7|16|19|21|22|23|24|25|27|28|30):\\d+$' +
    // an effect of ours the file plays by letter or by word (pptx-artboard's file-letters.ts)
    '|^#[lw][\\dp]+x[\\da-z]{7}-',
)

type Preset = { effect: string } & Partial<
  Pick<ElementAnimation, 'pptxPreset' | 'params' | 'duration' | 'easing' | 'trigger'>
>

/** whether the player has the preset of an animation, which nobody gave an easing or a loop */
export const playsPreset = (a: Preset): boolean =>
  PLAYED.test(a.pptxPreset ?? '') &&
  !a.easing &&
  (!a.trigger || a.trigger === 'click' || a.trigger === 'auto')

let player: PptxPlayerModule | undefined
let loading: Promise<void> | undefined

/**
 * Loads the player when the pages need it and it is not there; undefined when there is nothing
 * to wait for. A failed load leaves the nearest effects and is tried again on the next call.
 */
export function loadPresetPlayer(pages: readonly Page[]): Promise<void> | undefined {
  if (player) return undefined
  let needed = false
  for (const page of pages)
    forEachElement(page, (el) => {
      needed ||= effectsOf(el).some(playsPreset)
    })
  if (!needed) return undefined
  loading ??= pptxPlayer().then(
    (m) => void (player = m),
    () => void (loading = undefined),
  )
  return loading
}

/** where an element stands on the slide: its box there, and the turn of the groups it is in */
export interface SlidePlace {
  x: number
  y: number
  turned: number
}

/** the place on the slide of each element, whatever group it is in, turned or not */
export function slidePlaces(page: Page): Map<string, SlidePlace> {
  const out = new Map<string, SlidePlace>()
  type Point = { x: number; y: number }
  const walk = (els: CanvasElement[], onSlide: (p: Point) => Point, turned: number) => {
    for (const el of els) {
      const half = { x: el.width / 2, y: el.height / 2 }
      const own = { x: el.x + half.x, y: el.y + half.y }
      const centre = onSlide(own)
      out.set(el.id, { x: centre.x - half.x, y: centre.y - half.y, turned })
      if (el.type === 'group')
        walk(
          el.children,
          (p) => onSlide(rotatePoint({ x: p.x + el.x, y: p.y + el.y }, own, el.rotation)),
          turned + el.rotation,
        )
    }
  }
  walk(page.elements, (p) => p, 0)
  return out
}

/** the effect an animation plays as its preset; undefined: as its own effect */
export function presetEffect(
  a: Preset,
): (MotionEffect & ReturnType<PptxPlayerModule['presetMotion']>) | undefined {
  const own = playsPreset(a) ? player?.presetMotion(a) : undefined
  if (!own) return undefined
  const { kind, duration, reduced } = effectOf(a.effect)
  return {
    id: a.effect,
    kind,
    duration,
    easing: 'linear',
    // an emphasis that stays (Transparency) shows its end, as a motion path does
    reduced: kind === 'emphasis' ? 'final' : reduced,
    pptx: null,
    video: 'exact',
    ...own,
  }
}
