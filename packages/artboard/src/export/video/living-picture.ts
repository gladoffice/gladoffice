// SPDX-License-Identifier: Apache-2.0
// One living picture as a video or an animation (docs/spec/living-photo.md, 5): the Living
// Photo panel's "Export as video or animation…" hands the Export dialog a temporary
// one-page document the size of the picture's frame, as long as a whole number of periods,
// so the loop is seamless when the file repeats. Pure: no DOM.
import { PERIOD } from '@gladoffice/living-photo'
import type { ArtboardDocument, ElementAnimation, ImageElement } from '../../types'
import { setEffects } from '../../animation/effects'
import { livingStep } from '../../animation/living'

/** the periods one picture's export plays by default */
export const LIVING_EXPORT_PERIODS = 1

/**
 * A one-page design of `el`'s frame (`el.width` × `el.height`), the picture upright at its
 * origin with its crop, flips, filters, corners and mask, its shadow and every other effect
 * left out; its Living Photo clock kept (or the default period's), and the page lasting
 * `periods` periods. `source` gives the name, the seed, the theme and the fonts; it is not
 * changed.
 */
export function livingPictureDocument(
  source: ArtboardDocument,
  el: ImageElement,
  periods = LIVING_EXPORT_PERIODS,
): ArtboardDocument {
  const step: ElementAnimation = {
    ...(livingStep(el) ?? {
      effect: 'living-photo',
      trigger: 'loop',
      duration: PERIOD.default,
      delay: 0,
      order: 0,
      params: { still: 0 },
    }),
    delay: 0,
  }
  // a plain copy (the editor's elements are reactive proxies, which structuredClone refuses)
  const picture = JSON.parse(JSON.stringify({ ...el, x: 0, y: 0, rotation: 0 })) as ImageElement
  delete picture.shadow
  delete picture.time
  delete picture.link
  setEffects(picture, [JSON.parse(JSON.stringify(step)) as ElementAnimation])
  const n = Math.max(1, Math.round(periods))
  return {
    schema: source.schema,
    id: source.id,
    name: el.name ? `${source.name} ${el.name}` : source.name,
    width: el.width,
    height: el.height,
    kind: 'design',
    pages: [
      {
        id: 'living-photo',
        background: '#ffffff',
        elements: [picture],
        advanceAfter: n * step.duration,
      },
    ],
    ...(source.theme ? { theme: source.theme } : {}),
    ...(source.design ? { design: source.design } : {}),
    ...(source.template ? { template: source.template } : {}),
    ...(source.motion?.seed ? { motion: { seed: source.motion.seed } } : {}),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  }
}
