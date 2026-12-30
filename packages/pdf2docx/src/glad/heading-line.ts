// SPDX-License-Identifier: Apache-2.0
import type { Line } from '../ir'

const drawn = (line: Line) => line.spans.filter((s) => s.text.trim())
const size = (line: Line) => Math.max(0, ...drawn(line).map((s) => s.fontSize))
const bold = (line: Line) => drawn(line).every((s) => s.bold)

/**
 * whether one of two lines is a heading and the other is not: bold as a whole, and larger. On a
 * page of short paragraphs every gap is as wide as the median, so the gaps do not tell.
 */
export function headingMeetsText(prev: Line, cur: Line): boolean {
  if (bold(prev) === bold(cur)) return false
  const [heading, text] = bold(cur) ? [cur, prev] : [prev, cur]
  return size(heading) >= 1.1 * size(text)
}
