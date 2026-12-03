// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { FORMULA_REFERENCE_PATTERN, qualifierMatches } from './xlsx-structure'
import { ensureRelationshipNamespace } from './xlsx-namespace'
import { isUnmodeledDefinedName } from './xlsx-defined-names'
import {
  definedNameSpans,
  editDefinedNameBodies,
  editOpenTag,
  withoutEmptyWorkbookChild,
  workbookElements,
} from './xlsx-workbook-xml'
import {
  addOverride,
  addRelationship,
  attributeIn,
  elementMarkup,
  holdsRelationships,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  readOverrides,
  readRelationships,
  rootStartTag,
  setAttribute,
  SPREADSHEETML_NAMESPACES,
  spliceSpans,
  tagAttributes,
  withoutSpans,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'
import { PartNames } from './xlsx-part-names'

/// '>' is legal inside XML attribute values (sheet names can carry it), so
/// element scans consume quoted runs atomically instead of using [^>]*.
const TAG_ATTRIBUTES = `(?:"[^"]*"|'[^']*'|[^>"'])*?`

/// Sheet-level workbook surgery: rename, add, and remove worksheets. Renames
/// rewrite every qualified reference (other sheets' formulas, defined names,
/// chart series, hyperlink anchors); removals fail closed when anything still
/// references the sheet. All operations rebuild workbook.xml's sheet list in
/// the caller-provided final tab order.

export class SheetEditError extends Error {}

/// A save's payloads address a sheet the plan adds by its place in the plan's
/// additions, never by name: its name may be the file name of a sheet the same save
/// renames or deletes. Brackets cannot appear in a sheet name, so the address never
/// meets a real one. A sheet in the file is addressed by its file name.
export function addedSheetRef(index: number): string {
  return `[added:${index}]`
}

/// The place in the plan's additions an address names, or undefined for a file name.
export function addedSheetIndex(ref: string): number | undefined {
  const match = /^\[added:(\d+)\]$/.exec(ref)
  return match ? Number(match[1]) : undefined
}

export interface SheetEditPlan {
  /// original file name → new name, for sheets already in the package
  readonly renames: readonly { readonly sheetName: string; readonly newName: string }[]
  /// final names of new sheets; a sourceSheetName means the part is seeded by
  /// cloning that sheet's part instead of a blank template
  readonly additions: readonly {
    readonly name: string
    readonly sourceSheetName?: string | undefined
  }[]
  /// original file names of sheets to delete
  readonly removals: readonly string[]
  /// the complete final tab order, as final names
  readonly order: readonly string[]
  /// visibility toggles, keyed by original (pre-rename) or added name
  readonly hiddenChanges?: readonly { readonly sheetName: string; readonly hidden: boolean }[]
  /// True when the tab order differs from the file — calcChain sheet indexes
  /// go stale, so the save drops it for Excel to rebuild.
  readonly orderChanged?: boolean
}

export interface SheetAllocation {
  readonly name: string
  readonly path: string
  readonly sheetId: number
  readonly relationshipId: string
}

const INVALID_NAME_CHARACTERS = /[\\/?*[\]:]/

export function validateSheetName(name: string): void {
  if (name.length === 0 || name.length > 31) {
    throw new SheetEditError(`Sheet name "${name}" must be 1-31 characters long.`)
  }
  if (INVALID_NAME_CHARACTERS.test(name)) {
    throw new SheetEditError(
      `Sheet name "${name}" contains a forbidden character (\\ / ? * [ ] :).`,
    )
  }
  if (name.startsWith("'") || name.endsWith("'")) {
    throw new SheetEditError(`Sheet name "${name}" cannot start or end with an apostrophe.`)
  }
}

/// Quotes a sheet name for use as a formula qualifier when Excel requires it
/// (non-identifier characters, or a name that parses as a cell reference).
export function formatSheetQualifier(name: string): string {
  const needsQuoting =
    !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ||
    /^[A-Za-z]{1,3}[0-9]+$/.test(name) ||
    /^(?:TRUE|FALSE)$/i.test(name) ||
    /^R[0-9]*C[0-9]*$/i.test(name)
  return needsQuoting ? `'${name.replaceAll("'", "''")}'` : name
}

/// Rewrites references qualified with oldName to newName inside one formula.
/// String literals ("" escaping) are left untouched.
export function renameSheetInFormula(formula: string, oldName: string, newName: string): string {
  return formula
    .split('"')
    .map((segment, index) =>
      index % 2 === 1
        ? segment
        : segment.replace(
            FORMULA_REFERENCE_PATTERN,
            (full, lead: string, qualifier: string | undefined, token: string) => {
              if (qualifier === undefined || !qualifierMatches(qualifier, oldName)) return full
              return `${lead}${formatSheetQualifier(newName)}!${token}`
            },
          ),
    )
    .join('"')
}

/// True when the formula contains a reference qualified with sheetName.
export function formulaReferencesSheet(formula: string, sheetName: string): boolean {
  let found = false
  formula.split('"').forEach((segment, index) => {
    if (index % 2 === 1 || found) return
    segment.replace(
      FORMULA_REFERENCE_PATTERN,
      (full, _lead: string, qualifier: string | undefined) => {
        if (qualifier !== undefined && qualifierMatches(qualifier, sheetName)) found = true
        return full
      },
    )
  })
  return found
}

/// Rewrites qualified references in a worksheet part: formula bodies, CF/DV
/// rule formulas, and internal hyperlink anchors.
export function renameSheetReferencesInWorksheet(
  worksheetXml: string,
  oldName: string,
  newName: string,
  /** cells whose formula this save typed: they keep the text the user typed */
  typedCells: ReadonlySet<string> = new Set(),
): string {
  // the spans of the typed cells, whose formulas stay as written, in document order
  const kept: { start: number; end: number }[] = []
  if (typedCells.size > 0) {
    for (const cell of worksheetXml.matchAll(/<c\b([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g)) {
      const address = readAttribute(`<c${cell[1] ?? ''}/>`, 'r')
      if (address !== undefined && typedCells.has(address))
        kept.push({ start: cell.index, end: cell.index + cell[0].length })
    }
  }
  // formulas are met in document order too, so one cursor walks both lists once
  let next = 0
  const typed = (at: number) => {
    while (next < kept.length && kept[next]!.end <= at) next++
    return next < kept.length && kept[next]!.start <= at
  }
  // Self-closing `<f .../>` (shared-formula followers) must not match, or
  // the XML up to the next `</f>` would be swallowed as a formula body.
  let xml = worksheetXml.replace(
    /<f\b([^>]*[^/>])?>([\s\S]*?)<\/f>/g,
    (full, attributes: string | undefined, body: string, at: number) =>
      typed(at)
        ? full
        : `<f${attributes ?? ''}>${escapeXmlText(renameSheetInFormula(decodeEntities(body), oldName, newName))}</f>`,
  )
  xml = xml.replace(
    /<(formula[12]?)>([\s\S]*?)<\/\1>/g,
    (_full, tag: string, body: string) =>
      `<${tag}>${escapeXmlText(renameSheetInFormula(decodeEntities(body), oldName, newName))}</${tag}>`,
  )
  return xml.replace(
    new RegExp(`(<hyperlink\\b${TAG_ATTRIBUTES}\\blocation=")([^"]+)(")`, 'g'),
    (full, prefix: string, location: string, suffix: string) => {
      const renamed = renameHyperlinkLocation(decodeAttribute(location), oldName, newName)
      if (renamed === null) return full
      return `${prefix}${escapeXmlAttribute(renamed)}${suffix}`
    },
  )
}

function renameHyperlinkLocation(
  location: string,
  oldName: string,
  newName: string,
): string | null {
  const match = /^('(?:[^']|'')+'|[^'!]+)!([\s\S]*)$/.exec(location)
  if (!match?.[1] || match[2] === undefined) return null
  if (!qualifierMatches(match[1], oldName)) return null
  return `${formatSheetQualifier(newName)}!${match[2]}`
}

/// Rewrites qualified references in chart series (`<c:f>` bodies).
export function renameSheetReferencesInChart(
  chartXml: string,
  oldName: string,
  newName: string,
): string {
  return chartXml.replace(
    /(<c:f>)([\s\S]*?)(<\/c:f>)/g,
    (_full, open: string, body: string, close: string) =>
      `${open}${escapeXmlText(renameSheetInFormula(decodeEntities(body), oldName, newName))}${close}`,
  )
}

/// Rewrites qualified references in workbook definedName bodies.
export function renameSheetReferencesInDefinedNames(
  workbookXml: string,
  oldName: string,
  newName: string,
): string {
  return editDefinedNameBodies(workbookXml, (formula) =>
    renameSheetInFormula(formula, oldName, newName),
  )
}

export function worksheetReferencesSheet(worksheetXml: string, sheetName: string): boolean {
  for (const pattern of [
    /<f\b(?:[^>]*[^/>])?>([\s\S]*?)<\/f>/g,
    /<(?:formula[12]?)>([\s\S]*?)<\/(?:formula[12]?)>/g,
  ]) {
    for (const match of worksheetXml.matchAll(pattern)) {
      if (formulaReferencesSheet(decodeEntities(match[1] ?? ''), sheetName)) return true
    }
  }
  return false
}

export function chartReferencesSheet(chartXml: string, sheetName: string): boolean {
  for (const match of chartXml.matchAll(/<c:f>([\s\S]*?)<\/c:f>/g)) {
    if (formulaReferencesSheet(decodeEntities(match[1] ?? ''), sheetName)) return true
  }
  return false
}

/// Prepares a source sheet's relationships part for its duplicate. Hyperlink
/// relationships clone verbatim (ids are part-scoped, targets are external or
/// workbook-internal anchors). Printer settings reference a part the copy
/// must not share, so they are dropped — the caller strips the matching
/// r:id attributes. Anything else (drawings, tables, comments, pivots) would
/// leave the clone pointing at parts that cannot be shared: fail closed.
export function prepareClonedSheetRels(
  relsXml: string,
  sourceName: string,
): { relsXml: string | null; droppedPrinterSettings: boolean } {
  const dropped = []
  for (const relationship of readRelationships(relsXml)) {
    if (/\/hyperlink$/.test(relationship.type)) continue
    if (/\/printerSettings$/.test(relationship.type)) {
      dropped.push(relationship)
      continue
    }
    throw new SheetEditError(
      `Sheet "${sourceName}" carries charts, images, tables, or comments — ` +
        'duplicating it is not supported yet.',
    )
  }
  // removed by span; the part is empty only when the reader finds no relationship left
  const result = withoutSpans(relsXml, dropped)
  return {
    relsXml: holdsRelationships(result) ? result : null,
    droppedPrinterSettings: dropped.length > 0,
  }
}

/// Drops pageSetup r:id attributes from a cloned worksheet whose
/// printerSettings relationship was not cloned; the copy falls back to
/// default print settings instead of a dangling reference.
export function stripPageSetupRelIds(worksheetXml: string): string {
  return worksheetXml.replace(
    /(<pageSetup\b[^>]*?)\s+r:id="[^"]*"/g,
    (_full, prefix: string) => prefix,
  )
}

/// A clone must not claim the selected-tab state of its source.
export function sanitizeClonedWorksheetXml(worksheetXml: string): string {
  return worksheetXml.replace(
    /(<sheetView\b[^>]*?)\s+tabSelected="[^"]*"/g,
    (_full, prefix: string) => prefix,
  )
}

/// Excel clones sheet-scoped defined names when copying a sheet. The plan
/// clones the ones the editor never models (`_xlnm._FilterDatabase`, print
/// areas and titles, hidden names; see applySheetPlanToWorkbookXml). A
/// modeled name's clone would be dropped by the next defined-name save, which
/// rewrites every modeled name from the editor's model; silently diverging
/// (formulas on the copy resolving to a workbook-level name or #NAME?) is
/// worse than refusing.
export function assertCloneableSheetScopedDefinedNames(
  workbookXml: string,
  sourceName: string,
): void {
  const index = parseSheetElements(workbookXml).findIndex((sheet) => sheet.name === sourceName)
  if (index < 0) throw new SheetEditError(`Sheet "${sourceName}" was not found in the workbook.`)
  for (const defined of definedNameSpans(workbookXml)) {
    if (defined.localSheetId !== index || isUnmodeledDefinedName(defined)) continue
    throw new SheetEditError(
      `Sheet "${sourceName}" has sheet-scoped defined names — duplicating it is ` +
        'not supported yet.',
    )
  }
}

/// Blank worksheet part for added sheets.
export function buildWorksheetPartXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"' +
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<dimension ref="A1"/><sheetViews><sheetView workbookViewId="0"/></sheetViews>' +
    '<sheetData/></worksheet>'
  )
}

export interface SheetElement {
  readonly xml: string
  /// the element's span in workbook.xml
  readonly start: number
  readonly end: number
  readonly name: string
  readonly sheetId: string | undefined
  readonly hidden: boolean
  readonly relationshipId: string | undefined
}

/// The workbook's <sheet> elements, read as XML (@gladoffice/ooxml-repair/opc): only
/// workbook/sheets/sheet in the SpreadsheetML namespace (a list in extension data names no
/// sheet), either quote, entities decoded, nothing inside a comment or processing instruction.
export function parseSheetElements(workbookXml: string): SheetElement[] {
  return xmlElements(workbookXml, SPREADSHEETML_NAMESPACES, [
    'workbook',
    'sheets',
    'sheet',
  ]).flatMap((element) => {
    const { attributes, start, end } = element
    const name = attributes.get('name')
    if (name === undefined) return []
    const state = attributes.get('state')
    // the id in the Office relationships namespace under whatever prefix binds it (never a
    // vendor's `v:id`); `r:id` with `r` bound nowhere reads as Office's, as before
    const relationshipId =
      attributeIn(element, OFFICE_RELATIONSHIPS_NAMESPACES, 'id') ??
      (element.scope.has('r') ? undefined : attributes.get('r:id'))
    return [
      {
        xml: workbookXml.slice(start, end),
        start,
        end,
        name,
        sheetId: attributes.get('sheetId'),
        hidden: state === 'hidden' || state === 'veryHidden',
        relationshipId,
      },
    ]
  })
}

export function maxSheetIdInWorkbook(workbookXml: string): number {
  let max = 0
  for (const { sheetId } of parseSheetElements(workbookXml)) {
    if (sheetId !== undefined && /^[0-9]+$/.test(sheetId)) max = Math.max(max, Number(sheetId))
  }
  return max
}

export function maxRelationshipId(relationshipsXml: string): number {
  let max = 0
  for (const id of relationshipIds(relationshipsXml)) max = Math.max(max, Number(id.slice(3)))
  return max
}

/// The rIdN ids of a relationships part, in either quote (pptx-engine's
/// maxRelationshipIdNumber reads them the same way), so no id is handed out twice.
function relationshipIds(relationshipsXml: string): Set<string> {
  return new Set(
    readRelationships(relationshipsXml).flatMap(({ id }) =>
      id !== undefined && /^rId[0-9]+$/.test(id) ? [id] : [],
    ),
  )
}

function firstFreeRelationshipId(used: ReadonlySet<string>): string {
  let index = 1
  while (used.has(`rId${index}`)) index += 1
  return `rId${index}`
}

/// The first id neither the part holds nor the save has reserved for a relationship it
/// writes later (one allocator per relationships part per save).
export function nextFreeRelationshipId(
  relationshipsXml: string,
  reserved: ReadonlySet<string> = new Set(),
): string {
  return firstFreeRelationshipId(new Set([...relationshipIds(relationshipsXml), ...reserved]))
}

export function nextFreeRelationshipIds(
  relationshipsXml: string,
  count: number,
  reserved: ReadonlySet<string> = new Set(),
): string[] {
  const used = new Set([...relationshipIds(relationshipsXml), ...reserved])
  const ids: string[] = []
  for (let index = 0; index < count; index += 1) {
    const id = firstFreeRelationshipId(used)
    used.add(id)
    ids.push(id)
  }
  return ids
}

/// Rebuilds workbook.xml for the plan: sheet elements renamed / added /
/// removed and re-assembled in the final order, definedName localSheetId
/// scopes renumbered (or dropped with their sheet) and cloned onto
/// duplicates, and the active tab clamped to a surviving visible sheet.
export function applySheetPlanToWorkbookXml(
  workbookXml: string,
  plan: SheetEditPlan,
  additions: readonly SheetAllocation[],
): string {
  const elements = parseSheetElements(workbookXml)
  const originalNames = elements.map((element) => element.name)
  const renameByOriginal = new Map(plan.renames.map((rename) => [rename.sheetName, rename.newName]))
  const removedSet = new Set(plan.removals)

  const container = xmlElements(workbookXml, SPREADSHEETML_NAMESPACES, ['workbook', 'sheets'])[0]
  if (!container || container.selfClosing) {
    throw new SheetEditError('The workbook has no sheet list.')
  }
  const finalElements = new Map<string, { xml: string; hidden: boolean }>()
  for (const element of elements) {
    if (removedSet.has(element.name)) continue
    const newName = renameByOriginal.get(element.name)
    const xml =
      newName === undefined
        ? element.xml
        : // the name in either quote, as the reader accepts it
          element.xml.replace(
            /(?:^|(?<=\s))name\s*=\s*(?:"[^"]*"|'[^']*')/,
            () => `name="${escapeXmlAttribute(newName)}"`,
          )
    finalElements.set(newName ?? element.name, { xml, hidden: element.hidden })
  }
  // the new r:id under the prefix the sheet list binds to the Office namespace, declared
  // on the root when it binds none
  const relationships =
    additions.length > 0 ? officeRelationshipPrefix(workbookXml, container.scope) : undefined
  for (const addition of additions) {
    // written with the sheet list's own prefix
    finalElements.set(addition.name, {
      xml: elementMarkup(container.prefix, 'sheet', [
        ['name', addition.name],
        ['sheetId', String(addition.sheetId)],
        [`${relationships!.prefix}:id`, addition.relationshipId],
      ]),
      hidden: false,
    })
  }
  for (const change of plan.hiddenChanges ?? []) {
    const added = addedSheetIndex(change.sheetName)
    const finalName =
      added !== undefined
        ? (plan.additions[added]?.name ?? change.sheetName)
        : (renameByOriginal.get(change.sheetName) ?? change.sheetName)
    const element = finalElements.get(finalName)
    if (!element) {
      throw new SheetEditError(`Sheet "${change.sheetName}" was not found for a visibility change.`)
    }
    element.hidden = change.hidden
    element.xml = setSheetStateAttribute(element.xml, change.hidden)
  }

  if (
    plan.order.length !== finalElements.size ||
    plan.order.some((name) => !finalElements.has(name))
  ) {
    throw new SheetEditError('The sheet order does not match the final sheet set.')
  }
  if (plan.order.every((name) => finalElements.get(name)?.hidden)) {
    throw new SheetEditError('A workbook needs at least one visible sheet.')
  }

  // the list's content is replaced by span: any prefix, comments and end tags elsewhere stay
  const sheetsInner = plan.order.map((name) => finalElements.get(name)?.xml ?? '').join('')
  let result = spliceSpans(workbookXml, [
    { start: container.contentStart, end: container.contentEnd, text: sheetsInner },
  ])

  // Defined-name scopes are positional (localSheetId = tab index).
  const oldIndexToNew = (oldIndex: number): number | null => {
    const originalName = originalNames[oldIndex]
    if (originalName === undefined || removedSet.has(originalName)) return null
    return plan.order.indexOf(renameByOriginal.get(originalName) ?? originalName)
  }
  // Like Excel's Move or Copy, each duplicate gets its own copy of the
  // source's scoped names, re-pointed from the source to the copy (the
  // caller has already refused names it cannot clone). Bodies already carry
  // this save's renames, so the source is matched by its final name.
  const copiesBySource = new Map<string, string[]>()
  for (const addition of plan.additions) {
    if (addition.sourceSheetName === undefined) continue
    const copies = copiesBySource.get(addition.sourceSheetName) ?? []
    copies.push(addition.name)
    copiesBySource.set(addition.sourceSheetName, copies)
  }
  // each scoped name re-pointed by span (any prefix; names in extension data untouched)
  result = spliceSpans(
    result,
    definedNameSpans(result).flatMap((defined) => {
      const localId = defined.localSheetId
      if (localId === undefined) return []
      const open = result.slice(defined.start, defined.contentStart)
      const close = result.slice(defined.contentEnd, defined.end)
      // the scope rewritten as an attribute, never as text inside another one's value
      const element = (index: number, body: string): string =>
        setAttribute(open, 'localSheetId', String(index)) +
        (defined.selfClosing ? '' : body + close)
      const mapped = oldIndexToNew(localId)
      const kept = mapped === null ? '' : element(mapped, defined.raw)
      const sourceName = originalNames[localId]
      const finalSourceName =
        sourceName === undefined ? undefined : (renameByOriginal.get(sourceName) ?? sourceName)
      const clones = (sourceName === undefined ? [] : (copiesBySource.get(sourceName) ?? [])).map(
        (copyName) =>
          element(
            plan.order.indexOf(copyName),
            escapeXmlText(renameSheetInFormula(defined.text, finalSourceName!, copyName)),
          ),
      )
      return [{ start: defined.start, end: defined.end, text: kept + clones.join('') }]
    }),
  )
  result = withoutEmptyWorkbookChild(result, 'definedNames')

  const view = workbookElements(result, ['bookViews', 'workbookView'])[0]
  const activeTab = view?.attributes.get('activeTab')
  if (view && activeTab !== undefined && /^\d+$/.test(activeTab)) {
    const mapped = oldIndexToNew(Number(activeTab))
    const fallback = plan.order.findIndex((name) => !finalElements.get(name)?.hidden)
    result = editOpenTag(result, view, (tag) =>
      setAttribute(tag, 'activeTab', String(mapped ?? Math.max(fallback, 0))),
    )
  }

  // Added <sheet> elements carry the relationship id; a prefix the root does not bind
  // yet is declared there.
  return relationships?.declare ? relationships.declare(result) : result
}

/// The prefix bound to the Office relationships namespace where `scope` holds, or a
/// free one (`r` unless something else holds it) with the root declaration to add.
function officeRelationshipPrefix(
  xml: string,
  scope: ReadonlyMap<string, string>,
): { prefix: string; declare?: (xml: string) => string } {
  for (const [prefix, uri] of scope) {
    if (prefix !== '' && (OFFICE_RELATIONSHIPS_NAMESPACES as readonly string[]).includes(uri))
      return { prefix }
  }
  const root = rootStartTag(xml)
  const declared = root ? tagAttributes(xml.slice(root.start, root.end)) : new Map()
  const taken = (prefix: string) => scope.has(prefix) || declared.has(`xmlns:${prefix}`)
  let prefix = 'r'
  for (let n = 2; taken(prefix); n++) prefix = `r${n}`
  return { prefix, declare: (text) => ensureRelationshipNamespace(text, prefix) }
}

/// Toggles a `<sheet>` element's state attribute. Unhiding also clears
/// veryHidden — the only way a user reaches such a sheet is on purpose.
function setSheetStateAttribute(sheetXml: string, hidden: boolean): string {
  const withoutState = sheetXml.replace(/\s+state\s*=\s*(?:"[^"]*"|'[^']*')/, '')
  if (!hidden) return withoutState
  // any prefix: <x:sheet …> takes the attribute as <sheet …> does
  return withoutState.replace(/^<([^\s/>]+)/, '<$1 state="hidden"')
}

export function addWorksheetOverride(contentTypesXml: string, partPath: string): string {
  try {
    return addOverride(
      contentTypesXml,
      partPath,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
    )
  } catch {
    throw new SheetEditError('The workbook has no [Content_Types].xml Types element.')
  }
}

/// Removes the [Content_Types].xml Overrides of the given part paths (worksheets,
/// drawings, charts, comments, tables) in one pass. Parts covered by a Default extension
/// mapping have no Override; nothing changes for them.
/// `partPaths` are stored entry names; `packagePaths` every entry of the package. Each
/// override's part name resolves to the entry it names by the one lookup (its escapes
/// decoded first, an exact spelling first), so `/xl/Report%241.xml` (`Report$1.xml`) and
/// `/xl/Report%25241.xml` (`Report%241.xml`) never stand for each other.
export function removePartOverrides(
  contentTypesXml: string,
  partPaths: Iterable<string>,
  packagePaths: readonly string[],
): string {
  const wanted = new Set(partPaths)
  if (wanted.size === 0) return contentTypesXml
  const names = new PartNames([...packagePaths, ...wanted])
  return withoutSpans(
    contentTypesXml,
    readOverrides(contentTypesXml).filter((override) => {
      const stored = names.override(override.partName)
      return stored !== undefined && wanted.has(stored)
    }),
  )
}

export function addWorksheetRelationship(
  relationshipsXml: string,
  relationshipId: string,
  target: string,
): string {
  try {
    return addRelationship(relationshipsXml, {
      id: relationshipId,
      type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet',
      target,
    })
  } catch {
    throw new SheetEditError('The workbook has no relationships part.')
  }
}

export function removeRelationshipById(relationshipsXml: string, relationshipId: string): string {
  return withoutSpans(
    relationshipsXml,
    readRelationships(relationshipsXml).filter((rel) => rel.id === relationshipId),
  )
}

/// Relationship types whose targets never block a sheet removal: hyperlink
/// targets are external (or workbook-internal anchors that die with the
/// sheet's part), and printer settings survive as harmless orphans.
const IGNORABLE_SHEET_RELATIONSHIP_TYPES = /\/(?:hyperlink|printerSettings)$/

/// Relationship types whose targets are owned by the sheet: drawings (with
/// their images and charts), legacy VML, comments, threaded comments, form
/// control properties, tables, and a sheet-background image are anchored on
/// exactly one sheet, so they are cascade-deleted with it.
const OWNED_SHEET_RELATIONSHIP_TYPES =
  /\/(?:drawing|vmlDrawing|comments|threadedComment|ctrlProp|table|image)$/

export interface ParsedRelationship {
  readonly id: string | undefined
  readonly type: string
  readonly target: string
  readonly external: boolean
  /// the element's span in the part, for removal
  readonly start: number
  readonly end: number
}

/// A relationships part read as XML (@gladoffice/ooxml-repair/opc): any prefix, either
/// quote, end tags, entities; nothing inside a comment, processing instruction or CDATA.
export function parseRelationships(relsXml: string): ParsedRelationship[] {
  return readRelationships(relsXml)
}

/// Inverse of xlsx-drawing-add's relsPathFor; the package-level "_rels/.rels"
/// maps to "".
export function partPathForRels(relsPath: string): string {
  // in any capitals: `_RELS/drawing2.xml.RELS` belongs to drawing2.xml as well
  return relsPath.replace(/(^|\/)_rels\/([^/]*)\.rels$/i, '$1$2')
}

/// Returns the (unresolved) targets of a removed sheet's owned satellite
/// parts, for the caller to cascade-delete. Relationships that never block a
/// removal are skipped; anything else — pivot tables, slicers, OLE objects —
/// fails closed rather than leave dangling references for Excel to repair.
export function classifyRemovedSheetRels(relsXml: string, sheetName: string): string[] {
  const owned: string[] = []
  for (const entry of parseRelationships(relsXml)) {
    if (entry.external || IGNORABLE_SHEET_RELATIONSHIP_TYPES.test(entry.type)) continue
    if (OWNED_SHEET_RELATIONSHIP_TYPES.test(entry.type)) {
      owned.push(entry.target)
      continue
    }
    const kind = /\/pivotTable$/.test(entry.type)
      ? 'a pivot table'
      : `a part this build cannot delete safely (${entry.type})`
    throw new SheetEditError(
      `Sheet "${sheetName}" carries ${kind} — deleting it is not supported yet.`,
    )
  }
  return owned
}

/// displayName of the table defined in a table part — the token surviving
/// formulas would use in structured references (Table1[Amount]).
export function tableDisplayName(tableXml: string): string | undefined {
  const openTag = /<table\b[^>]*>/.exec(tableXml)?.[0]
  if (!openTag) return undefined
  const name = readAttribute(openTag, 'displayName') ?? readAttribute(openTag, 'name')
  return name === undefined ? undefined : decodeAttribute(name)
}

/// True when a defined name that survives the removal mentions the token
/// (a structured-reference prefix like "DecoTable["). Table names are
/// case-insensitive in Excel, so the match is too. Names scoped to a
/// removed sheet die with it and never block.
export function definedNamesUseToken(
  workbookXml: string,
  token: string,
  removedLocalIds: ReadonlySet<number>,
): boolean {
  const needle = token.toLowerCase()
  return survivingDefinedNameBodies(workbookXml, removedLocalIds).some((body) =>
    body.toLowerCase().includes(needle),
  )
}

/// The decoded bodies of the defined names that survive the removal, read by path.
function survivingDefinedNameBodies(
  workbookXml: string,
  removedLocalIds: ReadonlySet<number>,
): string[] {
  return definedNameSpans(workbookXml).flatMap(({ localSheetId, text }) =>
    localSheetId !== undefined && removedLocalIds.has(localSheetId) ? [] : [text],
  )
}

/// A pivot cache's sources in this workbook, read by namespace and path (any prefix; a
/// comment or extension data names none): its worksheetSource and each consolidation
/// rangeSet. One with an r:id lives in another workbook, so local sheets never meet it.
function localPivotSources(cacheXml: string): XmlElementSpan[] {
  const source = ['pivotCacheDefinition', 'cacheSource']
  return [
    ...xmlElements(cacheXml, SPREADSHEETML_NAMESPACES, [...source, 'worksheetSource']),
    ...xmlElements(cacheXml, SPREADSHEETML_NAMESPACES, [
      ...source,
      'consolidation',
      'rangeSets',
      'rangeSet',
    ]),
  ].filter((element) => attributeIn(element, OFFICE_RELATIONSHIPS_NAMESPACES, 'id') === undefined)
}

/// The local sources that name the sheet (worksheetSource@sheet, rangeSet@sheet). Sheet
/// names compare case-insensitively, matching Excel.
function sourcesOnSheet(cacheXml: string, sheetName: string): XmlElementSpan[] {
  const target = sheetName.toLowerCase()
  return localPivotSources(cacheXml).filter(
    (source) => source.attributes.get('sheet')?.toLowerCase() === target,
  )
}

/// True when a pivotCacheDefinition part reads its source rows from the sheet: a
/// worksheetSource or consolidation rangeSet that names it.
export function pivotCacheReadsFromSheet(cacheXml: string, sheetName: string): boolean {
  return sourcesOnSheet(cacheXml, sheetName).length > 0
}

/// True when a pivotCacheDefinition part reads from one of the tables (worksheetSource@name;
/// table names compare case-insensitively, matching Excel).
export function pivotCacheReadsFromTable(
  cacheXml: string,
  tableNames: ReadonlySet<string>,
): boolean {
  return localPivotSources(cacheXml).some((source) => {
    const name = source.attributes.get('name')
    return name !== undefined && tableNames.has(name.toLowerCase())
  })
}

/// Rewrites worksheetSource@sheet and rangeSet@sheet in a pivotCacheDefinition part when
/// the pivot's source sheet is renamed — the attribute holds the plain sheet name, so the
/// formula-oriented rename helpers never see it.
export function renameSheetInPivotCacheSource(
  cacheXml: string,
  oldName: string,
  newName: string,
): string {
  return spliceSpans(
    cacheXml,
    sourcesOnSheet(cacheXml, oldName).map((source) => ({
      start: source.start,
      end: source.contentStart,
      text: setAttribute(cacheXml.slice(source.start, source.contentStart), 'sheet', newName),
    })),
  )
}

/// DefinedNames scoped to a removed sheet are dropped with it, so their
/// bodies referencing the sheet must not block the removal.
export function definedNamesReferenceSheet(
  workbookXml: string,
  sheetName: string,
  removedLocalIds: ReadonlySet<number>,
): boolean {
  return survivingDefinedNameBodies(workbookXml, removedLocalIds).some((body) =>
    formulaReferencesSheet(body, sheetName),
  )
}

function readAttribute(elementXml: string, name: string): string | undefined {
  // either quote: XML allows name='value' as well as name="value"
  const match = new RegExp(`(?:^|\\s)${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
    elementXml,
  )
  return match?.[1] ?? match?.[2]
}

export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const NAMED_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  amp: '&',
}

/// Single-pass decode of the XML named entities plus numeric character
/// references (&#dd; / &#xhh;) — producers may encode non-ASCII sheet names
/// as numeric references, which sequential replaceAll would miss.
function decodeEntities(input: string): string {
  return input.replace(
    /&(?:#x([0-9A-Fa-f]+)|#([0-9]+)|(quot|apos|lt|gt|amp));/g,
    (match, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (named !== undefined) return NAMED_ENTITIES[named] ?? match
      const code = hex !== undefined ? Number.parseInt(hex, 16) : Number(dec)
      return code <= 0x10ffff ? String.fromCodePoint(code) : match
    },
  )
}

function decodeAttribute(input: string): string {
  return decodeEntities(input)
}

function escapeXmlText(input: string): string {
  return input.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeXmlAttribute(input: string): string {
  return escapeXmlText(input).replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}
