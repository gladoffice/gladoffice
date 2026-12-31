// SPDX-License-Identifier: Apache-2.0
import { planRowSplit, type TableRowBox } from '@gladoffice/docs-core/pagination'

/** The split of a row without footnotes: `first` px on its page, `next()` on each later one. */
export function planRow(row: TableRowBox, first: number, contentH: number, next: () => number) {
  let room = first
  const turn = () => {
    room = next()
  }
  const plan = planRowSplit(
    row,
    [],
    () => room,
    contentH,
    turn,
    () => room >= contentH - 0.5,
  )
  if (!plan || plan === 'nofit') return plan
  const { lastFragment, target, rules } = plan
  return { lastFragment, target, rules }
}
