// SPDX-License-Identifier: Apache-2.0
// The one way a save finds the workbook part and its worksheets (docs/spec/editors/
// spreadsheet.md, Relationships): the package relationship of exactly the Office
// officeDocument type, the workbook's relationships of exactly the worksheet type, and each
// <sheet>'s id in the Office relationships namespace under whatever prefix binds it, all
// through the canonical reader. The save planner, the cross-sheet pass and the removal of
// formula results use it; anything ambiguous refuses (Codex review 12).
import { attributeValue, xmlTags } from '@gladoffice/platform/xml-tag'
import {
  canonicalPart,
  isRelationshipType,
  NonCanonicalPart,
  relationshipTargets,
} from './canonical-xml'
import type { EntrySource } from './xlsx-core'

/** A part the save cannot process: the save fails with this message. */
export class FormulaResultsError extends Error {
  constructor(part: string, why: string) {
    super(`The workbook could not be saved: ${part} ${why}.`)
    this.name = 'FormulaResultsError'
  }
}

type PartReader = Pick<EntrySource, 'paths' | 'readText'>

/** the other kinds of sheet a workbook names (ECMA-376 Part 1, 12.3) */
const SHEET_KINDS = ['chartsheet', 'dialogsheet', 'xlMacrosheet'] as const

const SPREADSHEETML = new Set([
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://purl.oclc.org/ooxml/spreadsheetml/main',
])
const RELATIONSHIPS_NAMESPACES = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
])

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

/** `xl/workbook.xml` → `xl/_rels/workbook.xml.rels` */
export const relsOf = (part: string): string => {
  const slash = part.lastIndexOf('/')
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
}

/** The workbook of a package and its worksheets, as ZIP entry names. */
export interface WorkbookParts {
  readonly workbook: string
  /** every worksheet the workbook's relationships name */
  readonly worksheets: readonly string[]
  /** sheet name → its part (a worksheet, chart sheet, dialog or macro sheet) */
  readonly sheets: ReadonlyMap<string, string>
}

/**
 * The workbook and its worksheets. A read (`{ read: true }`) takes the workbook part as it
 * is, so a workbook the save refuses still opens; the relationships are read the one way.
 */
export async function workbookParts(
  source: PartReader,
  options: { read?: boolean } = {},
): Promise<WorkbookParts> {
  const entries = (await source.paths()).filter((name) => !name.endsWith('/'))
  const read = async (part: string, asIs = false) => {
    let text: string
    try {
      text = await source.readText(part)
    } catch (error) {
      if (error instanceof NonCanonicalPart) throw error
      throw new FormulaResultsError(part, 'could not be read')
    }
    return asIs ? text : canonicalPart(text, part)
  }
  const relationships = async (relsPart: string) =>
    relationshipTargets(await read(entryOf(entries, relsPart)), relsPart)
  const main = (await relationships('_rels/.rels')).find(
    (relationship) =>
      isRelationshipType(relationship.type, 'officeDocument') && !relationship.external,
  )?.part
  if (!main) throw new FormulaResultsError('_rels/.rels', 'names no workbook')
  const workbook = entryOf(entries, main)
  // every kind of sheet by id; only worksheets hold cells whose values a save removes
  const targets = new Map<string, string>()
  const worksheets: string[] = []
  for (const relationship of await relationships(relsOf(main))) {
    if (!relationship.part) continue
    const worksheet = isRelationshipType(relationship.type, 'worksheet')
    if (!worksheet && !SHEET_KINDS.some((kind) => isRelationshipType(relationship.type, kind)))
      continue
    const entry = entryOf(entries, relationship.part)
    targets.set(relationship.id, entry)
    if (worksheet) worksheets.push(entry)
  }
  const workbookXml = await read(workbook, options.read)
  const sheets = new Map<string, string>()
  const used = new Set<string>()
  for (const element of sheetElements(workbookXml, workbook)) {
    const part = element.id === undefined ? undefined : targets.get(element.id)
    if (element.name === undefined || part === undefined) continue
    if (sheets.has(element.name))
      throw new NonCanonicalPart(workbook, `two sheets named ${element.name}`)
    if (used.has(part)) throw new NonCanonicalPart(workbook, `two sheets sharing ${part}`)
    sheets.set(element.name, part)
    used.add(part)
  }
  return { workbook, worksheets, sheets }
}

/** A workbook's <sheet> element: its span, its name and its Office relationship id. */
export interface SheetElementSpan {
  readonly start: number
  readonly end: number
  readonly name: string | undefined
  readonly id: string | undefined
}

/**
 * The workbook's <sheet> elements (workbook/sheets/sheet in SpreadsheetML), each id read
 * in the Office relationships namespace under whatever prefix binds it; a sheet with two
 * such ids refuses. A workbook that declares no namespace at all (hand-written test parts,
 * minimal writers) has its sheets in no namespace and its ids on an unbound prefix: there
 * an unbound `*:id` is the id, as nothing else can be meant; Excel opens no such file.
 */
export function sheetElements(workbookXml: string, part = 'xl/workbook.xml'): SheetElementSpan[] {
  const found: SheetElementSpan[] = []
  // prefix → namespace in scope, per open element
  const scopes: Map<string, string>[] = []
  let open:
    { start: number; depth: number; name: string | undefined; id: string | undefined } | undefined
  for (const tag of xmlTags(workbookXml)) {
    if (tag.kind === 'end') {
      scopes.pop()
      if (open && tag.depth === open.depth) {
        found.push({ start: open.start, end: tag.end, name: open.name, id: open.id })
        open = undefined
      }
      continue
    }
    const scope = new Map(scopes.at(-1))
    for (const attribute of tag.attributes)
      if (attribute.name.startsWith('xmlns:')) scope.set(attribute.name.slice(6), attribute.value)
    if (!tag.selfClosing) scopes.push(scope)
    if (tag.local !== 'sheet' || tag.depth !== 2) continue
    const unqualified = tag.namespace === undefined
    if (!unqualified && !SPREADSHEETML.has(tag.namespace!)) continue
    const ids = tag.attributes.filter((attribute) => {
      if (!attribute.name.endsWith(':id') || attribute.name.startsWith('xmlns:')) return false
      const namespace = scope.get(attribute.name.slice(0, -3))
      return namespace === undefined ? unqualified : RELATIONSHIPS_NAMESPACES.has(namespace)
    })
    if (ids.length > 1) throw new NonCanonicalPart(part, 'a sheet with two relationship ids')
    const element = { name: attributeValue(tag, 'name'), id: ids[0]?.value }
    if (tag.selfClosing) found.push({ start: tag.start, end: tag.end, ...element })
    else open = { start: tag.start, depth: tag.depth, ...element }
  }
  return found
}
