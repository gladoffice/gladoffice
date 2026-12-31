// SPDX-License-Identifier: Apache-2.0
// What the Sheets editor's Check Accessibility finds, for `sheet check`
// (docs/spec/document-accessibility.md, Part E).
import { checkSheets } from '@gladoffice/sheets-core/accessibility'
import { formatAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { IssueDraft } from '../check'
import { withOpenWorkbook } from './xlsx'
import { readWorkbookMeta } from './xlsx-dsl-read'

async function findings(path: string, bytes: Uint8Array): Promise<IssueDraft[]> {
  const { merges, sheets: states } = await readWorkbookMeta(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  )
  return withOpenWorkbook(path, async (_client, wb) =>
    checkSheets(
      wb.sheets.map(({ id, name, hidden, tables }) => ({
        id,
        name,
        hidden,
        visuals: (wb.visuals ?? [])
          .filter((v) => v.sheetId === id)
          .map(({ id: visualId, kind, altText, anchor, drawingIndex }) => ({
            id: visualId,
            kind,
            altText,
            area: {
              startRow: anchor.fromRow,
              startColumn: anchor.fromColumn,
              endRow: anchor.toRow,
              endColumn: anchor.toColumn,
            },
            inGroup: drawingIndex === undefined,
          })),
        tables: (tables ?? []).map(({ name: table = '', range, headerRowCount }) => ({
          name: table,
          area: range,
          headers: headerRowCount,
        })),
        filter: states.get(name)?.filters.find((filter) => !('table' in filter))?.range,
        merges: (merges.get(name) ?? []).map(parseRange),
      })),
    ).map(({ rule, sheet, message, area, visualId }) => ({
      code: rule,
      level: 'info' as const,
      accessibility: true as const,
      path: area ? `${sheet}!${formatAddress(area.startRow, area.startColumn)}` : sheet,
      ...(visualId ? { ids: [visualId] } : {}),
      message,
    })),
  )
}

/** A workbook the engine cannot open is still checked for everything else. */
export const checkSheetAccessibility = (path: string, bytes: Uint8Array): Promise<IssueDraft[]> =>
  findings(path, bytes).catch((err: unknown) => [
    {
      code: 'accessibility_not_checked',
      level: 'info',
      path: 'workbook',
      message: `accessibility was not checked: ${err instanceof Error ? err.message : String(err)}`,
    },
  ])
