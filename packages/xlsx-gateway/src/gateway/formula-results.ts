// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors/spreadsheet.md): a save never writes
// an engine-computed value into <v>. A save that changes what formulas may read leaves every
// formula cell, and every cell of an array or data-table range, without its cached value
// and asks for a full calculation on open. One function for the editor and the CLI. Cells
// are read through the tag reader: SpreadsheetML elements by namespace binding (Transitional
// or Strict), attributes in either quote style, comments, CDATA and processing instructions
// skipped.
import {
  attributeValue,
  startTagText,
  xmlTags,
  XmlUnreadable,
  type XmlTag,
} from '@gladoffice/platform/xml-tag'
import { ensureFullCalcOnLoad, hasFullCalcOnLoad, type EntrySource } from './xlsx-core'

const SPREADSHEETML = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
])
const WORKBOOK = 'xl/workbook.xml'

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
 * A worksheet part with every formula cell's `<v>` and `t` removed, and those of every cell
 * of an array or data-table range (`<f t="array|dataTable" ref>`); null when the part
 * cannot be read (it is then left as written). Everything else is kept as written.
 */
export function withoutFormulaResults(xml: string): string | null {
  const out: string[] = []
  let copied = 0
  const keepUntil = (at: number) => {
    out.push(xml.slice(copied, at))
    copied = at
  }
  const ranges: Area[] = []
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
    const inRange = ranges.some(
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
  try {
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
            ranges.push(area)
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
        row = r === undefined ? row + 1 : Number(r)
        if (!Number.isInteger(row) || row < 1) throw new XmlUnreadable()
        column = 0
      } else if (tag.local === 'c') {
        const r = attributeValue(tag, 'r')
        const at = r === undefined ? { row, column: column + 1 } : cellAt(r)
        if (!at) throw new XmlUnreadable()
        row = at.row
        column = at.column
        const current = {
          tag,
          row,
          column,
          formula: false,
          open: undefined,
          drops: [],
        }
        if (tag.selfClosing) finish(current)
        else cell = current
      }
    }
  } catch (error) {
    if (error instanceof XmlUnreadable) return null
    throw error
  }
  keepUntil(xml.length)
  return out.join('')
}

/** The relationship targets of a part's relationships part, by type ending. */
function targets(relsXml: string, typeEnd: string, base: string): string[] {
  const found: string[] = []
  for (const tag of xmlTags(relsXml)) {
    if (tag.kind !== 'start' || tag.local !== 'Relationship') continue
    if (attributeValue(tag, 'TargetMode') === 'External') continue
    const type = attributeValue(tag, 'Type') ?? ''
    const target = attributeValue(tag, 'Target')
    if (!type.endsWith(typeEnd) || !target) continue
    const path = target.startsWith('/') ? target.slice(1) : base + target
    // resolve "../" steps
    const parts: string[] = []
    for (const part of path.split('/'))
      if (part === '..') parts.pop()
      else if (part !== '.') parts.push(part)
    found.push(parts.join('/'))
  }
  return found
}

/**
 * The parts a changed save rewrites (docs/spec/editors/spreadsheet.md, Formula results in
 * the saved file): every worksheet without its formula results, and the workbook with
 * fullCalcOnLoad; `unreadable` names the parts left as written.
 */
export async function formulaResultsRemoved(
  source: Pick<EntrySource, 'has' | 'readText'>,
): Promise<{ replaced: Map<string, string>; unreadable: string[]; manual: boolean }> {
  const replaced = new Map<string, string>()
  const unreadable: string[] = []
  let manual = false
  let workbook = WORKBOOK
  try {
    if (await source.has('_rels/.rels'))
      workbook = targets(await source.readText('_rels/.rels'), '/officeDocument', '')[0] ?? WORKBOOK
  } catch {
    unreadable.push('_rels/.rels')
  }
  const folder = workbook.slice(0, workbook.lastIndexOf('/') + 1)
  const rels = `${folder}_rels/${workbook.slice(folder.length)}.rels`
  let sheets: string[] = []
  try {
    if (await source.has(rels)) sheets = targets(await source.readText(rels), '/worksheet', folder)
  } catch {
    unreadable.push(rels)
  }
  for (const sheet of sheets) {
    if (!(await source.has(sheet))) continue
    const before = await source.readText(sheet)
    const after = withoutFormulaResults(before)
    if (after === null) unreadable.push(sheet)
    else if (after !== before) replaced.set(sheet, after)
  }
  if (await source.has(workbook)) {
    const before = await source.readText(workbook)
    const after = ensureFullCalcOnLoad(before)
    if (!hasFullCalcOnLoad(after)) unreadable.push(workbook)
    else if (after !== before) replaced.set(workbook, after)
    manual = calculatesManually(after)
  } else unreadable.push(workbook)
  return { replaced, unreadable, manual }
}

/** Whether the workbook's own calcPr asks for manual calculation (`calcMode="manual"`). */
export function calculatesManually(workbookXml: string): boolean {
  try {
    for (const tag of xmlTags(workbookXml))
      if (tag.kind === 'start' && tag.depth === 1 && tag.local === 'calcPr' && ours(tag))
        return attributeValue(tag, 'calcMode') === 'manual'
  } catch (error) {
    if (!(error instanceof XmlUnreadable)) throw error
  }
  return false
}
