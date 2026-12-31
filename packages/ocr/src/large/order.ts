// SPDX-License-Identifier: Apache-2.0
// The reading order of a page's text regions (docs/spec/native-compute.md, OCR with the large
// model): blocks of lines, a line's regions from left to right (right to left in Arabic), the
// columns of vertical text from right to left.

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
export interface Placed extends Box {
  /** the height of its letters, which a slanted line's box says nothing of */
  size: number
  vertical?: boolean
}
interface Item<T> extends Box {
  size: number
  of: T
}

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!

/** The widest empty strip across `items` and what lies on its two sides, along one axis. */
function widestGap<T>(items: readonly Item<T>[], start: 'x0' | 'y0', end: 'x1' | 'y1') {
  const sorted = [...items].sort((a, b) => a[start] - b[start])
  let reach = sorted[0]![end]
  let gap = 0
  let cut = 0
  sorted.forEach((item, i) => {
    if (item[start] - reach > gap) {
      gap = item[start] - reach
      cut = i
    }
    reach = Math.max(reach, item[end])
  })
  return { gap, before: sorted.slice(0, cut), after: sorted.slice(cut) }
}

/** running text: some lines, mostly long ones; a table's columns are not */
const isProse = <T>(items: readonly Item<T>[], size: number) =>
  items.length > 2 && median(items.map((b) => b.x1 - b.x0)) > 8 * size

function linesOf<T>(items: readonly Item<T>[], rightToLeft: boolean): Item<T>[][] {
  const middle = (b: Box) => (b.y0 + b.y1) / 2
  const lines: Item<T>[][] = []
  for (const item of [...items].sort((a, b) => middle(a) - middle(b))) {
    const last = lines.at(-1)?.at(-1)
    if (last && middle(item) - middle(last) < Math.min(item.size, last.size) / 2)
      lines.at(-1)!.push(item)
    else lines.push([item])
  }
  for (const line of lines) line.sort((a, b) => (rightToLeft ? b.x1 - a.x1 : a.x0 - b.x0))
  return lines
}

function blocksOf<T>(items: readonly Item<T>[], rightToLeft: boolean): Item<T>[][][] {
  if (!items.length) return []
  const size = median(items.map((item) => item.size))
  const sides = widestGap(items, 'x0', 'x1')
  if (sides.gap > size && isProse(sides.before, size) && isProse(sides.after, size)) {
    const columns = [sides.before, sides.after]
    if (rightToLeft) columns.reverse()
    return columns.flatMap((column) => blocksOf(column, rightToLeft))
  }
  const bands = widestGap(items, 'y0', 'y1')
  if (bands.gap > size)
    return [bands.before, bands.after].flatMap((band) => blocksOf(band, rightToLeft))
  return [linesOf(items, rightToLeft)]
}

/** `boxes` as blocks of lines, in reading order; vertical text after the level text. */
export function readingOrder<T extends Placed>(boxes: readonly T[], rightToLeft = false): T[][][] {
  const level = boxes.filter((b) => !b.vertical).map((of) => ({ ...of, of }))
  // a page of columns turned a quarter to the left is a page of lines
  const columns = boxes
    .filter((b) => b.vertical)
    .map((of) => ({ x0: of.y0, x1: of.y1, y0: -of.x1, y1: -of.x0, size: of.size, of }))
  return [...blocksOf(level, rightToLeft), ...blocksOf(columns, false)].map((block) =>
    block.map((line) => line.map((item) => item.of)),
  )
}
