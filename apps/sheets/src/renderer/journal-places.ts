// SPDX-License-Identifier: Apache-2.0
/// What each record of the journal changed and where, for the AI that reads the workbook
/// (docs/spec/agent-rpc.md, Places).
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { boundsToA1 } from './ai/selection-scope'
import type { EditJournal, JournalEntry, StructuralJournalOp } from './edit-journal'

export interface JournalPlace {
  readonly sheetId: string | null
  readonly what: string
}

/// Every write of the journal says its place: the report that follows it (save-status.ts) tells
/// the AI, which must look at the whole workbook again after a change that said nothing.
export function say(journal: EditJournal, sheetId: string | null, what: string): void {
  journal.said.push({ sheetId, what })
}

export function sayCells(
  journal: EditJournal,
  sheetId: string,
  cells: readonly JournalEntry[],
): void {
  const [first] = cells
  if (!first) return
  const bounds = {
    startRow: first.row,
    endRow: first.row,
    startColumn: first.column,
    endColumn: first.column,
  }
  for (const { row, column } of cells) {
    bounds.startRow = Math.min(bounds.startRow, row)
    bounds.endRow = Math.max(bounds.endRow, row)
    bounds.startColumn = Math.min(bounds.startColumn, column)
    bounds.endColumn = Math.max(bounds.endColumn, column)
  }
  const text = first.hasValue ? String(first.formula ?? first.value ?? '').slice(0, 80) : 'format'
  say(journal, sheetId, `${boundsToA1(bounds)} ${text}`.trim())
}

export function sayStructure(
  journal: EditJournal,
  sheetId: string,
  op: StructuralJournalOp,
  undone = false,
): void {
  const lines = (start: number, end: number) =>
    op.kind.includes('col')
      ? `${columnLabel(start)}:${columnLabel(end)}`
      : `${start + 1}:${end + 1}`
  let where: string
  if ('range' in op) where = boundsToA1(op.range)
  else if ('from' in op) where = `${boundsToA1(op.from)} to ${boundsToA1(op.to)}`
  else if ('start' in op) where = lines(op.start, op.end)
  else where = lines(op.index, op.index + op.count - 1)
  if ('before' in op) where += ` before ${op.before + 1}`
  say(journal, sheetId, `${undone ? 'undone: ' : ''}${op.kind} ${where}`)
}

/// The places said since the last report, in words; null when nothing was said.
export function placesSaid(
  journal: EditJournal | undefined,
  nameOf: (sheetId: string) => string | undefined,
): string | null {
  const places = (journal?.said.splice(0) ?? []).map(({ sheetId, what }) =>
    sheetId === null ? what : `${nameOf(sheetId) ?? sheetId} ${what}`,
  )
  return [...new Set(places)].join('; ') || null
}
