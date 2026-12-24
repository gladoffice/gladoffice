// SPDX-License-Identifier: Apache-2.0
/// The grid-free parts of Data › Outline, Data › Subtotal and Data › Text to Columns, shared
/// by the editor (data-tools-actions.ts) and `sheet apply` (docs/spec/sheets-agent.md,
/// Headless editor ops).

/// Group/Ungroup: each contiguous run of equal outline levels in [start, end] moves by ±1,
/// clamped to 0-7; runs already at the bound are left out. Empty when nothing changes.
export function outlineLevelRuns(
  levelAt: (index: number) => number,
  start: number,
  end: number,
  action: 'group' | 'ungroup',
): { start: number; end: number; level: number }[] {
  const delta = action === 'group' ? 1 : -1
  const runs: { start: number; end: number; level: number }[] = []
  let runStart = start
  let runLevel = levelAt(start)
  const closeRun = (runEnd: number): void => {
    const level = Math.min(7, Math.max(0, runLevel + delta))
    if (level !== runLevel) runs.push({ start: runStart, end: runEnd, level })
  }
  for (let index = start + 1; index <= end; index += 1) {
    const level = levelAt(index)
    if (level !== runLevel) {
      closeRun(index - 1)
      runStart = index
      runLevel = level
    }
  }
  closeRun(end)
  return runs
}

/// SUBTOTAL function numbers: 9 = SUM, 3 = COUNTA, 1 = AVERAGE.
export const SUBTOTAL_FUNCTION = { sum: 9, count: 3, average: 1 } as const

/// A subtotal's groups: runs of equal text in the group column of the data rows (below the
/// header), as 0-based offsets into those rows.
export function subtotalGroups(
  groupValues: readonly unknown[],
): { label: string; start: number; end: number }[] {
  const groups: { label: string; start: number; end: number }[] = []
  let start = 0
  for (let index = 1; index <= groupValues.length; index += 1) {
    const label = String(groupValues[start] ?? '')
    if (index === groupValues.length || String(groupValues[index] ?? '') !== label) {
      groups.push({ label, start, end: index - 1 })
      start = index
    }
  }
  return groups
}

/// `=SUBTOTAL(fn,$C$from:$C$to)` over 0-based rows of column letter `column`.
export function subtotalFormula(fn: number, column: string, from: number, to: number): string {
  return `=SUBTOTAL(${fn},$${column}$${from + 1}:$${column}$${to + 1})`
}

/// The total rows in the grid after the inserts, top to bottom (0-based rows): each group's
/// total right below it, then the Grand Total over everything (SUBTOTAL skips the nested
/// SUBTOTALs). `headerRow` is the 0-based header row.
export function subtotalRows(
  headerRow: number,
  groups: readonly { label: string; start: number; end: number }[],
): { row: number; label: string; from: number; to: number }[] {
  const rows = groups.map((group, index) => ({
    row: headerRow + 1 + group.end + 1 + index,
    label: `${group.label} Total`,
    from: headerRow + 1 + group.start + index,
    to: headerRow + 1 + group.end + index,
  }))
  const last = headerRow + ((groups.at(-1)?.end ?? -1) + 1) + groups.length
  rows.push({ row: last + 1, label: 'Grand Total', from: headerRow + 1, to: last })
  return rows
}

export type SplitDelimiter = 'comma' | 'semicolon' | 'space' | 'tab' | 'custom'

const DELIMITERS: Record<Exclude<SplitDelimiter, 'custom'>, string> = {
  comma: ',',
  semicolon: ';',
  space: ' ',
  tab: '\t',
}

const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/

/// Text to Columns on one cell's text, as the editor's split does (Univer's
/// `splitRangeText`): the fields, numeric ones as numbers and empty ones as null; null when
/// the text has no delimiter (the cell stays as it is). An integer past Excel's 15 digits is
/// an identifier: it stays text, whole.
export function splitFields(
  text: string,
  delimiter: SplitDelimiter,
  custom?: string,
  treatConsecutiveAsOne = false,
): (string | number | null)[] | null {
  const character = delimiter === 'custom' ? custom : DELIMITERS[delimiter]
  if (!character || character.length !== 1) throw new Error('A custom delimiter is one character.')
  if (!text.includes(character)) return null
  const escaped = character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const fields = text.split(new RegExp(`[${escaped}]${treatConsecutiveAsOne ? '+' : ''}`))
  const numeric = (field: string) => NUMBER.test(field) && !/^[-+]?\d{16,}$/.test(field)
  return fields.map((field) => (field === '' ? null : numeric(field) ? Number(field) : field))
}
