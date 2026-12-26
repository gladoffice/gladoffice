// SPDX-License-Identifier: Apache-2.0
import { romanValue } from '../analyze/footnotes'
import { maxOf, minOf, rectCenterX, type Rect } from '../geometry'

export function alignedNumbers(lines: { page: number; box: Rect }[], tolerance: number) {
  const aligned = (xs: number[]) => maxOf(xs) - minOf(xs) <= tolerance
  return [0, 1].every((side) => {
    const boxes = lines.filter((l) => l.page % 2 === side).map((l) => l.box)
    return (
      aligned(boxes.map((b) => b.x0)) ||
      aligned(boxes.map(rectCenterX)) ||
      aligned(boxes.map((b) => b.x1))
    )
  })
}

/** The lines whose number counts with the pages: another page has the same offset */
export function countingLines<L extends { page: number }>(
  lines: readonly L[],
  textOf: (line: L) => string,
  numbersIn: (text: string) => { value: number }[],
): L[] {
  const offsets = (line: L): number[] => {
    const text = textOf(line).toLowerCase()
    const roman = romanValue(text.replace(/[^a-z]/g, ''))
    const values = roman === null ? numbersIn(text).map((n) => n.value) : [roman]
    return values.map((value) => value - line.page)
  }
  const pagesAt = new Map<number, Set<number>>()
  for (const line of lines)
    for (const o of offsets(line)) pagesAt.set(o, (pagesAt.get(o) ?? new Set()).add(line.page))
  return lines.filter((line) => offsets(line).some((o) => pagesAt.get(o)!.size > 1))
}
