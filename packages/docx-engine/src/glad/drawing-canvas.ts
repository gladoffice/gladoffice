// SPDX-License-Identifier: Apache-2.0
// Drawing canvases (wpc:wpc), line strokes and cell-anchored pictures, as Word draws them
// (spec docs-word-fidelity 7).
import { colorNodeHex, type DrawingAnchorMeta } from '../parse-drawing-geometry'
import { EMU_PER_PX } from '../parse-xml-text'
import type { Run, TextboxDisplay, ThemeColors } from '../types'
import { attrsOf, childrenOf, findChild, type XNode } from '../xml-utils'

const emuToPx = (emu: number): number => Math.round((emu / EMU_PER_PX) * 100) / 100

/**
 * The canvas background (wpc:bg fill) and outline (wpc:whole a:ln) as a box
 * over the canvas extent, at the canvas origin; null when it paints nothing.
 */
export function canvasBackgroundBox(
  canvas: XNode,
  meta: DrawingAnchorMeta,
  theme?: ThemeColors | null,
): TextboxDisplay | null {
  const w = meta.extentXEmu ?? 0
  const h = meta.extentYEmu ?? 0
  if (!(w > 0) || !(h > 0)) return null
  const bg = findChild(canvas, 'wpc:bg')
  const fill =
    bg && !findChild(bg, 'a:noFill') ? colorNodeHex(findChild(bg, 'a:solidFill'), theme) : undefined
  const ln = findChild(findChild(canvas, 'wpc:whole') ?? {}, 'a:ln')
  const border =
    ln && !findChild(ln, 'a:noFill') ? colorNodeHex(findChild(ln, 'a:solidFill'), theme) : undefined
  if (!fill && !border) return null
  return {
    paras: [],
    readOnly: true,
    ...(fill ? { fill } : {}),
    ...(border ? { borderColor: border } : {}),
    widthPx: emuToPx(w),
    heightPx: emuToPx(h),
    minHeightPx: emuToPx(h),
    insetTopPx: 0,
    insetRightPx: 0,
    insetBottomPx: 0,
    insetLeftPx: 0,
    offsetXEmu: 0,
    offsetYEmu: 0,
    floating: true,
  }
}

/** a bent or curved connector's own bends and arrowheads */
export function readConnector(
  box: TextboxDisplay,
  prst: string,
  spPr: XNode,
  head: boolean,
  tail: boolean,
): void {
  const adjust: Record<string, number> = {}
  for (const gd of childrenOf(findChild(findChild(spPr, 'a:prstGeom') ?? {}, 'a:avLst') ?? {})) {
    const { name, fmla } = attrsOf(gd)
    if (name && fmla?.startsWith('val ')) adjust[name] = Number(fmla.slice(4))
  }
  box.connector = { prst, adjust, ...(head ? { head } : {}), ...(tail ? { tail } : {}) }
}

/** a line's dash, and room for its stroke: one thicker than the box would be clipped */
export function readLineStroke(
  box: TextboxDisplay,
  ln: XNode | undefined,
  straight: boolean,
): void {
  const dash = attrsOf(findChild(ln ?? {}, 'a:prstDash') ?? {})['val']
  if (dash && dash !== 'solid') box.lineDash = dash
  const stroke = box.borderWidthPx
  const band = Math.ceil((stroke ?? 0) + 2)
  if (!stroke || box.heightPx === undefined || box.heightPx >= band) return
  // a shallow straight line grown this way draws level, not as a diagonal across the new band
  if (straight && box.heightPx <= stroke) delete box.lineDiag
  // about the line's centre: the anchor offset is added later
  box.offsetYEmu = (box.offsetYEmu ?? 0) - Math.round(((band - box.heightPx) / 2) * EMU_PER_PX)
  box.heightPx = band
  if (box.minHeightPx !== undefined) box.minHeightPx = band
}

/** The anchor of a shape in a table cell, by the same rule as cellAnchoredRuns. */
export function cellAnchorMeta(meta: DrawingAnchorMeta): DrawingAnchorMeta {
  if (!meta.anchored || meta.outsideCell) return meta
  const ofPage = (rel: string | undefined) => rel === 'page' || rel === 'margin'
  return {
    ...meta,
    ...(ofPage(meta.relH) ? { relH: 'column' } : {}),
    ...(ofPage(meta.relV) ? { relV: 'paragraph' } : {}),
  }
}

/** wp:align of a shape in its cell */
export function alignInCell(box: TextboxDisplay, meta: DrawingAnchorMeta): void {
  if (meta.outsideCell || meta.offsetXEmu !== undefined) return
  if (meta.alignH === 'center') box.cellAlign = 'center'
  else if (meta.alignH === 'right' || meta.alignH === 'outside') box.cellAlign = 'right'
}

/**
 * Pictures anchored in a table cell with layoutInCell="1": Word lays them out
 * in the cell, so page- and margin-relative offsets measure from the cell
 * (its paragraph and column) instead of the page.
 */
export function cellAnchoredRuns(runs: Run[]): Run[] {
  for (const run of runs) {
    const image = run.image
    if (!image || (!image.relV && !image.relH)) continue
    if (!/<wp:anchor\b[^>]*\slayoutInCell="(?:1|true)"/.test(image.xml)) continue
    delete image.relV
    delete image.relH
  }
  return runs
}
