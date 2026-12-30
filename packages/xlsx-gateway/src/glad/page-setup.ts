// SPDX-License-Identifier: Apache-2.0
// What src/gateway/xlsx-page-setup.ts hands to ours: a sheet's print names, read as XML and written by span.
import { withoutSpans } from '@gladoffice/ooxml-repair/opc'
import { columnIndex } from '../domain/cell-address'
import { escapeXml, PageSetupError } from '../gateway/xlsx-page-setup'
import { appendToWorkbookChild, definedNameMarkup, definedNameSpans } from './xlsx-workbook-xml'

/// The sheet's `name` entry replaced (or removed for null), read and written by span with
/// the section's prefix (an empty `<definedNames/>`, as Google Sheets exports, is opened).
export function setSheetScopedName(
  workbookXml: string,
  name: string,
  sheetIndex: number,
  reference: string | null,
): string {
  const xml = withoutSpans(
    workbookXml,
    definedNameSpans(workbookXml).filter(
      (element) => element.name === name && element.localSheetId === sheetIndex,
    ),
  )
  if (reference === null) return xml
  const added = appendToWorkbookChild(xml, 'definedNames', (prefix) =>
    definedNameMarkup(prefix, name, sheetIndex, escapeXml(reference)),
  )
  if (added === undefined) throw new PageSetupError('workbook.xml has no sheets section.')
  return added
}

export function existingTitleSpans(
  workbookXml: string,
  sheetIndex: number,
): { rows?: string; cols?: string } {
  const match = definedNameSpans(workbookXml).find(
    (element) => element.name === '_xlnm.Print_Titles' && element.localSheetId === sheetIndex,
  )
  if (!match) return {}
  const out: { rows?: string; cols?: string } = {}
  for (const part of match.text.split(',')) {
    const ref = part
      .slice(part.lastIndexOf('!') + 1)
      .replace(/\$/g, '')
      .trim()
    const rows = /^(\d{1,7}):(\d{1,7})$/.exec(ref)
    if (rows && Number(rows[1]) <= Number(rows[2]) && out.rows === undefined) {
      out.rows = `$${rows[1]}:$${rows[2]}`
      continue
    }
    const cols = /^([A-Za-z]{1,3}):([A-Za-z]{1,3})$/.exec(ref)
    if (cols && out.cols === undefined) {
      try {
        if (columnIndex(cols[1]!.toUpperCase()) <= columnIndex(cols[2]!.toUpperCase())) {
          out.cols = `$${cols[1]!.toUpperCase()}:$${cols[2]!.toUpperCase()}`
        }
      } catch {
        continue
      }
    }
  }
  return out
}
