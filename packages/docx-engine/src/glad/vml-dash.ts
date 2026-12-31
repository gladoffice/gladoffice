// SPDX-License-Identifier: Apache-2.0
import { attrsOf, findChild, type XNode } from '../xml-utils'

/** v:stroke dashstyle names in line widths, the patterns of a:prstDash */
const DASHES: Record<string, string> = {
  shortdash: '3 1',
  shortdot: '1 1',
  shortdashdot: '3 1 1 1',
  shortdashdotdot: '3 1 1 1 1 1',
  dot: '1 3',
  dash: '4 3',
  longdash: '8 3',
  dashdot: '4 3 1 3',
  longdashdot: '8 3 1 3',
  longdashdotdot: '8 3 1 3 1 3',
}

/** the stroke-dasharray of a VML stroke, named or as Word's own list ("1 1") */
export function vmlDashArray(dashstyle: string | undefined, width: number): string | undefined {
  const pattern = DASHES[dashstyle?.toLowerCase() ?? ''] ?? dashstyle
  if (!pattern || !/^\d+( \d+)+$/.test(pattern)) return undefined
  return pattern
    .split(' ')
    .map((n) => Math.round(Number(n) * width * 100) / 100)
    .join(' ')
}

/** the frame of a VML text box with a dashed stroke */
export function vmlBorderDash(shape: XNode): 'dashed' | 'dotted' | undefined {
  const style = attrsOf(findChild(shape, 'v:stroke') ?? {})['dashstyle']
  if (!vmlDashArray(style, 1)) return undefined
  return /^(?:short)?dot$|^1 /i.test(style!) ? 'dotted' : 'dashed'
}
