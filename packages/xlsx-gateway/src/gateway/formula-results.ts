// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a save never writes
// an engine-computed value into <v>. A save that changes what formulas may read leaves every
// formula cell, and every cell of an array or data-table range (as the sheet has it now, or
// as the original file had it before this save), without its cached value, keeps exactly
// what the save itself wrote, and asks for a full calculation on open. One classifier and
// one function for the editor and the CLI. Every part is read through the canonical reader
// (canonical-xml.ts): a part the save cannot rewrite safely stops it.
import {
  attributeValue,
  startTagText,
  xmlTags,
  XmlUnreadable,
  type XmlTag,
} from '@gladoffice/platform/xml-tag'
import { canonicalPart, NonCanonicalPart, relationshipTargets } from './canonical-xml'
import { ensureFullCalcOnLoad, hasFullCalcOnLoad, type EntrySource } from './xlsx-core'
import { shiftCellArea, StructuralShiftError, type StructuralOp } from './xlsx-structure'

/**
 * Every kind of save operation, as value-changing (formulas may read what it changes) or
 * format-only (docs/spec/editors/spreadsheet.md, One classifier). Hiding rows or columns,
 * outlines and filters change what SUBTOTAL and AGGREGATE read, so they change values. The
 * editor and the CLI map their requests onto these names.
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
  'set-rows-hidden': 'value',
  'set-cols-hidden': 'value',
  'set-rows-outline': 'value',
  'set-cols-outline': 'value',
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
const OFFICE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const STRICT_RELATIONSHIPS = 'http://purl.oclc.org/ooxml/officeDocument/relationships'

/** A part the pass cannot process: the save fails with this message. */
export class FormulaResultsError extends Error {
  constructor(part: string, why: string) {
    super(`The workbook could not be saved: ${part} ${why}.`)
    this.name = 'FormulaResultsError'
  }
}

/** A cell range, 1-based and inclusive. */
export interface Area {
  readonly top: number
  readonly left: number
  readonly bottom: number
  readonly right: number
}

/** A cell, 0-based like CellEdit. */
export interface CellRef {
  readonly row: number
  readonly column: number
}

/** What a save batch did, keyed by each sheet's ORIGINAL name. */
export interface BatchCells {
  /** the cells the batch wrote (values and formulas), in the saved sheet's coordinates */
  readonly written: ReadonlyMap<string, readonly CellRef[]>
  /**
   * whole ranges the batch wrote (constant fills), 0-BASED and inclusive like CellRef, in
   * the saved sheet's coordinates; a cell inside one counts as written
   */
  readonly filled?: ReadonlyMap<string, readonly Area[]>
  /** the row and column operations, in order */
  readonly structural: ReadonlyMap<string, readonly StructuralOp[]>
  /** original name → saved name; a sheet added in the batch has no original */
  readonly renames: ReadonlyMap<string, string>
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

const unreadable = (part: string) =>
  new FormulaResultsError(part, 'holds markup the save cannot read')

/**
 * The array and data-table ranges of a worksheet (`<f t="array|dataTable" ref>`), from the
 * whole part or from one band of it (the part's start, some rows, its end): a large sheet
 * read in bands collects them band by band. Throws XmlUnreadable on markup it cannot read.
 */
export function arrayRanges(xml: string): Area[] {
  const ranges: Area[] = []
  for (const tag of xmlTags(xml)) {
    if (tag.kind !== 'start' || tag.local !== 'f' || !ours(tag)) continue
    const type = attributeValue(tag, 't')
    const ref = attributeValue(tag, 'ref')
    if ((type !== 'array' && type !== 'dataTable') || !ref) continue
    const area = areaOf(ref)
    if (!area) throw new XmlUnreadable()
    ranges.push(area)
  }
  return ranges
}

/// One range through the ops; a row move that splits it is followed row by row.
function shiftArea(area: Area, ops: readonly StructuralOp[]): Area[] {
  const cell = (a: Area) => ({
    startRow: a.top - 1,
    endRow: a.bottom - 1,
    startColumn: a.left - 1,
    endColumn: a.right - 1,
  })
  try {
    const moved = shiftCellArea(cell(area), ops)
    return moved === null
      ? []
      : [
          {
            top: moved.startRow + 1,
            bottom: moved.endRow + 1,
            left: moved.startColumn + 1,
            right: moved.endColumn + 1,
          },
        ]
  } catch (error) {
    if (!(error instanceof StructuralShiftError) || area.top === area.bottom) throw error
    const rows: Area[] = []
    for (let row = area.top; row <= area.bottom; row += 1)
      rows.push(...shiftArea({ ...area, top: row, bottom: row }, ops))
    return rows
  }
}

/**
 * Where the original file's ranges lie after the batch's row and column operations:
 * inserts move or grow them, deletes shrink them (a range whose anchor row or column is
 * gone keeps its surviving cells, which still lose their values), moves carry them.
 */
export function shiftedRanges(ranges: readonly Area[], ops: readonly StructuralOp[]): Area[] {
  if (!ops.some((op) => 'index' in op)) return [...ranges]
  return ranges.flatMap((area) => shiftArea(area, ops))
}

export interface StripOptions {
  /** the cells this save wrote, as `${row}|${column}`, 1-based (the stripper's coordinates) */
  readonly written?: ReadonlySet<string>
  /** ranges this save wrote whole (constant fills), 1-based; a cell inside one counts as written */
  readonly filled?: readonly Area[]
  /** the original file's ranges in the saved sheet's coordinates (shiftedRanges) */
  readonly former?: readonly Area[]
  /** the part, named in a refusal */
  readonly part?: string
}

/**
 * Removes formula results from a worksheet given whole or in bands of rows (each band a
 * well-formed document: the part's start, some rows, its end). Every formula cell loses
 * `<v>` and `t`; every other cell inside a current range (not its anchor) or a former range
 * loses `<v>`, `<is>` and `t`, unless this save wrote it. The ranges a band opens carry
 * over to the next; a range is dropped once the rows pass it. Each band is read through the
 * canonical reader first (NonCanonicalPart).
 */
export function formulaResultsStripper(options: StripOptions = {}): (xml: string) => string {
  const part = options.part ?? 'a worksheet'
  const written = options.written ?? new Set<string>()
  const filled = options.filled ?? []
  let former = [...(options.former ?? [])].sort((a, b) => a.top - b.top)
  let active: Area[] = []
  const inside = (areas: readonly Area[], row: number, column: number) =>
    areas.some(
      (area) =>
        row >= area.top && row <= area.bottom && column >= area.left && column <= area.right,
    )
  return (band) => {
    const xml = canonicalPart(band, part)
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
          anchor: boolean
          open: number | undefined
          drops: { local: string; from: number; to: number }[]
        }
      | undefined
    const finish = (current: NonNullable<typeof cell>) => {
      const ranged =
        !current.anchor &&
        !written.has(`${current.row}|${current.column}`) &&
        !inside(filled, current.row, current.column) &&
        (inside(active, current.row, current.column) || inside(former, current.row, current.column))
      if (!current.formula && !ranged) return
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
            if (!area) throw unreadable(part)
            active.push(area)
            cell.anchor = true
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
        if (!Number.isInteger(next) || next < 1 || next < row) throw unreadable(part)
        row = next
        column = 0
        // ranges the rows have passed can hold no later cell
        if (active.some((area) => area.bottom < row))
          active = active.filter((area) => area.bottom >= row)
        if (former.some((area) => area.bottom < row))
          former = former.filter((area) => area.bottom >= row)
      } else if (tag.local === 'c') {
        const r = attributeValue(tag, 'r')
        const at = r === undefined ? { row, column: column + 1 } : cellAt(r)
        if (!at) throw unreadable(part)
        column = at.column
        const current = {
          tag,
          row: at.row,
          column,
          formula: false,
          anchor: false,
          open: undefined,
          drops: [],
        }
        if (tag.selfClosing) finish(current)
        else cell = current
      }
    }
    keepUntil(xml.length)
    return out.join('')
  }
}

/**
 * A worksheet part without its formula results (formulaResultsStripper); throws
 * NonCanonicalPart or FormulaResultsError naming `part` when it cannot be processed.
 */
export function withoutFormulaResults(
  xml: string,
  part = 'a worksheet',
  options: Omit<StripOptions, 'part'> = {},
): string {
  try {
    return formulaResultsStripper({ ...options, part })(xml)
  } catch (error) {
    if (error instanceof XmlUnreadable) throw unreadable(part)
    throw error
  }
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

type PartReader = Pick<EntrySource, 'paths' | 'readText'>

/// The package's entries and a reader of its parts in the canonical spelling.
async function packageOf(source: PartReader) {
  const entries = (await source.paths()).filter((name) => !name.endsWith('/'))
  const read = async (part: string) => {
    let text: string
    try {
      text = await source.readText(part)
    } catch {
      throw new FormulaResultsError(part, 'could not be read')
    }
    return canonicalPart(text, part)
  }
  const relationships = async (relsPart: string) =>
    relationshipTargets(await read(entryOf(entries, relsPart)), relsPart)
  const workbookPart = async () => {
    const main = (await relationships('_rels/.rels')).find(
      (relationship) => relationship.type.endsWith('/officeDocument') && !relationship.external,
    )?.part
    if (!main) throw new FormulaResultsError('_rels/.rels', 'names no workbook')
    return main
  }
  return { entries, read, relationships, workbookPart }
}

const relsOf = (part: string) => {
  const slash = part.lastIndexOf('/')
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
}

/** The workbook part and its worksheets, as ZIP entry names (docs/spec, Every part, or no save). */
export async function formulaResultParts(
  source: PartReader,
): Promise<{ workbook: string; worksheets: string[] }> {
  const pkg = await packageOf(source)
  const main = await pkg.workbookPart()
  const worksheets = (await pkg.relationships(relsOf(main)))
    .filter((relationship) => relationship.type.endsWith('/worksheet') && relationship.part)
    .map((relationship) => entryOf(pkg.entries, relationship.part!))
  return { workbook: entryOf(pkg.entries, main), worksheets }
}

/**
 * Every worksheet of the workbook by its sheet name, as ZIP entry names: the workbook's
 * <sheet r:id> through the one relationship reader, entries matched without regard to case.
 */
export async function sheetParts(source: PartReader): Promise<Map<string, string>> {
  const pkg = await packageOf(source)
  const main = await pkg.workbookPart()
  const targets = new Map(
    (await pkg.relationships(relsOf(main)))
      .filter((relationship) => relationship.type.endsWith('/worksheet') && relationship.part)
      .map((relationship) => [relationship.id, relationship.part!]),
  )
  const workbookXml = await pkg.read(entryOf(pkg.entries, main))
  const found = new Map<string, string>()
  // the prefixes bound to the relationships namespace, per open element
  const scopes: Set<string>[] = []
  for (const tag of xmlTags(workbookXml)) {
    if (tag.kind === 'end') {
      scopes.pop()
      continue
    }
    const scope = new Set(scopes.at(-1))
    for (const attribute of tag.attributes) {
      if (!attribute.name.startsWith('xmlns:')) continue
      const prefix = attribute.name.slice(6)
      if (attribute.value === OFFICE_RELATIONSHIPS || attribute.value === STRICT_RELATIONSHIPS)
        scope.add(prefix)
      else scope.delete(prefix)
    }
    if (!tag.selfClosing) scopes.push(scope)
    if (tag.local !== 'sheet' || !ours(tag) || tag.depth !== 2) continue
    const name = attributeValue(tag, 'name')
    const id = tag.attributes.find(
      (attribute) => attribute.name.endsWith(':id') && scope.has(attribute.name.slice(0, -3)),
    )?.value
    const part = id === undefined ? undefined : targets.get(id)
    if (name === undefined || part === undefined) continue
    found.set(name, entryOf(pkg.entries, part))
  }
  return found
}

/** The workbook part with fullCalcOnLoad set; throws when it cannot be marked. */
export function workbookWithFullCalc(xml: string, part: string): string {
  const after = ensureFullCalcOnLoad(canonicalPart(xml, part))
  if (!hasFullCalcOnLoad(after))
    throw new FormulaResultsError(part, 'could not be marked to recalculate on open')
  return after
}

/**
 * How each worksheet of `saved` is stripped, by its ZIP entry: the one plan every save
 * path uses. A sheet is matched to its original through `batch.renames` (else by name);
 * its options carry the cells and ranges the batch wrote and the original's array and
 * data-table ranges moved by the batch's row and column operations. A worksheet the
 * workbook does not list by name gets empty options. `originalRanges`, when given, reads an
 * original worksheet's ranges instead of `arrayRanges` over the whole part (a caller that
 * reads large parts in bands collects them band by band). Reads only the small parts of
 * `saved` and `original` (relationships and workbook) unless `originalRanges` is absent.
 */
export async function sheetStripOptions(
  saved: PartReader,
  original?: PartReader,
  batch?: BatchCells,
  originalRanges?: (part: string) => Promise<Area[]>,
): Promise<Map<string, StripOptions>> {
  const { worksheets } = await formulaResultParts(saved)
  const sheets = await sheetParts(saved)
  const originals = original ? await sheetParts(original) : new Map<string, string>()
  const originalName = new Map<string, string>()
  const renamedAway = new Set(batch?.renames.keys() ?? [])
  for (const name of originals.keys()) if (!renamedAway.has(name)) originalName.set(name, name)
  for (const [from, to] of batch?.renames ?? []) originalName.set(to, from)
  const rangesOf = async (part: string): Promise<Area[]> => {
    if (originalRanges) return originalRanges(part)
    const xml = canonicalPart(await original!.readText(part), part)
    try {
      return arrayRanges(xml)
    } catch (error) {
      if (error instanceof XmlUnreadable) throw unreadable(part)
      throw error
    }
  }
  const plan = new Map<string, StripOptions>()
  for (const [name, sheet] of sheets) {
    const from = originalName.get(name)
    if (from === undefined) {
      plan.set(sheet, {})
      continue
    }
    const originalPart = originals.get(from)
    const former =
      original && originalPart !== undefined
        ? shiftedRanges(await rangesOf(originalPart), batch?.structural.get(from) ?? [])
        : []
    const written = new Set(
      (batch?.written.get(from) ?? []).map((cell) => `${cell.row + 1}|${cell.column + 1}`),
    )
    const filled = (batch?.filled?.get(from) ?? []).map((area) => ({
      top: area.top + 1,
      left: area.left + 1,
      bottom: area.bottom + 1,
      right: area.right + 1,
    }))
    plan.set(sheet, { written, filled, former })
  }
  // worksheets the workbook does not list by name still lose their results
  for (const sheet of worksheets) if (!plan.has(sheet)) plan.set(sheet, {})
  return plan
}

/**
 * The parts a value-changing save rewrites (docs/spec/editors/spreadsheet.md, Formula
 * results in the saved file): every worksheet of `saved` without its formula results, and
 * the workbook with fullCalcOnLoad. With the `original` file and the `batch`, the cells of
 * the original's array and data-table ranges (moved by the batch's row and column
 * operations) lose their values too, except the cells the batch wrote. Throws
 * NonCanonicalPart or FormulaResultsError when a part cannot be processed.
 */
export async function formulaResultsRemoved(
  saved: PartReader,
  original?: PartReader,
  batch?: BatchCells,
): Promise<{ replaced: Map<string, string>; manual: boolean }> {
  const replaced = new Map<string, string>()
  const { workbook } = await formulaResultParts(saved)
  for (const [sheet, options] of await sheetStripOptions(saved, original, batch)) {
    const before = await saved.readText(sheet)
    const after = withoutFormulaResults(before, sheet, options)
    if (after !== before) replaced.set(sheet, after)
  }
  const before = await saved.readText(workbook)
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

export { NonCanonicalPart }
