// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The edit journal's cell values, number formats, styles and rich text, and its size (edit-journal.ts).
import { CellValueType } from '@univerjs/core'
import type { WorkbookCellEdit, WorkbookRichRun, WorkbookStyleEdit } from '../shared/desktop-api'
import type { SharedFormulaResolver } from './shared-formula-journal'
import {
  type JournalEntry,
  type EditJournal,
  type CellRange,
  isSheetRemoved,
  sheetOpCount,
  toSaveSparklineAdds,
} from './edit-journal'
import { unescapeCssLeadingDigit, toNeutralStyle } from './edit-journal-styles'
import { isHeld } from './held-cells'

/// Ingests a `sheet.mutation.set-range-values` payload. Returns the entries
/// that were recorded. `resolveSharedFormula` materializes shared-formula
/// followers (`si` with no `f` — tiled paste / fill) into a concrete formula
/// string; without it such cells journal as plain values and the follow-up
/// recalc mutation can wipe them entirely.
export function recordSetRangeValues(
  journal: EditJournal,
  sheetId: string,
  cellValue: unknown,
  resolveSharedFormula?: SharedFormulaResolver,
): JournalEntry[] {
  if (typeof cellValue !== 'object' || cellValue === null) return []
  const recorded: JournalEntry[] = []
  for (const [rowKey, rowValue] of Object.entries(cellValue)) {
    const row = Number(rowKey)
    if (!Number.isInteger(row) || row < 0) continue
    if (typeof rowValue !== 'object' || rowValue === null) continue
    for (const [columnKey, cell] of Object.entries(rowValue as Record<string, unknown>)) {
      const column = Number(columnKey)
      if (!Number.isInteger(column) || column < 0) continue
      let ingest = cell
      if (resolveSharedFormula && typeof cell === 'object' && cell !== null) {
        const data = cell as { f?: unknown; si?: unknown }
        const hasFormula = typeof data.f === 'string' && data.f.length > 0
        if (!hasFormula && typeof data.si === 'string' && data.si.length > 0) {
          const materialized = resolveSharedFormula(row, column, data.si)
          if (materialized) ingest = { ...cell, f: materialized }
        }
      }
      const entry = mergeIntoJournal(journal, sheetId, row, column, ingest, true)
      if (entry) recorded.push(entry)
    }
  }
  return recorded
}

/// Ingests a `sheet.mutation.set.numfmt` payload
/// (`{refMap: {key: {pattern}}, values: {key: {ranges}}}`).
export function recordSetNumfmt(
  journal: EditJournal,
  sheetId: string,
  params: unknown,
): JournalEntry[] {
  if (typeof params !== 'object' || params === null) return []
  const { refMap, values } = params as { refMap?: unknown; values?: unknown }
  if (
    typeof refMap !== 'object' ||
    refMap === null ||
    typeof values !== 'object' ||
    values === null
  ) {
    return []
  }
  const recorded: JournalEntry[] = []
  for (const [key, group] of Object.entries(values as Record<string, unknown>)) {
    const pattern = (refMap as Record<string, { pattern?: unknown } | undefined>)[key]?.pattern
    if (typeof pattern !== 'string' || pattern.length === 0) continue
    const ranges = (group as { ranges?: unknown }).ranges
    if (!Array.isArray(ranges)) continue
    for (const range of ranges) {
      if (typeof range !== 'object' || range === null) continue
      const { startRow, endRow, startColumn, endColumn } = range as Record<string, unknown>
      if (![startRow, endRow, startColumn, endColumn].every(isBoundedIndex)) continue
      for (let row = startRow as number; row <= (endRow as number); row += 1) {
        for (let column = startColumn as number; column <= (endColumn as number); column += 1) {
          const entry = mergeIntoJournal(journal, sheetId, row, column, {
            s: { n: { pattern } },
          })
          if (entry) recorded.push(entry)
        }
      }
    }
  }
  return recorded
}

/// Ingests a `sheet.mutation.remove.numfmt` payload (`{ranges}`), sent by an undo and by
/// General chosen. `shownFormats` lists the grid's cells in a range with the format each shows
/// now (its row's or column's, else General), saved over the file's own (spreadsheet.md,
/// Region); a cell the grid does not hold only loses a journaled format.
export function recordRemoveNumfmt(
  journal: EditJournal,
  sheetId: string,
  params: unknown,
  shownFormats?: (range: CellRange) => Iterable<[row: number, column: number, pattern: string]>,
): JournalEntry[] {
  const ranges = (params as { ranges?: unknown } | null)?.ranges
  if (!Array.isArray(ranges)) return []
  const recorded: JournalEntry[] = []
  for (const range of ranges as CellRange[]) {
    const entries = journal.cells.get(sheetId)
    if (entries) {
      for (const entry of journalEntriesInRange(journal, sheetId, range)) {
        if (entry.style?.numberFormat === undefined) continue
        const key = `${entry.row}:${entry.column}`
        const next = editStyle(entry, (style) => withoutNumberFormat(style) ?? {})
        if (next) entries.set(key, next)
        else entries.delete(key)
        // Still reported when dropped, so the listener refreshes the pending-edit count.
        recorded.push(next ?? entry)
      }
    }
    const bounds = [range.startRow, range.endRow, range.startColumn, range.endColumn]
    if (!shownFormats || !bounds.every(isBoundedIndex)) continue
    for (const [row, column, pattern] of shownFormats(range)) {
      const entry = mergeIntoJournal(journal, sheetId, row, column, { s: { n: { pattern } } })
      if (entry) recorded.push(entry)
    }
  }
  return recorded
}

/// The entry with another style; null when nothing is left.
function editStyle(
  entry: JournalEntry,
  edit: (style: WorkbookStyleEdit) => WorkbookStyleEdit,
): JournalEntry | null {
  const style = edit(entry.style ?? {})
  if (!entry.hasValue && !entry.styleReset && Object.keys(style).length === 0) return null
  return { ...entry, style }
}

function withoutNumberFormat(style: WorkbookStyleEdit | undefined): WorkbookStyleEdit | undefined {
  if (style?.numberFormat === undefined) return style
  const { numberFormat: _, ...rest } = style
  return rest
}

/// Guards the numfmt range expansion: a malformed huge range must not spin.
function isBoundedIndex(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1_048_576
}

/// Journals a neutral style delta directly — for attributes Univer cannot
/// represent (cell protection). They save to the file but have no on-screen
/// rendering and no undo entry of their own.
function recordNeutralStyleEdit(
  journal: EditJournal,
  sheetId: string,
  row: number,
  column: number,
  delta: WorkbookStyleEdit,
): void {
  let sheetEntries = journal.cells.get(sheetId)
  const previous = sheetEntries?.get(`${row}:${column}`)
  const entry: JournalEntry = previous
    ? { ...previous, style: { ...previous.style, ...delta } }
    : { row, column, hasValue: false, value: null, style: delta }
  if (!sheetEntries) {
    sheetEntries = new Map()
    journal.cells.set(sheetId, sheetEntries)
  }
  sheetEntries.set(`${row}:${column}`, entry)
}

/// recordNeutralStyleEdit over a block of cells; returns what puts the entries back
/// (the AI's formatRange makes it an undo step).
export function recordNeutralStyleRange(
  journal: EditJournal,
  sheetId: string,
  bounds: { startRow: number; endRow: number; startColumn: number; endColumn: number },
  delta: WorkbookStyleEdit,
): () => void {
  const before = new Map<string, JournalEntry | undefined>()
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      before.set(`${row}:${column}`, journal.cells.get(sheetId)?.get(`${row}:${column}`))
      recordNeutralStyleEdit(journal, sheetId, row, column, delta)
    }
  }
  // undo puts back only the delta's keys: a write of another key that is no step must survive
  return () => {
    const entries = journal.cells.get(sheetId)
    for (const [key, entry] of before) {
      const current = entries?.get(key)
      if (!current) continue
      const next = editStyle(current, (now) => {
        const style: WorkbookStyleEdit = { ...now }
        const had = entry?.style
        for (const name of Object.keys(delta) as (keyof WorkbookStyleEdit)[]) {
          if (had && name in had) Object.assign(style, { [name]: had[name] })
          else delete style[name]
        }
        return style
      })
      if (next) entries?.set(key, next)
      else entries?.delete(key)
    }
  }
}

/// Every write of a cell comes through here. A cell whose value the step an Undo takes back was the
/// first to change is the file's again, with what the grid cannot hold, such as a picture in it.
function mergeIntoJournal(
  journal: EditJournal,
  sheetId: string,
  row: number,
  column: number,
  cell: unknown,
  rangeWrite = false,
): JournalEntry | null {
  const { mutation, undone, oldest } = journal.step ?? {}
  let sheetEntries = journal.cells.get(sheetId)
  let previous = sheetEntries?.get(`${row}:${column}`)
  const resets = (cell as { s?: unknown } | null | undefined)?.s === null
  const untouched = !previous?.hasValue && !previous?.style && !previous?.styleReset
  // Undo writes the grid's resolved colours even for a value edit, over the file's theme
  // references: each edit keeps the style from before it. A new result of a formula is no edit.
  const data = (cell ?? {}) as object
  const recalculated = previous?.formula !== undefined && !('f' in data) && !('s' in data)
  let first: JournalEntry['reset']
  for (let one = undone?.length ? previous?.reset : undefined; one; one = one.reset)
    if (undone?.includes(one.by)) first = one
  if (first) {
    // Keep the first snapshot: one Undo may write the cell more than once.
    const { style: _style, styleReset: _styleReset, ...kept } = previous!
    const { by: _by, undone: _undone, ...style } = first
    previous = { ...kept, ...style, reset: { ...first, undone: true } }
    const { s: _s, ...content } = (cell ?? { v: null, f: null }) as {
      s?: unknown
      v?: unknown
      f?: unknown
    }
    cell = content
    sheetEntries!.set(`${row}:${column}`, previous)
    if (Object.keys(content).length === 0) return previous
  }
  let reset = previous?.reset
  if ((resets || (rangeWrite && !recalculated)) && mutation && !undone?.length)
    if (reset?.by === mutation) reset = { ...reset, undone: false }
    else {
      // what was undone has no Redo after another edit, and what left the history no Undo
      const before = untouched ? undefined : reset?.undone ? reset.reset : reset
      for (let one = before; one; one = one.reset)
        if (one.reset && one.reset.by < (oldest ?? 0)) one.reset = undefined
      reset = {
        by: mutation,
        ...(previous?.style && { style: previous.style }),
        ...(previous?.styleReset && { styleReset: true }),
        ...(before && { reset: before }),
      }
    }
  const merged = mergeCellIntoEntry(previous, row, column, cell, !!undone && !undone.length)
  if (!merged) {
    if (previous && isHeld(cell)) sheetEntries!.delete(`${row}:${column}`)
    return isHeld(cell) ? (previous ?? null) : null
  }
  const { text: _text, formula: _formula, rich: _rich, picture: _picture, ...file } = merged
  if (merged.picture) journal.placedInCell = true
  const by = previous?.hasValue || !mutation ? previous?.by : [...(previous?.by ?? []), mutation]
  const back = by?.some((one) => undone?.includes(one))
  if (!sheetEntries) {
    sheetEntries = new Map()
    journal.cells.set(sheetId, sheetEntries)
  }
  const entry = back ? { ...file, hasValue: false, value: null } : merged
  sheetEntries.set(`${row}:${column}`, { ...entry, ...(by && { by }), ...(reset && { reset }) })
  // charts and formulas that read the cell follow an Undo too
  return merged
}

function mergeCellIntoEntry(
  previous: JournalEntry | undefined,
  row: number,
  column: number,
  cell: unknown,
  /** done by the person, not taken back */
  isDone = false,
): JournalEntry | null {
  // A null cell is a full delete: content cleared, style reset to default.
  if (cell === null || cell === undefined) {
    return { row, column, hasValue: true, value: null, styleReset: true }
  }
  if (typeof cell !== 'object') return null
  const data = cell as Record<string, unknown>

  const styleDelta =
    typeof data.s === 'object' && data.s !== null
      ? toNeutralStyle(data.s as Record<string, unknown>)
      : undefined
  let style = styleDelta ? { ...previous?.style, ...styleDelta } : previous?.style
  let styleReset = previous?.styleReset === true
  // Clear Formats sends an explicit `s: null`: earlier deltas are pre-reset
  // and drop; later deltas stack on the default style.
  if ('s' in data && data.s === null) {
    styleReset = true
    // a formula that stays would take a format over again (taken-format.ts)
    style = previous?.formula && !('f' in data) ? { numberFormat: 'General' } : undefined
  }
  // a paste of a cell without a format takes the one that was there away; in Univer's undo of a
  // format the cell lacked, the file's own applies again
  if ((data.s as { n?: unknown } | undefined)?.n === null)
    style = isDone ? { ...style, numberFormat: 'General' } : withoutNumberFormat(style)

  let hasValue = previous?.hasValue ?? false
  let value: JournalEntry['value'] = previous?.value ?? null
  let text = previous?.text
  let formula = previous?.formula
  const formulaText =
    typeof data.f === 'string' && data.f.length > 0
      ? data.f.startsWith('=')
        ? data.f
        : `=${data.f}`
      : undefined
  let rich = previous?.rich
  let picture = previous?.picture
  const richText = extractRichText(data.p)
  if (isHeld(data)) {
    // an undo brought the file's own cell back: of the content nothing is the user's
    hasValue = false
    value = null
    formula = undefined
    rich = undefined
  } else if (formulaText) {
    hasValue = true
    value = null
    formula = formulaText
    rich = undefined
  } else if (richText !== undefined) {
    hasValue = true
    value = richText.text
    formula = undefined
    rich = richText.runs
  } else if ('v' in data) {
    // The formula engine writes calculation results as bare `{v}` mutations;
    // only an explicit `f: null` (editor overwrite) clears a journaled
    // formula — otherwise the value is just the formula's cached result.
    const isCalculationResult = previous?.formula !== undefined && !('f' in data)
    const raw = plainCellValue(data.v, data.t)
    if (isCalculationResult) {
      // keep the journaled formula; the file stores <f> and Excel recalcs
    } else if (raw === null || raw === undefined) {
      hasValue = true
      value = null
      formula = undefined
      rich = undefined
    } else if (
      typeof raw === 'string' ||
      typeof raw === 'boolean' ||
      (typeof raw === 'number' && Number.isFinite(raw))
    ) {
      hasValue = true
      value = raw
      text =
        typeof raw === 'string' &&
        (data.t === CellValueType.STRING || data.t === CellValueType.FORCE_STRING)
          ? true
          : undefined
      formula = undefined
      rich = undefined
    }
  }
  if ('v' in data || formulaText || richText || isHeld(data))
    picture = (data.custom as { picture?: string } | null | undefined)?.picture
  if (formula !== undefined || rich !== undefined || value === null) text = undefined

  if (!hasValue && !style && !styleReset) return null
  return {
    row,
    column,
    hasValue,
    value,
    ...(text ? { text } : {}),
    ...(formula === undefined ? {} : { formula }),
    ...(style === undefined ? {} : { style }),
    ...(rich === undefined ? {} : { rich }),
    ...(picture === undefined ? {} : { picture }),
    ...(styleReset ? { styleReset: true } : {}),
  }
}

/// Univer keeps booleans as `{v: 0|1, t: BOOLEAN}` (set-range-values
/// normalizes a bare `true` the same way); the file model needs a real
/// boolean or the save writes a number where Excel had TRUE/FALSE.
export function plainCellValue(v: unknown, t: unknown): unknown {
  if (t !== CellValueType.BOOLEAN) return v
  if (typeof v === 'number') return v !== 0
  if (typeof v === 'string') return v === '1' || v.toUpperCase() === 'TRUE'
  return v
}

function extractRichText(p: unknown): { text: string; runs?: WorkbookRichRun[] } | undefined {
  if (typeof p !== 'object' || p === null) return undefined
  const body = (p as Record<string, unknown>).body
  if (typeof body !== 'object' || body === null) return undefined
  const dataStream = (body as Record<string, unknown>).dataStream
  if (typeof dataStream !== 'string') return undefined
  // Univer streams paragraph breaks as \r; the file model (and xlsx) use \n.
  const text = dataStream.replace(/\r?\n$|\r$/, '').replace(/\r/g, '\n')
  const runs = extractRichRuns(text, (body as Record<string, unknown>).textRuns)
  return runs === undefined ? { text } : { text, runs }
}

/// Univer text runs → neutral per-run styling covering the whole text
/// (gaps become unstyled runs). Undefined when nothing carries styling.
function extractRichRuns(text: string, textRuns: unknown): WorkbookRichRun[] | undefined {
  if (!Array.isArray(textRuns) || text.length === 0) return undefined
  const runs: WorkbookRichRun[] = []
  let cursor = 0
  let anyStyled = false
  const plain = (segment: string): WorkbookRichRun => ({
    text: segment,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
  })
  for (const raw of textRuns) {
    if (typeof raw !== 'object' || raw === null) continue
    const { st, ed, ts } = raw as { st?: unknown; ed?: unknown; ts?: unknown }
    if (typeof st !== 'number' || typeof ed !== 'number' || st < cursor || ed <= st) continue
    const start = Math.min(st, text.length)
    const end = Math.min(ed, text.length)
    if (start > cursor) runs.push(plain(text.slice(cursor, start)))
    const style = (typeof ts === 'object' && ts !== null ? ts : {}) as Record<string, unknown>
    const color = (style.cl as { rgb?: unknown } | undefined)?.rgb
    const run: WorkbookRichRun = {
      text: text.slice(start, end),
      bold: style.bl === 1,
      italic: style.it === 1,
      underline: (style.ul as { s?: unknown } | undefined)?.s === 1,
      strikethrough: (style.st as { s?: unknown } | undefined)?.s === 1,
      ...(typeof color === 'string' ? { color } : {}),
      ...(typeof style.fs === 'number' ? { size: style.fs } : {}),
      ...(typeof style.ff === 'string' ? { family: unescapeCssLeadingDigit(style.ff) } : {}),
      // BaselineOffset: 2 = SUBSCRIPT, 3 = SUPERSCRIPT.
      ...(style.va === 2
        ? { vertAlign: 'subscript' as const }
        : style.va === 3
          ? { vertAlign: 'superscript' as const }
          : {}),
    }
    if (
      run.bold ||
      run.italic ||
      run.underline ||
      run.strikethrough ||
      run.color !== undefined ||
      run.size !== undefined ||
      run.family !== undefined ||
      run.vertAlign !== undefined
    ) {
      anyStyled = true
    }
    runs.push(run)
    cursor = end
  }
  if (!anyStyled) return undefined
  if (cursor < text.length) runs.push(plain(text.slice(cursor)))
  return runs.filter((run) => run.text.length > 0)
}

export function journalEntriesInRange(
  journal: EditJournal,
  sheetId: string,
  range: CellRange,
): JournalEntry[] {
  const sheetEntries = journal.cells.get(sheetId)
  if (!sheetEntries) return []
  const matches: JournalEntry[] = []
  for (const entry of sheetEntries.values()) {
    if (
      entry.row >= range.startRow &&
      entry.row <= range.endRow &&
      entry.column >= range.startColumn &&
      entry.column <= range.endColumn
    ) {
      matches.push(entry)
    }
  }
  return matches
}

/// Counts what a save would actually write, so entries on removed sheets
/// don't inflate the pending-edit badge.
export function journalSize(journal: EditJournal): number {
  let total = journal.chartEdits.size + sheetOpCount(journal)
  for (const visual of journal.visualAdds) {
    if (!isSheetRemoved(journal, visual.sheetId)) total += 1
  }
  for (const edit of journal.visualEdits.values()) {
    if (!isSheetRemoved(journal, edit.sheetId)) total += 1
  }
  for (const table of journal.tableAdds) {
    if (!isSheetRemoved(journal, table.sheetId)) total += 1
  }
  for (const [sheetId, steps] of journal.tableGrowth) {
    if (!isSheetRemoved(journal, sheetId)) total += steps.length
  }
  for (const pivot of journal.pivotAdds) {
    if (!isSheetRemoved(journal, pivot.sheetId) && !isSheetRemoved(journal, pivot.sourceSheetId)) {
      total += 1
    }
  }
  total += toSaveSparklineAdds(journal).length
  for (const sheetId of journal.filterDirty) {
    if (!isSheetRemoved(journal, sheetId)) total += 1
  }
  for (const sheetId of journal.cfDirty) {
    if (!isSheetRemoved(journal, sheetId)) total += 1
  }
  for (const sheetId of journal.dvDirty) {
    if (!isSheetRemoved(journal, sheetId)) total += 1
  }
  for (const sheetId of journal.sheetProtection.keys()) {
    if (!isSheetRemoved(journal, sheetId)) total += 1
  }
  if (journal.definedNames.dirty) total += 1
  if (journal.workbookProtection.desired !== null) total += 1
  for (const sheetId of journal.protectedRangesDirty) {
    if (!isSheetRemoved(journal, sheetId)) total += 1
  }
  if (journal.theme.colors !== undefined) total += 1
  if (journal.theme.fonts !== undefined) total += 1
  for (const [sheetId, state] of journal.pageSetup) {
    if (!isSheetRemoved(journal, sheetId) && Object.keys(state).length > 0) total += 1
  }
  for (const sheetId of journal.noteDirty) {
    if (!isSheetRemoved(journal, sheetId)) total += 1
  }
  total += journal.pivotCacheRefresh.size + journal.pivotRemovals.size
  for (const [sheetId, links] of journal.hyperlinks) {
    if (!isSheetRemoved(journal, sheetId)) total += links.size
  }
  for (const [sheetId, ops] of journal.structuralOps) {
    if (!isSheetRemoved(journal, sheetId)) total += ops.length
  }
  for (const [sheetId, sheetEntries] of journal.cells) {
    if (isSheetRemoved(journal, sheetId)) continue
    total += sheetEntries.size
  }
  for (const [sheetId, fills] of journal.bulkConstantFills) {
    if (!isSheetRemoved(journal, sheetId)) total += fills.length
  }
  return total
}

/// User input for the recalc engine: formulas verbatim, booleans
/// as TRUE/FALSE, and text guarded against reinterpretation as a formula.
export function toRecalcUserInput(entry: JournalEntry): string {
  if (entry.formula) return entry.formula
  const { value } = entry
  if (value === null) return ''
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (typeof value === 'number') return String(value)
  return entry.text || entry.rich || value.startsWith('=') || value.startsWith("'")
    ? `'${value}`
    : value
}

export function toSaveEdits(journal: EditJournal): WorkbookCellEdit[] {
  const edits: WorkbookCellEdit[] = []
  for (const [sheetId, sheetEntries] of journal.cells) {
    if (isSheetRemoved(journal, sheetId)) continue
    for (const entry of sheetEntries.values()) {
      if (!entry.hasValue && !entry.style && !entry.styleReset) continue
      edits.push({
        sheetId,
        row: entry.row,
        column: entry.column,
        writeValue: entry.hasValue,
        value: entry.value,
        ...(entry.formula === undefined ? {} : { formula: entry.formula }),
        ...(entry.style === undefined ? {} : { style: entry.style }),
        ...(entry.rich === undefined ? {} : { rich: [...entry.rich] }),
        ...(entry.picture === undefined ? {} : { picture: entry.picture }),
        ...(entry.styleReset ? { styleReset: true } : {}),
      })
    }
  }
  return edits
}
