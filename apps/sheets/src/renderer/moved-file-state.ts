// SPDX-License-Identifier: Apache-2.0
// What the file says of a sheet, where the rows, columns and blocks moved since have put it: a
// large sheet can be edited before its last part is read.
import type { IRange } from '@univerjs/core'
import {
  moveRange,
  moveRule,
  type Area,
  type Move,
  type Rule,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { areaText, moveExactRanges, moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { StructuralJournalOp } from './edit-journal'
import type { LazyWorkbookState } from './univer-state'

/** Allow-edit ranges after `ops` of their sheet; one whose cells are all deleted goes. */
export function mapProtectedRanges<Range extends { readonly sqref: string }>(
  ranges: readonly Range[],
  ops: readonly StructuralJournalOp[],
): Range[] {
  return ranges.flatMap((range) => {
    let sqref: string | null = range.sqref
    for (const op of ops) {
      const move = moveOf(op, 'here')
      if (move && sqref !== null) sqref = moveExactRanges(sqref, 'here', move)
    }
    return sqref === null ? [] : [{ ...range, sqref }]
  })
}

/** The place of the file's filter after `op`: a filter taken away shows the rows it hid. */
export function mapFilterRange<Origin extends { readonly range: IRange }>(
  origin: Origin,
  op: StructuralJournalOp,
): Origin {
  const move = moveOf(op, 'here')
  const ref = move && moveRange(areaText(origin.range), 'here', move)
  return ref ? { ...origin, range: { ...parseRange(ref) } } : origin
}

/** The file's conditional formats or validations after everything that moved cells. */
export function rulesNow<
  Kept extends { readonly ranges: readonly Area[]; readonly formulas: readonly string[] },
>(
  { file, editJournal }: LazyWorkbookState,
  sheetId: string,
  kind: Rule['kind'],
  rules: readonly Kept[],
): Kept[] {
  const nameOf = (id: string) => file.sheets.find((sheet) => sheet.id === id)?.name ?? ''
  const moves = [...editJournal.structuralOps].flatMap(([id, ops]) =>
    ops.flatMap((op): Move | [] => moveOf(op, nameOf(id)) ?? []),
  )
  return moves.reduce<Kept[]>(
    (current, move) =>
      current.flatMap((rule) =>
        moveRule(
          { kind, ranges: rule.ranges.map(areaText).join(' '), formulas: rule.formulas },
          nameOf(sheetId),
          move,
        ).map(({ ranges, formulas }) => ({
          ...rule,
          ranges: ranges.split(' ').map((ref) => ({ ...parseRange(ref) })),
          formulas: [...formulas],
        })),
      ),
    [...rules],
  )
}
