// SPDX-License-Identifier: Apache-2.0
// What the file says of a sheet, where the rows, columns and blocks moved since have put it: a
// large sheet can be edited before its last part is read.
import type { IRange } from '@univerjs/core'
import {
  areasOf,
  areaText,
  moveFormula,
  moveLocation,
  moveRange,
  moveRule,
  type Area,
  type Move,
  type Rule,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  moveExactRanges,
  moveOf,
  REMOVED_SHEET,
} from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { resolveDuplicateSource, type StructuralJournalOp } from './edit-journal'
import { givers, operationsOf } from './edit-journal-moves'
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

/** The name the sheet has now; one that is deleted has a name no other can get. */
export function nameNow({ file, editJournal }: LazyWorkbookState, id: string): string {
  const { added, removed, renamed } = editJournal.sheets
  if (removed.has(id)) return `${REMOVED_SHEET}${id}`
  const own = renamed.get(id) ?? added.get(id)?.name
  return own ?? file.sheets.find((sheet) => sheet.id === id)?.name ?? ''
}

interface MoveNow {
  readonly move: Move
  readonly op?: StructuralJournalOp
  readonly sheetId?: string
}

/** Everything of the session that changes what the file's formulas say, in the order of the save:
 *  the names come first, so every move has the names of now. */
export function movesNow(state: LazyWorkbookState): MoveNow[] {
  const { editJournal, file } = state
  const { sheets, structuralOps } = editJournal
  const renames = file.sheets.filter(({ id, name }) => nameNow(state, id) !== name)
  const spare = (at: number) => `GladOffice?rename?${at}`
  // by a name nobody has, as two sheets can have changed names
  const names = [
    ...renames.map(({ name }, at) => ({ sheet: name, newName: spare(at) })),
    ...renames.map(({ id }, at) => ({ sheet: spare(at), newName: nameNow(state, id) })),
  ]
  const gone = file.sheets.filter(({ id }) => sheets.removed.has(id))
  const tabs = file.sheets.map(({ id }) => nameNow(state, id))
  return [
    ...names.map((name) => ({ move: { kind: 'rename' as const, ...name } })),
    ...operationsOf(editJournal, structuralOps.keys()).flatMap(({ sheetId, op }) => {
      const leaves = op.kind === 'move-range' && op.toSheet !== undefined
      const named = leaves ? { ...op, toSheet: nameNow(state, op.toSheet!) } : op
      const move = moveOf(named, nameNow(state, sheetId))
      return move ? [{ move, op, sheetId }] : []
    }),
    ...gone.map(({ id }) => ({
      move: { kind: 'remove-sheet' as const, sheet: nameNow(state, id), sheets: tabs },
    })),
  ]
}

/** The sheet `own` and those moves, in the names of now. */
export const movesFor = (state: LazyWorkbookState, own: string) => ({
  sheet: nameNow(state, own),
  moves: movesNow(state).map(({ move }) => move),
})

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
    ? movesNow(state).reduce(
        (now, { move }) => targetAfter(now, nameNow(state, sheetId), move),
        target,
      )
    : target

/** A formula of the file that names its sheets, after everything that moved cells. */
export const formulaNow = (state: LazyWorkbookState, formula: string): string =>
  movesNow(state).reduce((now, { move }) => moveFormula(now, '', move), formula)

export type RuleStep = Move | ((rule: Rule, format: boolean) => Rule[])

/** A rule of the grid after the moves: none when its cells are gone, more than one when they come
 *  to read differently; undefined when the moves change nothing. */
export function movedRule(
  ranges: readonly Area[],
  formulas: readonly string[],
  sheet: string,
  moves: readonly RuleStep[],
  format = false,
): { ranges: Area[]; formulas: string[] }[] | undefined {
  // the grid counts the formulas of formats too from the first cell of the first range
  const rule: Rule = { kind: 'validation', ranges: ranges.map(areaText).join(' '), formulas }
  const parts = moves.reduce<Rule[]>(
    (rules, move) =>
      rules.flatMap((part) =>
        typeof move === 'function' ? move(part, format) : moveRule(part, sheet, move),
      ),
    [rule],
  )
  if (parts[0] === rule) return undefined
  if (JSON.stringify(parts) === JSON.stringify([rule])) return undefined
  return parts.map((part) => ({ ranges: areasOf(part.ranges), formulas: [...part.formulas] }))
}

/** The file's sparklines of a sheet where the save has them; those of a copied sheet read it. */
export function fileSparklinesNow(state: LazyWorkbookState, sheetId: string) {
  const { file, editJournal } = state
  const moves = movesNow(state)
  const names = moves.filter(({ move }) => move.kind === 'rename').map(({ move }) => move)
  const originals = new Map(file.sheets.map(({ id, sparklines }) => [id, sparklines]))
  const ids = [...originals.keys(), ...editJournal.sheets.added.keys()]
  // The save copies the original parts after renaming, before replaying the cuts.
  let groups = ids.flatMap((id) => {
    const origin = resolveDuplicateSource(editJournal, id)
    if (origin === undefined) return []
    const sheet = nameNow(state, id)
    const changes: Move[] = [...names]
    if (origin !== id)
      changes.push({ kind: 'rename', sheet: nameNow(state, origin), newName: sheet })
    return (originals.get(origin) ?? []).map((group) => ({
      id,
      group: {
        ...group,
        cells: group.cells.map(({ cell, sourceRef }) => ({
          cell,
          sourceRef: changes.reduce((ref, move) => moveFormula(ref, sheet, move), sourceRef),
        })),
      },
    }))
  })
  const from = givers(editJournal)
  for (const { move, op, sheetId: giver } of moves) {
    if (move.kind === 'rename') continue
    const receivers =
      move.kind === 'block' && op?.kind === 'move-range' && op.toSheet && from.get(op) === giver
        ? ids.filter((id) => editJournal.arrivals.get(id)?.includes(op))
        : []
    const arriving: typeof groups = []
    groups = groups.flatMap(({ id, group }) => {
      const sheet = nameNow(state, id)
      const here =
        move.kind === 'block' && receivers.includes(id) ? { ...move, toSheet: sheet } : move
      const sent: typeof group.cells = []
      const cells = group.cells.flatMap(({ cell, sourceRef }) => {
        const to = moveRange(cell, sheet, here)
        if (to) return [{ cell: to, sourceRef: moveFormula(sourceRef, sheet, here) }]
        if (move.kind === 'block' && id === giver && receivers.length)
          sent.push({
            cell: moveRange(cell, sheet, { ...move, toSheet: sheet })!,
            sourceRef: moveFormula(sourceRef, sheet, move, move.toSheet),
          })
        return []
      })
      if (sent.length)
        for (const receiver of receivers)
          arriving.push({ id: receiver, group: { ...group, cells: sent } })
      return cells.length ? [{ id, group: { ...group, cells } }] : []
    })
    groups.push(...arriving)
  }
  return groups.filter(({ id }) => id === sheetId).map(({ group }) => group)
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
