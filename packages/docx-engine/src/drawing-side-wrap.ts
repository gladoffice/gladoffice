// SPDX-License-Identifier: Apache-2.0
// Which side of the column a square-wrapped anchored drawing floats to, so the body
// text flows beside it as in Word (docs/spec/docs-word-fidelity.md, 1).
import {
  DEFAULT_WRAP_DIST_EMU,
  EMU_PER_TWIP,
  MIN_WRAP_SLIVER_EMU,
  type DrawingAnchorMeta,
} from './parse-drawing-geometry'
import { EMU_PER_PX } from './parse-xml-text'
import type { SectionSettings } from './types'

export interface SideWrap {
  wrapSide: 'left' | 'right'
  /** distance of the drawing from that column edge (negative when it protrudes) */
  wrapEdgePx: number
  /** text clearance on the drawing's text side */
  wrapGapPx: number
}

/**
 * The side with less room, when the other side keeps a usable column; undefined for
 * a drawing that is not square-wrapped in a single-column section, or leaves no room.
 */
export function sideWrapOf(
  meta: DrawingAnchorMeta,
  widthEmu: number | undefined,
  sect: SectionSettings | undefined,
): SideWrap | undefined {
  if (!meta.anchored || meta.noWrap || meta.topBottom) return undefined
  if (!sect || sect.columns > 1 || meta.relV === 'page' || meta.relV === 'margin') return undefined
  if (meta.alignH === 'center' || widthEmu === undefined || widthEmu <= 0) return undefined
  const colWEmu = (sect.pageWidth - sect.marginLeft - sect.marginRight) * EMU_PER_TWIP
  const xEmu =
    meta.alignH === 'right'
      ? colWEmu - widthEmu
      : meta.alignH === 'left'
        ? 0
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
  }
}
