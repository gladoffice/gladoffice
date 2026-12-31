// SPDX-License-Identifier: Apache-2.0
/**
 * Format Background (docs/spec/editors.md): a page's fill, its picture and the master's
 * background graphics. Pure edits of a page, shared by the editor's commands and the
 * design ops (agent/slide-ops.ts). A fill or picture set by hand marks the page's
 * `custom` with 'background', so a visual style leaves it (utils/custom.ts).
 */
import { hidesGraphics, isFooterBox, masterGraphicsFor } from '../masters/masters'
import type { ArtboardDocument, BackgroundImage, Fill, Page } from '../types'
import { markCustom, unmarkCustom } from './custom'

/** the page's fill, set by hand */
export function setBackgroundFill(page: Page, fill: Fill): void {
  page.background = fill
  markCustom(page, 'background')
}

/** the page's background picture, or none, set by hand */
export function setBackgroundPicture(page: Page, image: BackgroundImage | undefined): void {
  if (image) page.backgroundImage = image
  else delete page.backgroundImage
  markCustom(page, 'background')
}

/** Hide background graphics: the shapes a PowerPoint master or layout drew */
export function hideBackgroundGraphics(doc: ArtboardDocument, page: Page, hidden: boolean): void {
  // a slide that came hiding them has no copies to show
  if (!hidden && page.hidesGraphics && page.layout && !page.elements.some((el) => el.master)) {
    const copies = masterGraphicsFor(doc, page.layout) ?? []
    // those of a slide that shows its layout's footer, which is not this one's
    page.elements.unshift(...copies.filter((el) => !isFooterBox(el)))
  }
  for (const el of page.elements)
    if (el.master) {
      // a save takes a shown one for the master's own only as the master has it
      if (hidden) el.hidden = true
      else delete el.hidden
    }
  if (hidden) page.hidesGraphics = true
  else delete page.hidesGraphics
}

/** Reset background: white, no picture, background graphics shown; no longer the user's own */
export function resetBackground(doc: ArtboardDocument, page: Page): void {
  page.background = '#ffffff'
  delete page.backgroundImage
  hideBackgroundGraphics(doc, page, false)
  unmarkCustom(page, 'background')
}

/** Apply to all: `page` gets the background, picture and graphics setting of `from` */
export function copyBackground(doc: ArtboardDocument, from: Page, page: Page): void {
  markCustom(page, 'background')
  if (page === from) return
  // a plain copy: the source may be a draft (a proxy)
  page.background = JSON.parse(JSON.stringify(from.background)) as Fill
  if (from.backgroundImage) page.backgroundImage = { ...from.backgroundImage }
  else delete page.backgroundImage
  if (from.grain) page.grain = { ...from.grain }
  else delete page.grain
  hideBackgroundGraphics(doc, page, hidesGraphics(from))
}
