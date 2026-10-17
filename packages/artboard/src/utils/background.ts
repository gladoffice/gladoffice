// SPDX-License-Identifier: Apache-2.0
/**
 * Format Background (docs/spec/editors.md): a page's fill, its picture and the master's
 * background graphics. Pure edits of a page, shared by the editor's commands and the
 * design ops (agent/slide-ops.ts).
 */
import type { Fill, Page } from '../types'

/** Hide background graphics: the shapes a PowerPoint master or layout drew */
export function hideBackgroundGraphics(page: Page, hidden: boolean): void {
  for (const el of page.elements) if (el.master) el.hidden = hidden
}

/** Reset background: white, no picture, background graphics shown */
export function resetBackground(page: Page): void {
  page.background = '#ffffff'
  delete page.backgroundImage
  hideBackgroundGraphics(page, false)
}

/** Apply to all: `page` gets the background, picture and graphics setting of `from` */
export function copyBackground(from: Page, page: Page): void {
  if (page === from) return
  const hide = from.elements.some((el) => el.master && el.hidden)
  // a plain copy: the source may be a draft (a proxy)
  page.background = JSON.parse(JSON.stringify(from.background)) as Fill
  if (from.backgroundImage) page.backgroundImage = { ...from.backgroundImage }
  else delete page.backgroundImage
  hideBackgroundGraphics(page, hide)
}
