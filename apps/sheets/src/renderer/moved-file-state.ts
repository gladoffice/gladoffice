// SPDX-License-Identifier: Apache-2.0
// What the file says of a sheet, where the rows, columns and blocks moved since have put it: a
// large sheet can be edited before its last part is read.
import type { IRange } from '@univerjs/core'
import {
  moveFormula,
  moveLocation,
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

const nameIn = ({ file }: LazyWorkbookState, id: string) =>
  file.sheets.find((sheet) => sheet.id === id)?.name ?? ''

/** Everything of the session that moved cells, in the names the file has. */
const movesOf = (state: LazyWorkbookState) =>
  [...state.editJournal.structuralOps].flatMap(([id, ops]) =>
    ops.flatMap((op): Move | [] => moveOf(op, nameIn(state, id)) ?? []),
  )

/** What a link of the sheet `home` opens after `move`: a place of this workbook starts with `#`. */
export const targetAfter = <Target extends string | null>(
  target: Target,
  home: string,
  move: Move,
): Target =>
  target?.startsWith('#') ? (`#${moveLocation(target.slice(1), home, move)}` as Target) : target

/** What a link of the file opens now. */
export const targetNow = (state: LazyWorkbookState, sheetId: string, target: string): string =>
  target.startsWith('#')
    ? movesOf(state).reduce((now, move) => targetAfter(now, nameIn(state, sheetId), move), target)
    : target

/** A formula of the file that names its sheets, after everything that moved cells. */
export const formulaNow = (state: LazyWorkbookState, formula: string): string =>
  movesOf(state).reduce((now, move) => moveFormula(now, '', move), formula)

/** The file's conditional formats or validations after everything that moved cells. */
export function rulesNow<
  Kept extends { readonly ranges: readonly Area[]; readonly formulas: readonly string[] },
>(state: LazyWorkbookState, sheetId: string, kind: Rule['kind'], rules: readonly Kept[]): Kept[] {
  return movesOf(state).reduce<Kept[]>(
    (current, move) =>
      current.flatMap((rule) =>
        moveRule(
          { kind, ranges: rule.ranges.map(areaText).join(' '), formulas: rule.formulas },
          nameIn(state, sheetId),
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
