// SPDX-License-Identifier: Apache-2.0
import type { Transaction } from '@tiptap/pm/state'
import type { StepMap } from '@tiptap/pm/transform'

export interface Range {
  from: number
  to: number
}

/**
 * Ranges carried through the steps that follow them. A step before or behind them all, as each
 * one of a Replace All is, costs the same however many they are: every range through every later
 * step took a minute at 14,400 hits.
 */
export function createCarriedRanges<T extends Range>() {
  let ranges: T[] = []
  // a step before them all moves them together: `base` is still to be added to each
  let base = 0
  let min = Infinity
  let max = -Infinity
  const bound = ({ from, to }: Range) => {
    min = Math.min(min, from, to)
    max = Math.max(max, from, to)
  }
  const settled = (): T[] => {
    for (const range of ranges) {
      range.from += base
      range.to += base
    }
    base = 0
    return ranges
  }
  return {
    carry(map: StepMap): void {
      let start = Infinity
      let end = 0
      let shift = 0
      map.forEach((oldFrom, oldTo, from, to) => {
        start = Math.min(start, oldFrom)
        end = oldTo
        shift += to - from - (oldTo - oldFrom)
      })
      if (start >= max) return
      if (end <= min) {
        base += shift
        min += shift
        max += shift
        return
      }
      min = Infinity
      max = -Infinity
      for (const range of settled()) {
        range.from = map.map(range.from, 1)
        range.to = map.map(range.to, -1)
        bound(range)
      }
    },
    add(range: T): void {
      bound(range)
      range.from -= base
      range.to -= base
      ranges.push(range)
    },
    some: (): boolean => ranges.length > 0,
    holds: (from: number, to: number): boolean =>
      from >= min &&
      to <= max &&
      ranges.some((range) => range.from + base <= from && range.to + base >= to),
    /** the ranges as they stand now, handed over */
    take(): T[] {
      const taken = settled()
      ranges = []
      min = Infinity
      max = -Infinity
      return taken
    },
  }
}

/** What each step changed, in the last document; null when one says no place (a document attribute). */
export function changedRanges(transactions: readonly Transaction[]): Range[] | null {
  const ranges = createCarriedRanges()
  for (const tr of transactions)
    for (const [i, step] of tr.steps.entries()) {
      const map = tr.mapping.maps[i]!
      ranges.carry(map)
      let moved = false
      map.forEach((_oldFrom, _oldTo, from, to) => {
        moved = true
        ranges.add({ from, to })
      })
      if (moved) continue
      // mark and attribute steps leave positions alone but change the nodes
      const { from, to, pos } = step as { from?: number; to?: number; pos?: number }
      if (from !== undefined && to !== undefined) ranges.add({ from, to })
      else if (pos !== undefined) ranges.add({ from: pos, to: pos + 1 })
      else return null
    }
  return ranges.take()
}
