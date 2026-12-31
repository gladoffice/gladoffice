// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The one way a read or a save finds the workbook part and its sheets (docs/spec/editors/
// spreadsheet.md, Relationships): the package relationship of exactly the Office
// officeDocument type, the workbook's relationships of exactly the sheet types, and each
// <sheet> of the workbook's one <sheets> list with its id in the Office relationships
// namespace under whatever prefix binds it. A save reads every part through the canonical
// reader and refuses anything ambiguous; a read takes the parts as they are and the first
// of two (Codex reviews 12 and 13). Build it once per read or save and pass it on.
import { SPREADSHEETML_NAMESPACES } from '@gladoffice/ooxml-repair/opc'
import { attributeValue, xmlTags } from '@gladoffice/platform/xml-tag'
import {
  packagePart,
  isRelationshipType,
  NonCanonicalPart,
  relationshipTargets,
  type RelationshipTarget,
} from './canonical-xml'
import type { EntrySource } from '../gateway/xlsx-gateway'

/** A part the save cannot process: the save fails with this message. */
export class FormulaResultsError extends Error {
  constructor(
    part: string,
    readonly why: string,
  ) {
    super(`The workbook could not be saved: ${part} ${why}.`)
    this.name = 'FormulaResultsError'
  }
}

/** Why a part matched by more than one ZIP entry refuses every save, a plain one too. */
export const STORED_TWICE = 'is stored twice, in different letter case'

type PartReader = Pick<EntrySource, 'paths' | 'readText'>

/** the kinds of sheet a workbook names besides worksheets (no cells a save rewrites) */
const OTHER_SHEET_KINDS = ['chartsheet', 'dialogsheet', 'xlMacrosheet', 'xlIntlMacrosheet'] as const

// Transitional, Strict and the Excel 2007 beta namespace, as every package reader takes them
const SPREADSHEETML = new Set<string>(SPREADSHEETML_NAMESPACES)
const RELATIONSHIPS_NAMESPACES = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
])
const MARKUP_COMPATIBILITY = 'http://schemas.openxmlformats.org/markup-compatibility/2006'

const fold = (name: string) => name.replaceAll('\\', '/').toLowerCase()

/** The package's entries by their folded names, indexed once. */
function entryIndex(entries: readonly string[]): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const name of entries) {
    if (name.endsWith('/')) continue
    const key = fold(name)
    const list = index.get(key)
    if (list) list.push(name)
    else index.set(key, [name])
  }
  return index
}

/**
 * The ZIP entry of a part, matched as Open Packaging Conventions match part names (letter
 * case ignored); throws when no entry or more than one matches.
 */
export function entryOf(entries: readonly string[], part: string): string {
  return entryIn(entryIndex(entries), part)
}

function entryIn(index: ReadonlyMap<string, readonly string[]>, part: string): string {
  const matches = index.get(fold(part)) ?? []
  if (matches.length === 1) return matches[0]!
  throw new FormulaResultsError(part, matches.length ? STORED_TWICE : 'is missing')
}

/** `xl/workbook.xml` → `xl/_rels/workbook.xml.rels` */
export const relsOf = (part: string): string => {
  const slash = part.lastIndexOf('/')
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
}

/** What a tab is: only worksheets hold cells a save edits. */
export type SheetKind = 'worksheet' | (typeof OTHER_SHEET_KINDS)[number]

/** The workbook of a package and its sheets, as ZIP entry names. */
export interface WorkbookParts {
  readonly workbook: string
  /** every worksheet the workbook's relationships name */
  readonly worksheets: readonly string[]
  /**
   * sheet name → its kind, by the type of the relationship its own `<sheet>` names (never
   * by another relationship to the same part; Codex review 15)
   */
  readonly kinds: ReadonlyMap<string, SheetKind>
  /** sheet name → its part (a worksheet, chart sheet, dialog or macro sheet) */
  readonly sheets: ReadonlyMap<string, string>
  /** every sheet name in tab order, a sheet without a part included */
  readonly names: readonly string[]
  /** sheet name → its sheetId, where it has one */
  readonly sheetIds: ReadonlyMap<string, string>
  /** the cell metadata part (dynamic arrays), when the workbook has one */
  readonly metadata: string | undefined
  /** the ZIP entry of a part path, letter case ignored; undefined when there is none */
  entry(part: string): string | undefined
}

/**
 * The workbook and its sheets. A save (the default) reads every part through the canonical
 * reader and refuses what is ambiguous; a read (\`{ read: true }\`) checks nothing, takes the
 * first of two and skips what it cannot resolve, so a workbook the save refuses still opens.
 */
export async function workbookParts(
  source: PartReader,
  options: { read?: boolean } = {},
): Promise<WorkbookParts> {
  const reading = options.read === true
  const index = entryIndex(await source.paths())
  const entry = (part: string) => {
    const matches = index.get(fold(part))
    return matches?.length === 1 || (reading && matches?.length) ? matches[0] : undefined
  }
  const resolve = (part: string) => (reading ? entry(part) : entryIn(index, part))
  const read = async (part: string) => {
    let text: string
    try {
      text = await source.readText(part)
    } catch (error) {
      if (error instanceof NonCanonicalPart) throw error
      throw new FormulaResultsError(part, 'could not be read')
    }
    // the workbook and its relationships: read by namespace where the writers handle them
    return reading ? text : packagePart(text, part).text
  }
  const relationships = async (relsPart: string) => {
    const found = resolve(relsPart)
    if (found === undefined) return []
    return relationshipTargets(await read(found), relsPart, { read: reading })
  }
  /** the part of a relationship the save works on; a read skips one that names none */
  const needed = ({ part, external, target }: RelationshipTarget, relsPart: string) => {
    if (part === undefined && !external && !reading)
      throw new NonCanonicalPart(relsPart, `a target that does not name a part (${target})`)
    return part
  }
  const document = (await relationships('_rels/.rels')).find(
    (relationship) =>
      isRelationshipType(relationship.type, 'officeDocument') && !relationship.external,
  )
  const main =
    (document && needed(document, '_rels/.rels')) ?? (reading ? 'xl/workbook.xml' : undefined)
  if (!main) throw new FormulaResultsError('_rels/.rels', 'names no workbook')
  const workbook = resolve(main)
  if (workbook === undefined) throw new FormulaResultsError(main, 'is missing')
  const targets = new Map<string, { part: string; kind: SheetKind }>()
  const worksheets: string[] = []
  let metadata: string | undefined
  for (const relationship of await relationships(relsOf(main))) {
    if (targets.has(relationship.id)) continue
    const kind = (['sheetMetadata', 'worksheet', ...OTHER_SHEET_KINDS] as const).find((type) =>
      isRelationshipType(relationship.type, type),
    )
    if (kind === undefined) continue
    const target = needed(relationship, relsOf(main))
    const part = target && resolve(target)
    if (part === undefined) continue
    if (kind === 'sheetMetadata') {
      metadata ??= part
      continue
    }
    targets.set(relationship.id, { part, kind })
    if (kind === 'worksheet') worksheets.push(part)
  }
  const kinds = new Map<string, SheetKind>()
  const sheets = new Map<string, string>()
  const names: string[] = []
  const sheetIds = new Map<string, string>()
  const used = new Set<string>()
  const seen = new Set<string>()
  for (const element of sheetElements(await read(workbook), workbook, options)) {
    if (element.name === undefined) continue
    const target = element.id === undefined ? undefined : targets.get(element.id)
    const part = target?.part
    if (seen.has(element.name)) {
      if (reading) continue
      throw new NonCanonicalPart(workbook, `two sheets named ${element.name}`)
    }
    names.push(element.name)
    seen.add(element.name)
    if (element.sheetId !== undefined) sheetIds.set(element.name, element.sheetId)
    if (part === undefined) continue
    if (used.has(part)) {
      if (reading) continue
      throw new NonCanonicalPart(workbook, `two sheets sharing ${part}`)
    }
    sheets.set(element.name, part)
    kinds.set(element.name, target!.kind)
    used.add(part)
  }
  // a part a tab names as a chart, dialog or macro sheet is no worksheet, whatever other
  // relationship points at it
  const others = new Set(
    [...kinds].filter(([, kind]) => kind !== 'worksheet').map(([name]) => sheets.get(name)),
  )
  return {
    workbook,
    worksheets: worksheets.filter((part) => !others.has(part)),
    kinds,
    sheets,
    names,
    sheetIds,
    metadata,
    entry,
  }
}

/** Why no save can change a value in this workbook, for its package alone; undefined when one can. */
export async function packageRefusal(source: PartReader): Promise<string | undefined> {
  try {
    await workbookParts(source)
    return undefined
  } catch (error) {
    if (error instanceof NonCanonicalPart || error instanceof FormulaResultsError)
      return error.message
    throw error
  }
}

/** A workbook's <sheet> element: its span, its name and its Office relationship id. */
export interface SheetElementSpan {
  readonly start: number
  readonly end: number
  readonly name: string | undefined
  readonly id: string | undefined
  readonly sheetId: string | undefined
}

/**
 * The <sheet> elements of the workbook's one <sheets> list, a direct child of its root
 * (Codex review 13): a <sheet> anywhere else (an extension's history, say) is not a sheet.
 * Each id is read in the Office relationships namespace under whatever prefix binds it; a
 * sheet with two such ids refuses. A save meets a list inside mc:AlternateContent refused
 * by the canonical reader first, and refuses two lists; a read takes the first list whose
 * ancestors are the root and markup-compatibility elements only. A workbook that declares
 * no namespace at all (hand-written test parts, minimal writers) has its sheets in no
 * namespace and its ids on an unbound prefix: there an unbound \`*:id\` is the id, as nothing
 * else can be meant; Excel opens no such file.
 */
export function sheetElements(
  workbookXml: string,
  part = 'xl/workbook.xml',
  options: { read?: boolean } = {},
): SheetElementSpan[] {
  const found: SheetElementSpan[] = []
  // per open element: prefix → namespace in scope, and whether it is markup compatibility
  const open: { scope: Map<string, string>; mc: boolean; sheets: boolean }[] = []
  let lists = 0
  let sheet:
    | {
        start: number
        depth: number
        name: string | undefined
        id: string | undefined
        sheetId: string | undefined
      }
    | undefined
  const ours = (namespace: string | undefined) =>
    namespace === undefined || SPREADSHEETML.has(namespace)
  for (const tag of xmlTags(workbookXml)) {
    if (tag.kind === 'end') {
      open.pop()
      if (sheet && tag.depth === sheet.depth) {
        found.push({ ...sheet, end: tag.end })
        sheet = undefined
      }
      continue
    }
    const scope = new Map(open.at(-1)?.scope)
    for (const attribute of tag.attributes)
      if (attribute.name.startsWith('xmlns:')) scope.set(attribute.name.slice(6), attribute.value)
    let isList = false
    if (tag.local === 'sheets' && ours(tag.namespace) && open.length > 0) {
      const top = open.length === 1 || (options.read && open.slice(1).every((parent) => parent.mc))
      if (top && lists === 0) isList = true
      else if (top && open.length === 1 && !options.read)
        throw new NonCanonicalPart(part, 'two sheet lists')
      if (top) lists += 1
    }
    const parent = open.at(-1)
    if (!tag.selfClosing)
      open.push({ scope, mc: tag.namespace === MARKUP_COMPATIBILITY, sheets: isList })
    if (tag.local !== 'sheet' || !parent?.sheets || !ours(tag.namespace)) continue
    const unqualified = tag.namespace === undefined
    const ids = tag.attributes.filter((attribute) => {
      if (!attribute.name.endsWith(':id') || attribute.name.startsWith('xmlns:')) return false
      const namespace = scope.get(attribute.name.slice(0, -3))
      return namespace === undefined ? unqualified : RELATIONSHIPS_NAMESPACES.has(namespace)
    })
    if (ids.length > 1) throw new NonCanonicalPart(part, 'a sheet with two relationship ids')
    const element = {
      name: attributeValue(tag, 'name'),
      id: ids[0]?.value,
      sheetId: attributeValue(tag, 'sheetId'),
    }
    if (tag.selfClosing) found.push({ start: tag.start, end: tag.end, ...element })
    else sheet = { start: tag.start, depth: tag.depth, ...element }
  }
  return found
}
