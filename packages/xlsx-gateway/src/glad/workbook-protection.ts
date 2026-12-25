// SPDX-License-Identifier: Apache-2.0
// The workbook's structure protection for src/gateway/xlsx-protection.ts. Alone in its file, as the
// editor loads that module first and needs none of the other writers.
import { elementMarkup, setAttribute, withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { SheetProtectionError } from '../gateway/xlsx-protection'
import { editOpenTag, insertWorkbookChild, workbookElements } from './xlsx-workbook-xml'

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
      setAttribute(tag, 'lockStructure', undefined),
    )
  }
  if (existing) {
    const lock = existing.attributes.get('lockStructure')
    if (lock === '1' || lock === 'true') return workbookXml
    return editOpenTag(workbookXml, existing, (tag) => setAttribute(tag, 'lockStructure', '1'))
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

/** A password beside protection that is off guards nothing, and would lock the sheet once it is on. */
export const withoutIdlePassword = (worksheetXml: string): string =>
  worksheetXml.replace(/<sheetProtection\b[^>]*>/, (element) =>
    /\ssheet\s*=\s*["'](?:1|true)["']/.test(element)
      ? element
      : element.replace(
          /\s(?:password|algorithmName|hashValue|saltValue|spinCount)\s*=\s*(?:"[^"]*"|'[^']*')/g,
          '',
        ),
  )
