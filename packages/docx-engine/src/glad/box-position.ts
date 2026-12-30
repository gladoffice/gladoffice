// SPDX-License-Identifier: Apache-2.0
// Text boxes placed on the page or the margins (docs/spec/docs-word-fidelity.md, 7).
import { EMU_PER_TWIP, type DrawingAnchorMeta } from '../parse-drawing-geometry'
import { EMU_PER_PX } from '../parse-xml-text'
import type { SectionSettings, TextboxDisplay } from '../types'

/**
 * A VML shape at the top, centre or bottom of the page or the margins; its offset counts from
 * the top margin. False when its style names no such place.
 */
export function placeByKeyword(
  box: TextboxDisplay,
  posV: string | undefined,
  relV: string,
  sect: SectionSettings,
): boolean {
  if (relV !== 'page' && relV !== 'margin') return false
  if (posV !== 'top' && posV !== 'center' && posV !== 'bottom') return false
  if (box.heightPx === undefined) return false
  const margins = relV === 'page' ? 0 : sect.marginTop + sect.marginBottom
  const room = (sect.pageHeight - margins) * EMU_PER_TWIP - box.heightPx * EMU_PER_PX
  const top = relV === 'page' ? -sect.marginTop * EMU_PER_TWIP : 0
  box.offsetYEmu = Math.round(top + (posV === 'top' ? 0 : posV === 'center' ? room / 2 : room))
  box.pageRelV = true
  box.pageRelVFrom = relV
  return true
}

/**
 * A text-wrapping box at a fixed height of the page. Mostly in a page margin (a contact strip at
 * the page foot) no body text runs beside it: it floats at its place on the anchor's page, as in
 * the flow its offset would count from the anchor paragraph. A top-and-bottom box over the body
 * (`alone` in its paragraph) keeps text out of its band, which the layout places.
 */
export function placeWrappingBox(
  box: TextboxDisplay,
  meta: DrawingAnchorMeta,
  page: SectionSettings | undefined,
  alone: boolean,
): void {
  const height = box.heightPx !== undefined ? box.heightPx * EMU_PER_PX : meta.extentYEmu
  if (meta.noWrap || !page || !height || height < 0) return
  // counts from the body top here (page offsets were rebased)
  const y = meta.offsetYEmu!
  const body = (page.pageHeight - page.marginTop - page.marginBottom) * EMU_PER_TWIP
  const inBody = Math.max(0, Math.min(body, y + height) - Math.max(0, y))
  if (inBody * 2 < height) box.floating = true
  else if (meta.topBottom && alone && page.columns <= 1) {
    const fromTop = meta.relV === 'page' ? page.marginTop * EMU_PER_TWIP : 0
    box.pageBandYPx = Math.round(((box.offsetYEmu ?? 0) + fromTop) / EMU_PER_PX)
  }
}
