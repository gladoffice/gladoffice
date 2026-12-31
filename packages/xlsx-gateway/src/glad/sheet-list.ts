// SPDX-License-Identifier: Apache-2.0
// What src/gateway/xlsx-sheets.ts hands to ours: the workbook's list of sheets, its defined names,
// relationships and content types, read as XML (@gladoffice/ooxml-repair/opc) and written by span.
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
import { escapeXmlText } from '../gateway/xlsx-defined-names'
import {
  escapeRegExp,
  escapeXmlAttribute,
  relationshipIds,
  SheetEditError,
  type SheetAllocation,
  type SheetEditPlan,
  type SheetElement as UpstreamSheetElement,
} from '../gateway/xlsx-sheets'
import { editFormulaLocations, someFormulaLocation } from './formula-locations'
import { sourcesOnSheet } from './pivot-sources'
import { ensureRelationshipNamespace, isUnmodeledDefinedName } from './sheet-parts'
import {
  formulaReferencesSheet,
  renameSheetInFormula,
  renameSheetInLocation,
  splitSheetLocation,
} from './sheet-references'
import { renameTablesInFormula } from './table-names'
import {
  definedNameSpans,
  editDefinedNameBodies,
  editOpenTag,
  withoutEmptyWorkbookChild,
  workbookElements,
} from './xlsx-workbook-xml'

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

export interface SheetElement extends UpstreamSheetElement {
  /// the element's span in workbook.xml
  readonly start: number
  readonly end: number
  readonly sheetId: string | undefined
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

/** One look per number: a sheet may gain thousands of links in one save. */
export function nextFreeRelationshipIds(relationshipsXml: string, count: number): string[] {
  const used = relationshipIds(relationshipsXml)
  const ids: string[] = []
  for (let index = 1; ids.length < count; index += 1) {
    if (!used.has(`rId${index}`)) ids.push(`rId${index}`)
  }
  return ids
}

/** A `<sheet>` element with another name, which may stand in either quote as the reader accepts it. */
const named = (sheetXml: string, name: string): string =>
  sheetXml.replace(
    /(?:^|(?<=\s))name\s*=\s*(?:"[^"]*"|'[^']*')/,
    () => `name="${escapeXmlAttribute(name)}"`,
  )

export function renameSheetElement(workbookXml: string, before: string, after: string): string {
  const element = parseSheetElements(workbookXml).find((sheet) => sheet.name === before)
  if (!element) throw new Error(`Sheet "${before}" was not found.`)
  const { start, end, xml } = element
  return spliceSpans(workbookXml, [{ start, end, text: named(xml, after) }])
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
    const xml = newName === undefined ? element.xml : named(element.xml, newName)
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
  // source's scoped names, re-pointed from the source and its tables to the copy's (the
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
            escapeXmlText(
              renameSheetInFormula(
                renameTablesInFormula(
                  defined.text,
                  additions.find(({ name }) => name === copyName)?.tableNames ?? new Map(),
                ),
                finalSourceName!,
                copyName,
              ),
            ),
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
  return definedNameSpans(workbookXml).some(
    ({ localSheetId, text }) =>
      !(localSheetId !== undefined && removedLocalIds.has(localSheetId)) &&
      formulaReferencesSheet(text, sheetName),
  )
}

export function readAttribute(elementXml: string, name: string): string | undefined {
  // either quote: XML allows name='value' as well as name="value"
  const match = new RegExp(`(?:^|\\s)${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
    elementXml,
  )
  return match?.[1] ?? match?.[2]
}
