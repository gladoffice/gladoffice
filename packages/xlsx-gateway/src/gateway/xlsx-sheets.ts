// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  formulaReferencesSheet,
  renameSheetInFormula,
  renameSheetInLocation,
  splitSheetLocation,
} from '../glad/sheet-references'
import { isReservedSheetName } from '../glad/excel-limits'
import { editFormulaLocations, someFormulaLocation } from '../glad/formula-locations'
import { ensureRelationshipNamespace } from './xlsx-namespace'
import { isUnmodeledDefinedName } from './xlsx-defined-names'
import {
  definedNameSpans,
  editDefinedNameBodies,
  editOpenTag,
  withoutEmptyWorkbookChild,
  workbookElements,
} from '../glad/xlsx-workbook-xml'
import {
  addOverride,
  addRelationship,
  attributeIn,
  elementMarkup,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  readRelationships,
  rootStartTag,
  setAttribute,
  SPREADSHEETML_NAMESPACES,
  spliceSpans,
  tagAttributes,
  withoutSpans,
  xmlElements,
} from '@gladoffice/ooxml-repair/opc'
import { removePartOverrides } from '../glad/xlsx-part-names'
import { sourcesOnSheet } from '../glad/pivot-sources'

/// Sheet-level workbook surgery: rename, add, and remove worksheets. Renames
/// rewrite every qualified reference (other sheets' formulas, defined names,
/// chart series, hyperlink anchors); removals fail closed when anything still
/// references the sheet. All operations rebuild workbook.xml's sheet list in
/// the caller-provided final tab order.

export class SheetEditError extends Error {}

/// A save's sheet changes. A save with renames runs them first, alone (phase 1); every
/// other field and every payload of the save names sheets by their final names.
export interface SheetEditPlan {
  /// original file name → new name, for sheets already in the package
  readonly renames: readonly { readonly sheetName: string; readonly newName: string }[]
  /// final names of new sheets; a sourceSheetName (its final name, or the file name of a
  /// sheet this save deletes) means the part is seeded by cloning that sheet's part
  /// instead of a blank template
  readonly additions: readonly {
    readonly name: string
    readonly sourceSheetName?: string | undefined
  }[]
  /// names of sheets to delete: the file's, or the one a rename to REMOVED_SHEET gave it
  readonly removals: readonly string[]
  /// GladOffice: sheets made and deleted since the file was opened, from which cells went to
  /// other sheets: they have their part while the operations are replayed, and none in the file
  readonly passing?: SheetEditPlan['additions']
  /// the complete final tab order, as final names
  readonly order: readonly string[]
  /// visibility toggles, by final name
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
  if (isReservedSheetName(name)) {
    throw new SheetEditError(`Excel keeps the sheet name "${name}" for itself. Use another one.`)
  }
}

/// Every per-sheet state names an existing sheet by its original file name and
/// an added sheet by its final name, so a new sheet that takes the old name of
/// a sheet renamed in the same save makes both read as one: cell values, row
/// and column operations, formats and page setup meant for the renamed sheet
/// would land on the new one. Refuse instead of guessing — but only when some
/// state in the save names that sheet; the rename and the addition alone are
/// unambiguous (the CLI's `sheet apply` draws the same line). A new sheet
/// that takes a removed sheet's name is fine: a removed sheet carries no
/// states.
export function assertAddedSheetsKeepRenamedNames(
  plan: SheetEditPlan,
  addressedSheets: ReadonlySet<string>,
): void {
  const renamedAway = new Set(
    plan.renames
      .filter((rename) => rename.newName !== rename.sheetName)
      .map((rename) => rename.sheetName),
  )
  const addressed = (name: string): boolean =>
    addressedSheets.has(name) ||
    (plan.hiddenChanges ?? []).some((change) => change.sheetName === name) ||
    plan.additions.some((addition) => addition.sourceSheetName === name)
  const taken = plan.additions.find(
    (addition) => renamedAway.has(addition.name) && addressed(addition.name),
  )
  if (taken !== undefined) {
    throw new SheetEditError(
      `Sheet "${taken.name}" is renamed while a new sheet takes its old name in the same save — ` +
        'save with the new sheet under another name first, then rename it.',
    )
  }
}

// the sheet-reference parser lives with the other formula readers (one for the gateway,
// the CLI and the renderer's journal)
export {
  formatSheetQualifier,
  formulaReferencesSheet,
  renameSheetInFormula,
  renameSheetInLinkTarget,
} from '../glad/sheet-references'

/// Rewrites qualified references in a worksheet, table or chart part: every formula
/// location of editFormulaLocations (formulas, rule and validation formulas in either
/// schema, thresholds, sparkline sources, table column formulas, series, internal links).
export function renameSheetReferencesInWorksheet(
  partXml: string,
  oldName: string,
  newName: string,
): string {
  return editFormulaLocations(partXml, (text, kind) =>
    kind === 'location'
      ? renameSheetInLocation(text, oldName, newName)
      : renameSheetInFormula(text, oldName, newName),
  )
}

/// Rewrites qualified references in chart series: `<c:f>` / `<cx:f>` bodies and the full
/// ranges of a filtered chart (`<c15:sqref>`), whatever prefix the producer bound the
/// namespace to.
export function renameSheetReferencesInChart(
  chartXml: string,
  oldName: string,
  newName: string,
): string {
  return chartXml.replace(
    /(<((?:[A-Za-z_][\w.-]*:)?(?:f|sqref))(?:\s[^>]*)?>)([\s\S]*?)(<\/\2>)/g,
    (_full, open: string, _tag: string, body: string, close: string) =>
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

export function worksheetReferencesSheet(partXml: string, sheetName: string): boolean {
  return someFormulaLocation(partXml, (text, kind) => {
    if (kind === 'formula') return formulaReferencesSheet(text, sheetName)
    const split = splitSheetLocation(text)
    return split !== undefined && split.sheet.toLowerCase() === sheetName.toLowerCase()
  })
}

export const chartReferencesSheet = worksheetReferencesSheet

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
  readonly veryHidden: boolean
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
        veryHidden: state === 'veryHidden',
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

/// Relationship ids are read quote-agnostically, for the same reason as
/// pptx-engine's maxRelationshipIdNumber: a .rels part that spells its ids
/// with single quotes still holds them, so no id may be handed out twice.
const RELATIONSHIP_ID = /\bId\s*=\s*(["'])rId(\d+)\1/g

export function maxRelationshipId(relationshipsXml: string): number {
  let max = 0
  for (const match of relationshipsXml.matchAll(RELATIONSHIP_ID)) {
    max = Math.max(max, Number(match[2]))
  }
  return max
}

function relationshipIds(relationshipsXml: string): Set<string> {
  return new Set([...relationshipsXml.matchAll(RELATIONSHIP_ID)].map((match) => `rId${match[2]}`))
}

export function nextFreeRelationshipId(relationshipsXml: string): string {
  return nextFreeRelationshipIds(relationshipsXml, 1)[0]!
}

export function nextFreeRelationshipIds(relationshipsXml: string, count: number): string[] {
  const used = relationshipIds(relationshipsXml)
  const ids: string[] = []
  for (let index = 1; ids.length < count; index += 1) {
    if (!used.has(`rId${index}`)) ids.push(`rId${index}`)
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
    const element = finalElements.get(change.sheetName)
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

  const fallback = plan.order.findIndex((name) => !finalElements.get(name)?.hidden)
  // from the last view on, so that the spans before it stay right
  for (const view of workbookElements(result, ['bookViews', 'workbookView']).reverse()) {
    result = editOpenTag(result, view, (tag) =>
      ['firstSheet', 'activeTab'].reduce((edited, attribute) => {
        const index = view.attributes.get(attribute)
        if (index === undefined || !/^\d+$/.test(index)) return edited
        return setAttribute(edited, attribute, String(oldIndexToNew(Number(index)) ?? fallback))
      }, tag),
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
  return { prefix, declare: (text) => ensureRelationshipNamespace(text, 'xl/workbook.xml', prefix) }
}

/// Toggles a `<sheet>` element's state attribute. A veryHidden sheet stays
/// veryHidden when re-hidden; unhiding clears either state (the renderer
/// never emits that for veryHidden, so only an explicit op reaches here).
function setSheetStateAttribute(sheetXml: string, hidden: boolean): string {
  if (hidden && /\sstate\s*=\s*["']veryHidden["']/.test(sheetXml)) return sheetXml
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

/// Removes the [Content_Types].xml Override for any part path (worksheets,
/// drawings, charts, comments, tables). Parts covered by a Default extension
/// mapping have no Override; the call is a no-op for them.
export function removePartOverride(contentTypesXml: string, partPath: string): string {
  return removePartOverrides(contentTypesXml, [partPath], [partPath])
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

/// True when a pivotCacheDefinition part reads its source rows from the sheet: a
/// worksheetSource or consolidation rangeSet that names it.
export function pivotCacheReadsFromSheet(cacheXml: string, sheetName: string): boolean {
  return sourcesOnSheet(cacheXml, sheetName).length > 0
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

export function readAttribute(elementXml: string, name: string): string | undefined {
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

export function decodeAttribute(input: string): string {
  return decodeEntities(input)
}

function escapeXmlText(input: string): string {
  return input.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeXmlAttribute(input: string): string {
  return escapeXmlText(input).replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}
