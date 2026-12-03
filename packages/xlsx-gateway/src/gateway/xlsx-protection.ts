// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// Worksheet protection toggle: adds or removes `<sheetProtection>` (no
/// password support — unprotecting a password-protected sheet fails closed).
/// Also: workbook structure protection (`<workbookProtection>`) and
/// allow-edit ranges (`<protectedRanges>`), same no-password rules.

import { elementMarkup, withoutSpans } from '@gladoffice/ooxml-repair/opc'
import {
  editOpenTag,
  insertWorkbookChild,
  withAttribute,
  workbookElements,
} from './xlsx-workbook-xml'

export class SheetProtectionError extends Error {}

const ELEMENT_PATTERN = /<sheetProtection\b[^>]*\/>|<sheetProtection\b[^>]*>\s*<\/sheetProtection>/

export function applySheetProtection(worksheetXml: string, protect: boolean): string {
  const existing = ELEMENT_PATTERN.exec(worksheetXml)
  if (!protect) {
    if (!existing) return worksheetXml
    if (/\b(?:password|hashValue)="/.test(existing[0])) {
      throw new SheetProtectionError(
        'This sheet is protected with a password — removing its protection is not ' + 'supported.',
      )
    }
    return worksheetXml.replace(existing[0], '')
  }
  if (existing) {
    if (/\bsheet="(?:1|true)"/.test(existing[0])) return worksheetXml
    const updated = existing[0].includes(' sheet="')
      ? existing[0].replace(/ sheet="[^"]*"/, ' sheet="1"')
      : existing[0].replace(/<sheetProtection\b/, '<sheetProtection sheet="1"')
    return worksheetXml.replace(existing[0], updated)
  }
  // Excel's defaults when protecting without a password. Schema order: the
  // element follows sheetData (and sheetCalcPr when present).
  const element = '<sheetProtection sheet="1" objects="1" scenarios="1"/>'
  const anchor =
    /<sheetCalcPr\b[^>]*\/?>/.exec(worksheetXml) ??
    /<\/sheetData>|<sheetData\b[^>]*\/>/.exec(worksheetXml)
  if (!anchor) throw new SheetProtectionError('Worksheet has no sheetData element.')
  const at = anchor.index + anchor[0].length
  return worksheetXml.slice(0, at) + element + worksheetXml.slice(at)
}

/// Workbook structure lock in workbook.xml, read and written by span (any prefix, either
/// quote). Unlocking a password-protected structure fails closed; other workbookProtection
/// attributes stay verbatim.
export function applyWorkbookProtection(workbookXml: string, lockStructure: boolean): string {
  const existing = workbookElements(workbookXml, ['workbookProtection'])[0]
  if (!lockStructure) {
    if (!existing) return workbookXml
    if (['workbookPassword', 'workbookHashValue'].some((name) => existing.attributes.has(name))) {
      throw new SheetProtectionError(
        'The workbook structure is protected with a password — removing its protection ' +
          'is not supported.',
      )
    }
    // Drop the element entirely once no protection attribute remains.
    const others = [...existing.attributes.keys()].filter((name) => name !== 'lockStructure')
    if (others.every((name) => name.startsWith('xmlns'))) {
      return withoutSpans(workbookXml, [existing])
    }
    return editOpenTag(workbookXml, existing, (tag) =>
      withAttribute(tag, 'lockStructure', undefined),
    )
  }
  if (existing) {
    const lock = existing.attributes.get('lockStructure')
    if (lock === '1' || lock === 'true') return workbookXml
    return editOpenTag(workbookXml, existing, (tag) => withAttribute(tag, 'lockStructure', '1'))
  }
  // Schema order: workbookProtection follows fileVersion/fileSharing/workbookPr and
  // precedes bookViews/sheets; written with the workbook's prefix.
  const added = insertWorkbookChild(workbookXml, 'workbookProtection', (prefix) =>
    elementMarkup(prefix, 'workbookProtection', [['lockStructure', '1']]),
  )
  if (added === undefined || workbookElements(workbookXml, ['sheets']).length === 0) {
    throw new SheetProtectionError('Workbook has no sheets element.')
  }
  return added
}

export interface ProtectedRangeState {
  readonly name: string
  readonly sqref: string
}

const PROTECTED_RANGES_PATTERN =
  /<protectedRanges\b[^>]*\/>|<protectedRanges\b[^>]*>[\s\S]*?<\/protectedRanges>/

function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/// Replaces the sheet's allow-edit ranges with the session's snapshot; an
/// empty set removes the element. Replacing password-protected ranges fails
/// closed (their hashes cannot be preserved through the rewrite).
export function applyProtectedRanges(
  worksheetXml: string,
  ranges: readonly ProtectedRangeState[],
): string {
  const existing = PROTECTED_RANGES_PATTERN.exec(worksheetXml)
  // securityDescriptor carries per-user permissions (attribute or child
  // element form); rewriting name+sqref only would silently fail open.
  if (existing && /\b(?:password|hashValue)="|securityDescriptor/.test(existing[0])) {
    throw new SheetProtectionError(
      'This sheet has password- or permission-protected edit ranges — editing them is not ' +
        'supported.',
    )
  }
  const stripped = existing
    ? worksheetXml.slice(0, existing.index) +
      worksheetXml.slice(existing.index + existing[0].length)
    : worksheetXml
  if (ranges.length === 0) return stripped
  const body = ranges
    .map(
      (range) =>
        `<protectedRange sqref="${escapeAttr(range.sqref)}" name="${escapeAttr(range.name)}"/>`,
    )
    .join('')
  const element = `<protectedRanges>${body}</protectedRanges>`
  // Schema order: protectedRanges follows sheetProtection (or sheetCalcPr/
  // sheetData when absent) and precedes scenarios/autoFilter.
  const anchor =
    /<sheetProtection\b[^>]*\/?>/.exec(stripped) ??
    /<sheetCalcPr\b[^>]*\/?>/.exec(stripped) ??
    /<\/sheetData>|<sheetData\b[^>]*\/>/.exec(stripped)
  if (!anchor) throw new SheetProtectionError('Worksheet has no sheetData element.')
  const at = anchor.index + anchor[0].length
  return stripped.slice(0, at) + element + stripped.slice(at)
}
