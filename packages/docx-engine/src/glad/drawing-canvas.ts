// SPDX-License-Identifier: Apache-2.0
// Drawing canvases (wpc:wpc), vertical lines and cell-anchored pictures, as Word draws them
// (spec docs-word-fidelity 7).
import { colorNodeHex, type DrawingAnchorMeta } from '../parse-drawing-geometry'
import { EMU_PER_PX } from '../parse-xml-text'
import type { Run, TextboxDisplay, ThemeColors } from '../types'
import { attrsOf, findChild, type XNode } from '../xml-utils'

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

/**
 * A straight line with no width (Word's vertical connector, a:ext cx 0)
 * drawn as a level line turned a quarter: the box takes the line's length
 * across and a stroke band down, centred on the line. flipV points an arrow
 * up instead of down.
 */
export function turnVerticalLine(box: TextboxDisplay): void {
  const straight = box.prst === 'line' || box.prst === 'lineArrow' || box.prst === 'lineArrowDouble'
  const w0 = box.widthPx ?? 0
  const len = box.heightPx ?? 0
  if (!straight || w0 >= 2 || len <= 12) return
  const band = Math.max(12, Math.ceil((box.lineWidthPx ?? 0) + 2))
  const up = box.flipV === true
  delete box.lineDiag
  delete box.flipH
  delete box.flipV
  box.widthPx = len
  box.heightPx = band
  box.minHeightPx = band
  box.offsetXEmu = (box.offsetXEmu ?? 0) + Math.round(((w0 - len) / 2) * EMU_PER_PX)
  box.offsetYEmu = (box.offsetYEmu ?? 0) + Math.round(((len - band) / 2) * EMU_PER_PX)
  box.rotDeg = ((box.rotDeg ?? 0) + (up ? 270 : 90)) % 360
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

/**
 * Size of a group child in page px: its a:ext mapped through the group
 * transform. Scaling the child's rounded px instead loses everything in
 * groups with tiny child units (chExt 11015 for a 7in group: a 0.7px child
 * rounds to 1px and scales to 635px, fdo69616). Sizes the box builder
 * derived otherwise (stroke bands, autofit) scale as before.
 */
export function scaleGroupChildBox(
  box: TextboxDisplay,
  ext: XNode | undefined,
  ctm: { sx: number; sy: number },
): void {
  const a = attrsOf(ext ?? {})
  const cx = parseInt(a['cx'] ?? '', 10)
  const cy = parseInt(a['cy'] ?? '', 10)
  const fromExt = (px: number | undefined, emu: number) =>
    px !== undefined && Number.isFinite(emu) && px === Math.round(emu / EMU_PER_PX)
  if (ctm.sx !== 1 && box.widthPx !== undefined) {
    box.widthPx = fromExt(box.widthPx, cx)
      ? Math.round((cx * ctm.sx) / EMU_PER_PX)
      : Math.round(box.widthPx * ctm.sx)
  }
  if (ctm.sy !== 1) {
    const exact = Math.round((cy * ctm.sy) / EMU_PER_PX)
    if (box.minHeightPx) {
      box.minHeightPx = fromExt(box.minHeightPx, cy) ? exact : Math.round(box.minHeightPx * ctm.sy)
    }
    if (box.heightPx) {
      box.heightPx = fromExt(box.heightPx, cy) ? exact : Math.round(box.heightPx * ctm.sy)
    }
  }
}
