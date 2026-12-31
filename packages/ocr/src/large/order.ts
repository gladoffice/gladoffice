// SPDX-License-Identifier: Apache-2.0
// The reading order of a page's text regions (docs/spec/native-compute.md, OCR with the large
// model): blocks of lines, a line's regions from left to right (right to left in Arabic).

export interface Placed {
  x0: number
  y0: number
  x1: number
  y1: number
}

const heightOf = (box: Placed) => box.y1 - box.y0
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!

/**
 * The widest empty strip across `boxes` and what lies on its two sides; `start` and `end` name
 * the axis.
 */
function widestGap<T extends Placed>(boxes: readonly T[], start: 'x0' | 'y0', end: 'x1' | 'y1') {
  const sorted = [...boxes].sort((a, b) => a[start] - b[start])
  let reach = sorted[0]![end]
  let gap = 0
  let cut = 0
  sorted.forEach((box, i) => {
    if (box[start] - reach > gap) {
      gap = box[start] - reach
      cut = i
    }
    reach = Math.max(reach, box[end])
  })
  return { gap, before: sorted.slice(0, cut), after: sorted.slice(cut) }
}

/** running text: some lines, mostly long ones; a table's columns are not */
const isProse = (boxes: readonly Placed[], height: number) =>
  boxes.length > 2 && median(boxes.map((b) => b.x1 - b.x0)) > 8 * height

function linesOf<T extends Placed>(boxes: readonly T[], rightToLeft: boolean): T[][] {
  const middle = (b: Placed) => (b.y0 + b.y1) / 2
  const lines: T[][] = []
  for (const box of [...boxes].sort((a, b) => middle(a) - middle(b))) {
    const last = lines.at(-1)?.at(-1)
    const same = last && middle(box) - middle(last) < Math.min(heightOf(box), heightOf(last)) / 2
    if (same) lines.at(-1)!.push(box)
    else lines.push([box])
  }
  for (const line of lines) line.sort((a, b) => (rightToLeft ? b.x1 - a.x1 : a.x0 - b.x0))
  return lines
}

/** `boxes` as blocks of lines, in reading order. */
export function readingOrder<T extends Placed>(boxes: readonly T[], rightToLeft = false): T[][][] {
  if (!boxes.length) return []
  const height = median(boxes.map(heightOf))
  const sides = widestGap(boxes, 'x0', 'x1')
  if (sides.gap > height && isProse(sides.before, height) && isProse(sides.after, height)) {
    const columns = [sides.before, sides.after]
    if (rightToLeft) columns.reverse()
    return columns.flatMap((column) => readingOrder(column, rightToLeft))
  }
  const bands = widestGap(boxes, 'y0', 'y1')
  if (bands.gap > height)
    return [...readingOrder(bands.before, rightToLeft), ...readingOrder(bands.after, rightToLeft)]
  return [linesOf(boxes, rightToLeft)]
}
