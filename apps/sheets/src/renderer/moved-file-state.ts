// SPDX-License-Identifier: Apache-2.0
// What the file says of a sheet, where the rows, columns and blocks moved since have put it: a
// large sheet can be edited before its last part is read.
import type { IRange } from '@univerjs/core'
import {
  areasOf,
  areaText,
  moveLocation,
  moveRange,
  moveRule,
  type Area,
  type Move,
  type Rule,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveExactRanges, moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { StructuralJournalOp } from './edit-journal'
import { operationsOf } from './edit-journal-moves'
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

/** The sheet `own` and everything of the session that moved cells, in the names the file has: ''
 *  for a sheet of the session, whose moves only its own rules follow. */
export const movesFor = (state: LazyWorkbookState, own: string) => {
  const { sheets, structuralOps } = state.editJournal
  const nameOf = (id: string) =>
    nameIn(state, id) || (id === own ? '' : (sheets.added.get(id)?.name ?? ''))
  return {
    sheet: nameIn(state, own),
    moves: operationsOf(state.editJournal, structuralOps.keys()).flatMap(
      ({ sheetId, op }): Move | [] => {
        const sheet = nameIn(state, sheetId)
        if (!sheet && sheetId !== own) return []
        const leaves = op.kind === 'move-range' && op.toSheet !== undefined
        return moveOf(leaves ? { ...op, toSheet: nameOf(op.toSheet!) } : op, sheet) ?? []
      },
    ),
  }
}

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
    ? movesFor(state, sheetId).moves.reduce(
        (now, move) => targetAfter(now, nameIn(state, sheetId), move),
        target,
      )
    : target

/** A rule of the grid after the moves: none when its cells are gone, more than one when they come
 *  to read differently; undefined when the moves change nothing. */
export function movedRule(
  ranges: readonly Area[],
  formulas: readonly string[],
  sheet: string,
  moves: readonly Move[],
): { ranges: Area[]; formulas: string[] }[] | undefined {
  // the grid counts the formulas of formats too from the first cell of the first range
  const rule: Rule = { kind: 'validation', ranges: ranges.map(areaText).join(' '), formulas }
  const parts = moves.reduce<Rule[]>(
    (rules, move) => rules.flatMap((part) => moveRule(part, sheet, move)),
    [rule],
  )
  if (JSON.stringify(parts) === JSON.stringify([rule])) return undefined
  return parts.map((part) => ({ ranges: areasOf(part.ranges), formulas: [...part.formulas] }))
}

/** The file's validations after everything that moved cells. */
export function validationsNow<
  Kept extends { readonly ranges: readonly Area[]; readonly formulas: readonly string[] },
>(state: LazyWorkbookState, sheetId: string, rules: readonly Kept[]): Kept[] {
  const { sheet, moves } = movesFor(state, sheetId)
  return rules.flatMap(
    (rule) =>
      movedRule(rule.ranges, rule.formulas, sheet, moves)?.map((part) => ({
        ...rule,
        ...part,
      })) ?? [rule],
  )
}
