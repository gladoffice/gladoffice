// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Declarative defined-names save: rewrites workbook.xml's `<definedNames>`
/// from the editor's model. Entries the editor never models — `_xlnm.*`
/// built-ins, hidden names, and names it failed to install (`preserveNames`)
/// — stay byte-verbatim.

import { withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { withFutureFunctionMarkers } from './future-functions'
import { joinLongTexts } from '../glad/excel-limits'
import {
  appendToWorkbookChild,
  definedNameMarkup,
  definedNameSpans,
  withoutEmptyWorkbookChild,
} from '../glad/xlsx-workbook-xml'

export class DefinedNameError extends Error {}

export interface DefinedNameEntry {
  readonly name: string
  readonly formula: string
  /// localSheetId (position in workbook sheet order) for sheet-scoped names.
  readonly sheetIndex?: number | undefined
}

export interface DefinedNamesState {
  readonly names: readonly DefinedNameEntry[]
  readonly preserveNames: readonly Omit<DefinedNameEntry, 'formula'>[]
}

/// Excel name rules (simplified): starts with a letter, `_`, or `\`;
/// continues with letters, digits, `_`, `.`, or `\`; must not look like an
/// A1 or R1C1 cell reference (the lone letters R and C included: they are
/// R1C1 shorthand for the current row and column). Letters are Unicode —
/// Excel accepts CJK names, and Create from Selection builds them from
/// localized headers, so this must accept everything definedNameFromLabel
/// produces.
const NAME_PATTERN = /^[\p{L}_\\][\p{L}\p{N}_.\\]*$/u
const CELL_REF_PATTERN = /^(?:[A-Za-z]{1,3}[0-9]+|[Rr][0-9]*[Cc][0-9]*|[RrCc])$/

export function applyDefinedNamesState(workbookXml: string, state: DefinedNamesState): string {
  // Same name may repeat across different scopes, never within one.
  const keyOf = (name: string, scope: number | undefined) => `${name}\u0000${scope ?? -1}`
  const preserved = new Set(state.preserveNames.map((entry) => keyOf(entry.name, entry.sheetIndex)))
  const existing = definedNameSpans(workbookXml)
  const seen = new Set<string>()
  for (const entry of state.names) {
    validateName(entry.name)
    const key = keyOf(entry.name, entry.sheetIndex)
    if (preserved.has(key)) {
      throw new DefinedNameError(
        `The name "${entry.name}" also exists in a form the editor cannot model — ` +
          'saving would duplicate it.',
      )
    }
    if (seen.has(key)) {
      throw new DefinedNameError(`The name "${entry.name}" is defined twice.`)
    }
    seen.add(key)
  }

  // Drop every modeled entry by its span, keeping built-ins, hidden names, and
  // preserve-listed ones in place.
  let xml = withoutSpans(
    workbookXml,
    existing.filter(
      (element) =>
        !isUnmodeledDefinedName(element) &&
        !preserved.has(keyOf(element.name, element.localSheetId)),
    ),
  )
  // new names go inside the section with its prefix (the section is made in schema
  // order, after sheets, functionGroups and externalReferences, when there is none)
  if (state.names.length > 0) {
    const added = appendToWorkbookChild(xml, 'definedNames', (prefix) =>
      state.names
        .map(({ name, formula, sheetIndex }) =>
          definedNameMarkup(
            prefix,
            name,
            sheetIndex,
            escapeXmlText(withFutureFunctionMarkers(joinLongTexts(formula.replace(/^=/, '')))),
          ),
        )
        .join(''),
    )
    if (added === undefined) throw new DefinedNameError('workbook.xml has no workbook element.')
    xml = added
  }
  return withoutEmptyWorkbookChild(xml, 'definedNames')
}

/// `_xlnm.*` built-ins and hidden names: the editor never models them, so
/// every save keeps them verbatim. That is also what lets a duplicated sheet
/// carry its own clones of them (xlsx-sheets): no later save drops a clone.
export function isUnmodeledDefinedName(element: {
  readonly name: string
  readonly hidden: boolean
}): boolean {
  return element.name.startsWith('_xlnm') || element.hidden
}

/**
 * Append entries to the workbook's `<definedNames>` section, creating the
 * section where there is none.
 *
 * Shared with the redaction mirror (`applyRedactionNameMirror`), which writes
 * into the same section with a different idea of what an entry means. The
 * schema order is the fiddly part — `<definedNames>` follows `<sheets>`, but
 * only after `<functionGroups>` and `<externalReferences>` when those are
 * present — so it is done once here rather than twice.
 */
export function appendDefinedNames(workbookXml: string, additions: string): string {
  const section = /<definedNames\b[^>]*>([\s\S]*?)<\/definedNames>|<definedNames\b[^>]*\/>/.exec(
    workbookXml,
  )
  if (section) {
    const inner = (section[1] ?? '') + additions
    const replacement = inner === '' ? '' : `<definedNames>${inner}</definedNames>`
    return (
      workbookXml.slice(0, section.index) +
      replacement +
      workbookXml.slice(section.index + section[0].length)
    )
  }
  if (additions === '') return workbookXml
  // Schema order: definedNames follows sheets (and functionGroups/externalReferences).
  const anchor = /<\/sheets>|<sheets\b[^>]*\/>/.exec(workbookXml)
  if (!anchor) throw new DefinedNameError('workbook.xml has no sheets element.')
  const groups = /<functionGroups\b[^>]*>[\s\S]*?<\/functionGroups>|<functionGroups\b[^>]*\/>/.exec(
    workbookXml,
  )
  const externals =
    /<externalReferences\b[^>]*>[\s\S]*?<\/externalReferences>|<externalReferences\b[^>]*\/>/.exec(
      workbookXml,
    )
  let at = externals ? externals.index + externals[0].length : anchor.index + anchor[0].length
  // functionGroups only counts when externalReferences is absent: the later
  // element is the one the section must follow
  if (!externals && groups) at = groups.index + groups[0].length
  return `${workbookXml.slice(0, at)}<definedNames>${additions}</definedNames>${workbookXml.slice(at)}`
}

/** Shared by table names, which follow the same rules (minus the `_xlnm` reservation). */
export function isValidDefinedName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= 255 &&
    NAME_PATTERN.test(name) &&
    !CELL_REF_PATTERN.test(name) &&
    name.toLowerCase() !== 'true' &&
    name.toLowerCase() !== 'false'
  )
}

function validateName(name: string): void {
  if (!isValidDefinedName(name)) {
    throw new DefinedNameError(`"${name}" is not a valid defined name.`)
  }
  if (name.startsWith('_xlnm')) {
    throw new DefinedNameError('Names starting with "_xlnm" are reserved by Excel.')
  }
}

export function unescapeXml(input: string): string {
  return input
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
}

export function escapeXmlText(input: string): string {
  return input.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
