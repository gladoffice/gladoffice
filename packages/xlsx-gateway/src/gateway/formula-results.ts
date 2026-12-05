// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a save never writes
// an engine-computed value into <v>. A save that changes what formulas may read leaves every
// formula cell, and every cell of an array or data-table range, without its cached value
// and asks for a full calculation on open. One classifier and one function for the editor
// and the CLI. Cells are read through the tag reader: SpreadsheetML elements by namespace
// binding (Transitional or Strict), attributes in either quote style, comments, CDATA and
// processing instructions skipped. A part that cannot be processed fails the save.
import { partPath } from '@gladoffice/platform/part-path'
import {
  attributeValue,
  startTagText,
  xmlTags,
  XmlUnreadable,
  type XmlTag,
} from '@gladoffice/platform/xml-tag'
import { ensureFullCalcOnLoad, hasFullCalcOnLoad, type EntrySource } from './xlsx-core'

/**
 * Every kind of save operation, as value-changing (formulas may read what it changes) or
 * format-only (docs/spec/editors/spreadsheet.md, One classifier). The editor and the CLI
 * map their requests onto these names.
 */
export const SAVE_OPERATIONS = {
  'cell-value': 'value',
  'cell-formula': 'value',
  'constant-fill': 'value',
  'insert-rows': 'value',
  'remove-rows': 'value',
  'insert-cols': 'value',
  'remove-cols': 'value',
  'move-rows': 'value',
  'merge-cells': 'value',
  'unmerge-cells': 'value',
  'add-sheet': 'value',
  'duplicate-sheet': 'value',
  'remove-sheet': 'value',
  'rename-sheet': 'value',
  'reorder-sheets': 'value',
  'defined-names': 'value',
  'add-table': 'value',
  'add-pivot': 'value',
  'refresh-pivot': 'value',
  filter: 'value',
  hyperlink: 'value',
  'cell-format': 'format',
  'set-row-size': 'format',
  'set-col-size': 'format',
  'set-rows-hidden': 'format',
  'set-cols-hidden': 'format',
  'set-rows-outline': 'format',
  'set-cols-outline': 'format',
  'set-col-style': 'format',
  'set-sheet-hidden': 'format',
  chart: 'format',
  visual: 'format',
  sparkline: 'format',
  'conditional-format': 'format',
  'data-validation': 'format',
  note: 'format',
  'page-setup': 'format',
  'sheet-protection': 'format',
  'workbook-protection': 'format',
  'protected-ranges': 'format',
  theme: 'format',
  'document-info': 'format',
} as const satisfies Record<string, 'value' | 'format'>

export type SaveOperation = keyof typeof SAVE_OPERATIONS

/** Whether a save of these operations changes anything formulas may read. */
export function changesValues(operations: Iterable<SaveOperation>): boolean {
  for (const operation of operations) if (SAVE_OPERATIONS[operation] === 'value') return true
  return false
}

const SPREADSHEETML = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
])

/** A part the pass cannot process: the save fails with this message. */
export class FormulaResultsError extends Error {
  constructor(part: string, why: string) {
    super(`The workbook could not be saved: ${part} ${why}.`)
    this.name = 'FormulaResultsError'
  }
}

interface Area {
  readonly top: number
  readonly left: number
  readonly bottom: number
  readonly right: number
}

function columnOf(letters: string): number {
  let column = 0
  for (const letter of letters.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64
  return column
}

/** "B3" as row 3, column 2 (1-based); undefined when it is no cell address. */
function cellAt(address: string): { row: number; column: number } | undefined {
  const match = /^\$?([A-Za-z]{1,3})\$?([0-9]+)$/.exec(address.trim())
  return match ? { row: Number(match[2]), column: columnOf(match[1]!) } : undefined
}

function areaOf(ref: string): Area | undefined {
  const [first, last = first] = ref.split(':')
  const from = cellAt(first ?? '')
  const to = cellAt(last ?? '')
  if (!from || !to) return undefined
  return {
    top: Math.min(from.row, to.row),
    left: Math.min(from.column, to.column),
    bottom: Math.max(from.row, to.row),
    right: Math.max(from.column, to.column),
  }
}

const ours = (tag: XmlTag) => tag.namespace !== undefined && SPREADSHEETML.has(tag.namespace)

/**
 * Removes formula results from a worksheet given whole or in bands of rows (each band a
 * well-formed document: the part's start, some rows, its end). The array and data-table
 * ranges a band opens carry over to the next; a range is dropped once the rows pass it,
 * so each cell is compared with the ranges that can still hold it.
 */
export function formulaResultsStripper(): (xml: string) => string {
  let active: Area[] = []
  return (xml) => {
    const out: string[] = []
    let copied = 0
    const keepUntil = (at: number) => {
      out.push(xml.slice(copied, at))
      copied = at
    }
    let row = 0
    let column = 0
    let cell:
      | {
          tag: XmlTag
          row: number
          column: number
          formula: boolean
          open: number | undefined
          drops: { local: string; from: number; to: number }[]
        }
      | undefined
    const finish = (current: NonNullable<typeof cell>) => {
      const inRange = active.some(
        (area) =>
          current.row >= area.top &&
          current.row <= area.bottom &&
          current.column >= area.left &&
          current.column <= area.right,
      )
      if (!current.formula && !inRange) return
      const { tag } = current
      if (attributeValue(tag, 't') !== undefined) {
        keepUntil(tag.start)
        out.push(startTagText(xml, tag, { t: null }))
        copied = tag.end
      }
      // a formula keeps an inline string it should not have; a range cell loses it with
      // its type
      for (const drop of current.drops)
        if (drop.local === 'v' || !current.formula) {
          keepUntil(drop.from)
          copied = drop.to
        }
    }
    for (const tag of xmlTags(xml)) {
      if (cell) {
        if (tag.kind === 'end' && tag.depth === cell.tag.depth) {
          finish(cell)
          cell = undefined
          continue
        }
        if (tag.depth !== cell.tag.depth + 1 || !ours(tag)) continue
        if (tag.kind === 'start' && tag.local === 'f') {
          cell.formula = true
          const type = attributeValue(tag, 't')
          const ref = attributeValue(tag, 'ref')
          if ((type === 'array' || type === 'dataTable') && ref) {
            const area = areaOf(ref)
            if (!area) throw new XmlUnreadable()
            active.push(area)
          }
        } else if (tag.local === 'v' || tag.local === 'is') {
          if (tag.kind === 'start' && tag.selfClosing)
            cell.drops.push({ local: tag.local, from: tag.start, to: tag.end })
          else if (tag.kind === 'start') cell.open = tag.start
          else if (cell.open !== undefined) {
            cell.drops.push({ local: tag.local, from: cell.open, to: tag.end })
            cell.open = undefined
          }
        }
        continue
      }
      if (tag.kind !== 'start' || !ours(tag)) continue
      if (tag.local === 'row') {
        const r = attributeValue(tag, 'r')
        const next = r === undefined ? row + 1 : Number(r)
        if (!Number.isInteger(next) || next < 1) throw new XmlUnreadable()
        if (next < row) throw new XmlUnreadable()
        row = next
        column = 0
        // ranges the rows have passed can hold no later cell
        if (active.some((area) => area.bottom < row))
          active = active.filter((area) => area.bottom >= row)
      } else if (tag.local === 'c') {
        const r = attributeValue(tag, 'r')
        const at = r === undefined ? { row, column: column + 1 } : cellAt(r)
        if (!at) throw new XmlUnreadable()
        column = at.column
        const current = { tag, row: at.row, column, formula: false, open: undefined, drops: [] }
        if (tag.selfClosing) finish(current)
        else cell = current
      }
    }
    keepUntil(xml.length)
    return out.join('')
  }
}

/**
 * A worksheet part with every formula cell's `<v>` and `t` removed, and those of every cell
 * of an array or data-table range (`<f t="array|dataTable" ref>`); throws
 * FormulaResultsError naming `part` when the tag reader cannot read it.
 */
export function withoutFormulaResults(xml: string, part = 'a worksheet'): string {
  try {
    return formulaResultsStripper()(xml)
  } catch (error) {
    if (error instanceof XmlUnreadable)
      throw new FormulaResultsError(part, 'holds markup the save cannot read')
    throw error
  }
}

/** The relationship targets of a part's relationships part, by type ending. */
function targets(relsXml: string, typeEnd: string, from: string): string[] {
  const found: string[] = []
  for (const tag of xmlTags(relsXml)) {
    if (tag.kind !== 'start' || tag.local !== 'Relationship') continue
    if (attributeValue(tag, 'TargetMode') === 'External') continue
    const type = attributeValue(tag, 'Type') ?? ''
    const target = attributeValue(tag, 'Target')
    if (!type.endsWith(typeEnd) || !target) continue
    const path = partPath(from, target.split('#', 1)[0] ?? '')
    if (path) found.push(path)
  }
  return found
}

/**
 * The ZIP entry of a part, matched as Open Packaging Conventions match part names (letter
 * case ignored); throws when no entry or more than one matches.
 */
export function entryOf(entries: readonly string[], part: string): string {
  const folded = part.toLowerCase()
  const matches = entries.filter((name) => name.replaceAll('\\', '/').toLowerCase() === folded)
  if (matches.length === 1) return matches[0]!
  throw new FormulaResultsError(
    part,
    matches.length ? 'is stored twice, in different letter case' : 'is missing',
  )
}

/** The workbook part and its worksheets, as ZIP entry names (docs/spec, Every part, or no save). */
export async function formulaResultParts(
  source: Pick<EntrySource, 'paths' | 'readText'>,
): Promise<{ workbook: string; worksheets: string[] }> {
  const entries = (await source.paths()).filter((name) => !name.endsWith('/'))
  const read = async (part: string) => {
    try {
      return await source.readText(part)
    } catch {
      throw new FormulaResultsError(part, 'could not be read')
    }
  }
  const relationships = (part: string, typeEnd: string, from: string) => {
    try {
      return targets(part, typeEnd, from)
    } catch (error) {
      if (error instanceof XmlUnreadable)
        throw new FormulaResultsError('a relationships part', 'holds markup the save cannot read')
      throw error
    }
  }
  const [main] = relationships(await read(entryOf(entries, '_rels/.rels')), '/officeDocument', '')
  if (!main) throw new FormulaResultsError('_rels/.rels', 'names no workbook')
  const workbook = entryOf(entries, main)
  const slash = main.lastIndexOf('/')
  const rels = `${main.slice(0, slash + 1)}_rels/${main.slice(slash + 1)}.rels`
  const worksheets = relationships(await read(entryOf(entries, rels)), '/worksheet', main).map(
    (part) => entryOf(entries, part),
  )
  return { workbook, worksheets }
}

/** The workbook part with fullCalcOnLoad set; throws when its markup cannot be read. */
export function workbookWithFullCalc(xml: string, part: string): string {
  const after = ensureFullCalcOnLoad(xml)
  if (!hasFullCalcOnLoad(after))
    throw new FormulaResultsError(part, 'could not be marked to recalculate on open')
  return after
}

/**
 * The parts a value-changing save rewrites (docs/spec/editors/spreadsheet.md, Formula
 * results in the saved file): every worksheet without its formula results, and the
 * workbook with fullCalcOnLoad. Throws FormulaResultsError when a part cannot be processed.
 */
export async function formulaResultsRemoved(
  source: Pick<EntrySource, 'paths' | 'readText'>,
): Promise<{ replaced: Map<string, string>; manual: boolean }> {
  const replaced = new Map<string, string>()
  const { workbook, worksheets } = await formulaResultParts(source)
  for (const sheet of worksheets) {
    const before = await source.readText(sheet)
    const after = withoutFormulaResults(before, sheet)
    if (after !== before) replaced.set(sheet, after)
  }
  const before = await source.readText(workbook)
  const after = workbookWithFullCalc(before, workbook)
  if (after !== before) replaced.set(workbook, after)
  return { replaced, manual: calculatesManually(after) }
}

/** Whether the workbook's own calcPr asks for manual calculation (`calcMode="manual"`). */
export function calculatesManually(workbookXml: string): boolean {
  try {
    for (const tag of xmlTags(workbookXml))
      if (tag.kind === 'start' && tag.local === 'calcPr' && ours(tag))
        return attributeValue(tag, 'calcMode') === 'manual'
  } catch (error) {
    if (!(error instanceof XmlUnreadable)) throw error
  }
  return false
}
