// SPDX-License-Identifier: Apache-2.0
// Living pictures in the HTML export (docs/spec/living-photo.md, 5, The website): the page
// carries the Living Photo runtime only when one plays on it. The photo and its masks are
// files of the export, which the runtime takes from the picture's own <img>s, so whatever
// moves a page or puts its files inline moves them too.
import type { LivingPlan, LivingRuntime } from '@gladoffice/living-photo'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import type { Timeline } from '../../animation/timeline'
import { livingStep } from '../../animation/living'
import type { ArtboardDocument, CanvasElement } from '../../types'
import { forEachElement } from '../../utils/pages'

let source: string | undefined

/** the masks of a picture that plays; undefined for every other element */
export const livingMasks = (el: CanvasElement | undefined): string | undefined =>
  FEATURE_LIVING && el?.type === 'image' && livingStep(el) ? el.living?.masks : undefined

/** loads the runtime's text for a document with a living picture (once) */
export async function loadLivingSource(doc: ArtboardDocument): Promise<void> {
  if (!FEATURE_LIVING || source) return
  let any = false
  for (const page of doc.pages)
    forEachElement(page, (el) => void (any ||= el.type === 'image' && !!livingStep(el)))
  if (any) source = (await import('@gladoffice/living-photo/runtime')).LIVING_SOURCE
}

/** the plans without the photo and masks: the page's markup has them (changed in place) */
export function withoutLivingFiles(timeline: Timeline): Timeline {
  for (const s of timeline.loops ?? [])
    if (s.lp) {
      const { m: _masks, ...lp } = s.lp
      s.lp = { ...lp, src: '' }
    }
  return timeline
}

/** the picture's box ready for the live canvas: no still, its masks as an image never shown */
export function livingBox(box: Element, masks: string | undefined): void {
  box.replaceChildren()
  if (!masks) return
  const img = box.ownerDocument.createElement('img')
  img.setAttribute('src', masks)
  img.setAttribute('alt', '')
  img.setAttribute('loading', 'lazy')
  // inline: the page's own rule shows every img as a block
  img.setAttribute('style', 'display:none')
  box.append(img)
}

/**
 * The runtime as the page's pieces call it. Self-contained: serialized into the page. The
 * photo is the box's sibling; where the page's CSS fits it to a box of another shape (a
 * website's narrower widths), the part it shows is worked out from it, again on a resize.
 */
export function livingOnPage(runtime: LivingRuntime): Pick<LivingRuntime, 'mount'> {
  return {
    mount(box, plan, local, paused) {
      const photo = box.parentElement!.querySelector('img')!
      const masks = box.querySelector('img')
      const own: LivingPlan = { ...plan, src: photo.currentSrc || photo.src }
      if (masks) own.m = masks.src
      const fit = () => {
        const { naturalWidth: w, naturalHeight: h, offsetWidth: W, offsetHeight: H } = photo
        const css = getComputedStyle(photo)
        if (!w || !h || !W || !H || css.objectFit !== 'cover') return
        const s = Math.max(W / w, H / h)
        const at = css.objectPosition.split(' ').map((v) => parseFloat(v) / 100)
        const cw = W / (w * s)
        const ch = H / (h * s)
        own.cr = [(1 - cw) * at[0]!, (1 - ch) * at[1]!, cw, ch]
      }
      fit()
      photo.addEventListener('load', fit)
      addEventListener('resize', fit)
      const live = runtime.mount(box, own, local, paused)
      return {
        a: live.a,
        u() {
          photo.removeEventListener('load', fit)
          removeEventListener('resize', fit)
          live.u()
        },
      }
    },
  }
}

/** the script that makes `motionLiving`; '' before the runtime's text has loaded */
export const livingScript = (): string =>
  source ? `var motionLiving = (${livingOnPage.toString()})((${source})());\n` : ''
