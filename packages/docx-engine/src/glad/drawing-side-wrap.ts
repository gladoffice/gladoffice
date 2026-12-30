// SPDX-License-Identifier: Apache-2.0
// Which side of the column a square-wrapped anchored drawing floats to, so the body
// text flows beside it as in Word (docs/spec/docs-word-fidelity.md, 1).
import {
  DEFAULT_WRAP_DIST_EMU,
  EMU_PER_TWIP,
  MIN_WRAP_SLIVER_EMU,
  type DrawingAnchorMeta,
} from '../parse-drawing-geometry'
import { EMU_PER_PX } from '../parse-xml-text'
import type { SectionSettings } from '../types'
import type { AnchorPlacement } from './model'

export interface SideWrap {
  wrapSide: 'left' | 'right'
  /** distance of the drawing from that column edge (negative when it protrudes) */
  wrapEdgePx: number
  /** text clearance on the drawing's text side */
  wrapGapPx: number
  /** a centred drawing (wp:align center) floated at its centred place: Word's Square
   *  wrap, not a left or right one, for the Wrap Text control */
  wrapCentered?: true
}

/**
 * The side with less room, when the other side keeps a usable column; undefined for
 * a drawing that is not side-wrapped in a single-column section, or leaves no room.
 * Shared by text boxes and by SmartArt and charts beside their paragraph's text.
 */
export function sideWrapOf(
  meta: DrawingAnchorMeta,
  widthEmu: number | undefined,
  sect: SectionSettings | undefined,
): SideWrap | undefined {
  if (meta.noWrap || meta.topBottom) return undefined
  if (!sect || sect.columns > 1 || meta.relV === 'page' || meta.relV === 'margin') return undefined
  if (widthEmu === undefined || widthEmu <= 0) return undefined
  const colWEmu = (sect.pageWidth - sect.marginLeft - sect.marginRight) * EMU_PER_TWIP
  // a centred drawing floats on the side Word fills first, at its centred place
  const xEmu =
    meta.alignH === 'right' || meta.alignH === 'outside'
      ? colWEmu - widthEmu
      : meta.alignH === 'left' || meta.alignH === 'inside'
        ? 0
        : meta.alignH === 'center'
          ? (colWEmu - widthEmu) / 2
          : (meta.offsetXEmu ?? 0)
  const distL = meta.distLEmu ?? DEFAULT_WRAP_DIST_EMU
  const distR = meta.distREmu ?? DEFAULT_WRAP_DIST_EMU
  const leftGap = xEmu - distL
  const rightGap = colWEmu - xEmu - widthEmu - distR
  const side = leftGap >= rightGap ? 'right' : 'left'
  if ((side === 'right' ? leftGap : rightGap) < MIN_WRAP_SLIVER_EMU) return undefined
  return {
    wrapSide: side,
    wrapEdgePx: (side === 'right' ? colWEmu - xEmu - widthEmu : xEmu) / EMU_PER_PX,
    wrapGapPx: (side === 'right' ? distL : distR) / EMU_PER_PX,
    ...(meta.alignH === 'center' ? { wrapCentered: true as const } : {}),
  }
}

/**
 * Places an anchored drawing that shares its paragraph with text: at its anchor offsets,
 * over the text (wrapNone, behind text) or floated to a column side (square wrap).
 * Top-and-bottom and multi-column anchors keep the flow: text first, drawing below.
 */
export function placeAnchoredDrawing(
  target: AnchorPlacement,
  meta: DrawingAnchorMeta,
  sect: SectionSettings | undefined,
): void {
  if (!meta.anchored) return
  target.offsetXEmu = meta.offsetXEmu
  target.offsetYEmu = meta.offsetYEmu
  if (meta.noWrap) target.floating = true
  else Object.assign(target, sideWrapOf(meta, meta.extentXEmu, sect))
}
