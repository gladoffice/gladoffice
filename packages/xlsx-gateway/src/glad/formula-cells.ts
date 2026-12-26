// SPDX-License-Identifier: Apache-2.0
// The formula cells of a worksheet a save rewrites (docs/spec/editors/spreadsheet.md).
import {
  attributeValue,
  readXmlTags,
  startTagText,
  type XmlTag,
} from '@gladoffice/platform/xml-tag'
import { columnIndex } from '../domain/cell-address'
import { spillsDynamicArray } from '../gateway/future-functions'
import { escapeXmlText } from '../gateway/xlsx-drawing-add'
import {
  insertMissingCell,
  isGridCellAddress,
  serializeStyledCell,
  toA1Address,
  type CellEdit,
  type FormulaCachedValue,
} from '../gateway/xlsx-gateway'
import type { CellState } from '../domain/workbook.types'
import type { WorkbookRichRun } from '../shared/edit-schemas'
import { encodeXlsxEscapes } from '../gateway/xlsx-escapes'
import { escapeAttribute } from '../gateway/xlsx-table-add'
import { readAttribute } from './sheet-list'
import { worksheetCells } from './xlsx-worksheet-cells'

const escapeCellText = (text: string) => escapeXmlText(encodeXlsxEscapes(text))
const parseA1Column = (address: string) => columnIndex(/^[A-Z]+/.exec(address)![0])

/**
 * Refresh a formula cell's cached value: replace (or insert) <v> inside the existing
 * <c>, keeping <f> and every attribute. Cells that don't exist or aren't formulas are
 * left alone — the recalc overlay only ever names formula cells, and a cell the user
 * turned into a literal must keep the literal.
 */
export function patchFormulaCachedValue(
  cellXml: string,
  _address: string,
  value: FormulaCachedValue,
): string {
  // GladOffice: one cell read with the tag reader (@gladoffice/platform/xml-tag), so a
  // single-quoted type is replaced, never written twice (`t='str' t="str"`), and an array
  // or data-table formula is recognised however its type is spelled (`t="arr&#97;y"`).
  // Markup it cannot read is left as it is.
  const tags = readXmlTags(cellXml)
  const cell = tags?.[0]
  // A self-closing <c/> has no formula to keep.
  if (!tags || cell?.local !== 'c' || cell.selfClosing || tags.at(-1)?.end !== cellXml.length)
    return cellXml
  const children = tags.filter((tag) => tag.depth === 1 && tag.kind === 'start')
  const formula = children.find((tag) => tag.local === 'f')
  if (!formula) return cellXml
  // array and data-table formulas keep what the file stores
  const kind = attributeValue(formula, 't')
  if (kind === 'array' || kind === 'dataTable') return cellXml
  // Formula results carry t="str" for text, t="e" for an engine-typed error,
  // no t (numeric default) otherwise; booleans use t="b" with 1/0. The empty
  // string is text too, cached as Excel writes it (t="str" with an empty <v>),
  // so a reader tells it from a formula never computed. A null result drops the
  // cached value entirely.
  let type: string | null = null
  let valueXml = ''
  if (typeof value === 'number' && Number.isFinite(value)) {
    valueXml = `<v>${value}</v>`
  } else if (typeof value === 'boolean') {
    type = 'b'
    valueXml = `<v>${value ? 1 : 0}</v>`
  } else if (typeof value === 'object' && value !== null) {
    type = 'e'
    valueXml = `<v>${escapeCellText(value.error)}</v>`
  } else if (value !== null && value !== undefined) {
    type = 'str'
    valueXml = `<v>${escapeCellText(String(value))}</v>`
  }
  // Keep <f> (and any other children apart from the cached value) verbatim; the new value
  // goes right after </f>, in CT_Cell order (f, v, is, extLst).
  const close = tags.at(-1)!
  const endOf = (child: XmlTag) =>
    child.selfClosing
      ? child.end
      : tags.find((tag) => tag.kind === 'end' && tag.depth === 1 && tag.start > child.start)!.end
  const formulaEnd = endOf(formula)
  let body = ''
  let at = cell.end
  // where </f> ends inside the body, less any <v> cut before it
  let split = formulaEnd - cell.end
  for (const child of children.filter((tag) => tag.local === 'v')) {
    body += cellXml.slice(at, child.start)
    at = endOf(child)
    if (at <= formulaEnd) split -= at - child.start
  }
  body += cellXml.slice(at, close.start)
  const start = startTagText(cellXml, cell, { t: type })
  return `${start}${body.slice(0, split)}${valueXml}${body.slice(split)}${cellXml.slice(close.start)}`
}

/// One pattern for every cell, its address checked after the match: a RegExp
/// built per address costs a compilation per edited cell, which at 100k edits
/// was most of a save (tests/xlsx-save-edits.test.ts, large edit batches).
const ANY_CELL = /<c\b([^>]*)\br="([^"]*)"([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g

/// The first `<c>` whose r attribute is `address`, like the per-address pattern did.
function findCell(xml: string, address: string): RegExpExecArray | null {
  ANY_CELL.lastIndex = 0
  for (let match = ANY_CELL.exec(xml); match; match = ANY_CELL.exec(xml)) {
    if (match[2] === address) return match
  }
  return null
}

/** A ref that survives even a scalar edit is fixed and must not get a dynamic marker. */
export function newSpill(xml: string, edits: CellEdit | CellEdit[]) {
  const edit = Array.isArray(edits) ? edits.filter((e) => e.writeValue).at(-1) : edits
  if (!edit?.writeValue) return
  const { formula, spills } = edit.cell
  if (formula && (spills || spillsDynamicArray(formula)) && !existingArrayRef(xml, undefined))
    return edit
}

/// The `ref` of an existing `<f t="array" ref="…">` master, or undefined when
/// the cell holds no array formula. `spillsDynamicArray` only recognises modern
/// spilling functions, so a legacy CSE master such as `=SUM(A1:C1*A2:C2)` has
/// no marker of its own: without carrying its extent, re-serializing the master
/// drops t="array" and turns it into an ordinary formula while its followers
/// keep stale cached values.
///
/// GladOffice: read with the tag reader (attribute order and quotes free). A dynamic-array
/// anchor (a cell with `cm`) keeps its extent only for a formula that still spills: a
/// scalar formula written over a spill is a plain formula, never an array over the former
/// range (Codex review 10). A legacy CSE master keeps its extent.
function existingArrayRef(cellXml: string, formula: string | undefined): string | undefined {
  if (cellXml === '') return undefined
  const tags = readXmlTags(cellXml)
  const cell = tags?.[0]
  if (!tags || cell?.local !== 'c') return undefined
  const master = tags.find((tag) => tag.kind === 'start' && tag.depth === 1 && tag.local === 'f')
  if (master === undefined || attributeValue(master, 't') !== 'array') return undefined
  const ref = attributeValue(master, 'ref')
  if (ref === undefined) return undefined
  if (attributeValue(cell, 'cm') !== undefined && !(formula && spillsDynamicArray(formula)))
    return undefined
  // The extent must name a real range; anything else is left to the default
  // spelling rather than written out as a broken array master.
  const [start, end] = ref.split(':')
  if (start === undefined || !isGridCellAddress(start)) return undefined
  if (end !== undefined && !isGridCellAddress(end)) return undefined
  return ref
}

/** A cell written over the one of the file, whose style and array range it keeps */
export function patchCellKeepingStyle(
  worksheetXml: string,
  address: string,
  cell: CellState,
  styleOverride?: number,
  rich?: readonly WorkbookRichRun[],
): string {
  const existing = findCell(worksheetXml, address)
  const style = existing && readAttribute(`${existing[1]} ${existing[3]}`, 's')
  const replacement = serializeStyledCell(
    address,
    cell,
    styleOverride === undefined ? (style ?? undefined) : String(styleOverride),
    rich,
    existingArrayRef(existing?.[0] ?? '', cell.formula),
  )
  if (!existing)
    return replacement === '' ? worksheetXml : insertMissingCell(worksheetXml, address, replacement)
  const end = existing.index + existing[0].length
  return worksheetXml.slice(0, existing.index) + replacement + worksheetXml.slice(end)
}

/** Row number (1-based) → column (0-based) → what the save writes there */
type CellMutations = ReadonlyMap<number, ReadonlyMap<number, CellMutation>>
interface CellMutation {
  readonly fill?: unknown
  readonly edits?: WrittenCell | readonly WrittenCell[]
}
type WrittenCell = { readonly writeValue: boolean }

/// The addresses (A1) whose stored content the mutations rewrite.
function rewrittenAddresses(cellMutations: CellMutations): Set<string> {
  const rewritten = new Set<string>()
  for (const [rowNumber, columns] of cellMutations) {
    for (const [column, mutation] of columns) {
      const edits =
        mutation.edits === undefined
          ? []
          : Array.isArray(mutation.edits)
            ? mutation.edits
            : [mutation.edits]
      if (mutation.fill !== undefined || edits.some((edit) => edit.writeValue)) {
        rewritten.add(toA1Address(rowNumber - 1, column))
      }
    }
  }
  return rewritten
}

/// GladOffice: a value or formula written over an array formula's anchor removes the other
/// cells of its former range (read from the part before the edit), as Excel clears a spill
/// when its anchor changes; they would otherwise stay as literals no formula owns. Those of
/// a data table are left to the values rule (formula-results.ts), as the editor's grid still
/// shows them. This runs before the batch's own edits, so a value the batch writes into the
/// former range stays. The cells are read with the tag reader (worksheetCells); the part has the
/// canonical spelling here (canonical-xml.ts), so the quick check for a type can be a text search.
export function clearRewrittenArrayRanges(
  worksheetXml: string,
  cellMutations: CellMutations,
): string {
  if (!/\bt="array"/.test(worksheetXml)) return worksheetXml
  const rewritten = rewrittenAddresses(cellMutations)
  if (rewritten.size === 0) return worksheetXml
  const cells = [...worksheetCells(worksheetXml)]
  const ranges: { anchor: string; area: { r1: number; c1: number; r2: number; c2: number } }[] = []
  for (const { address, formula } of cells) {
    if (formula?.type !== 'array') continue
    if (address === undefined || !rewritten.has(address) || formula.ref === undefined) continue
    const [start, end = start] = formula.ref.split(':')
    if (!start || !isGridCellAddress(start) || !end || !isGridCellAddress(end)) continue
    const cell = (reference: string) => ({
      row: Number(/[0-9]+$/.exec(reference)![0]) - 1,
      column: parseA1Column(reference),
    })
    const a = cell(start)
    const b = cell(end)
    ranges.push({
      anchor: address,
      area: {
        r1: Math.min(a.row, b.row),
        c1: Math.min(a.column, b.column),
        r2: Math.max(a.row, b.row),
        c2: Math.max(a.column, b.column),
      },
    })
  }
  if (ranges.length === 0) return worksheetXml
  const parts: string[] = []
  let cursor = 0
  for (const { start, end, address, style } of cells) {
    if (address === undefined || !isGridCellAddress(address)) continue
    const row = Number(/[0-9]+$/.exec(address)![0]) - 1
    const column = parseA1Column(address)
    const owned = ranges.some(
      ({ anchor, area }) =>
        anchor !== address &&
        row >= area.r1 &&
        row <= area.r2 &&
        column >= area.c1 &&
        column <= area.c2,
    )
    if (!owned) continue
    // the former result goes; a cell's own formatting stays
    parts.push(
      worksheetXml.slice(cursor, start),
      style === undefined ? '' : `<c r="${address}" s="${escapeAttribute(style)}"/>`,
    )
    cursor = end
  }
  if (parts.length === 0) return worksheetXml
  parts.push(worksheetXml.slice(cursor))
  return parts.join('')
}
