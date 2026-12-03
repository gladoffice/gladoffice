// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Declarative defined-names save: rewrites workbook.xml's `<definedNames>`
/// from the editor's model. Entries the editor never models — `_xlnm.*`
/// built-ins, hidden names, and names it failed to install (`preserveNames`)
/// — stay byte-verbatim.

import { withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { withFutureFunctionMarkers } from './future-functions'
import {
  appendToWorkbookChild,
  definedNameMarkup,
  definedNameSpans,
  withoutEmptyWorkbookChild,
} from './xlsx-workbook-xml'

export class DefinedNameError extends Error {}

export interface DefinedNameEntry {
  readonly name: string
  readonly formula: string
  /// localSheetId (position in workbook sheet order) for sheet-scoped names.
  readonly sheetIndex?: number | undefined
}

export interface DefinedNamesState {
  readonly names: readonly DefinedNameEntry[]
  readonly preserveNames: readonly string[]
}

/// Excel name rules (simplified): starts with a letter, `_`, or `\`;
/// continues with letters, digits, `_`, `.`, or `\`; must not look like an
/// A1 or R1C1 cell reference. Letters are Unicode — Excel accepts CJK names,
/// and Create from Selection builds them from localized headers, so this
/// must accept everything definedNameFromLabel produces.
const NAME_PATTERN = /^[\p{L}_\\][\p{L}\p{N}_.\\]*$/u
const CELL_REF_PATTERN = /^(?:[A-Za-z]{1,3}[0-9]+|[Rr][0-9]*[Cc][0-9]*)$/

export function applyDefinedNamesState(workbookXml: string, state: DefinedNamesState): string {
  const preserved = new Set(state.preserveNames)
  // A name may repeat across scopes: resolve each preserved name to the
  // scopes it occupies in the file so same-name entries elsewhere pass.
  const existing = definedNameSpans(workbookXml)
  const preservedKeys = new Set<string>()
  for (const { name, localSheetId } of existing) {
    if (preserved.has(name)) preservedKeys.add(`${name}\u0000${localSheetId ?? -1}`)
  }
  const seen = new Set<string>()
  for (const entry of state.names) {
    validateName(entry.name)
    // Same name may repeat across different scopes, never within one.
    const key = `${entry.name}\u0000${entry.sheetIndex ?? -1}`
    if (preservedKeys.has(key)) {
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
    existing.filter((element) => !isUnmodeledDefinedName(element) && !preserved.has(element.name)),
  )
  // new names go inside the section with its prefix (the section is made in schema
  // order, after sheets, functionGroups and externalReferences, when there is none)
  for (const entry of state.names) {
    const body = escapeXmlText(withFutureFunctionMarkers(entry.formula.replace(/^=/, '')))
    const added = appendToWorkbookChild(xml, 'definedNames', (prefix) =>
      definedNameMarkup(prefix, entry.name, entry.sheetIndex, body),
    )
    if (added === undefined) throw new DefinedNameError('workbook.xml has no workbook element.')
    xml = added
  }
  return withoutEmptyWorkbookChild(xml, 'definedNames', 'definedName')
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

function validateName(name: string): void {
  if (
    name.length === 0 ||
    name.length > 255 ||
    !NAME_PATTERN.test(name) ||
    CELL_REF_PATTERN.test(name) ||
    name.toLowerCase() === 'true' ||
    name.toLowerCase() === 'false'
  ) {
    throw new DefinedNameError(`"${name}" is not a valid defined name.`)
  }
  if (name.startsWith('_xlnm')) {
    throw new DefinedNameError('Names starting with "_xlnm" are reserved by Excel.')
  }
}

function escapeXmlText(input: string): string {
  return input.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
