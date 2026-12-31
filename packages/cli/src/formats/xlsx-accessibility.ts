// SPDX-License-Identifier: Apache-2.0
// What the Sheets editor's Check Accessibility finds, for `sheet check`
// (docs/spec/document-accessibility.md, Part E).
import { checkCells, checkSheets } from '@gladoffice/sheets-core/accessibility'
import { formatAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { IssueDraft } from '../check'
import { withOpenWorkbook } from './xlsx'
import type { StyledCells } from './xlsx-check'
import { readWorkbookMeta } from './xlsx-dsl-read'

async function findings(
  path: string,
  bytes: Uint8Array,
  styled: ReadonlyMap<string, StyledCells>,
): Promise<IssueDraft[]> {
  const { merges, sheets: states } = await readWorkbookMeta(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  )
  return withOpenWorkbook(path, async (_client, wb) => {
    const colours = wb.sheets.flatMap(({ id, name, hidden, tables, pivotTables }) => {
      const { cells = [], ruled = [] } = (!hidden && styled.get(name)) || {}
      return checkCells({
        id,
        name,
        each: (visit) => {
          for (const cell of cells) visit(cell.row, cell.column, cell.styleIndex, cell.value)
        },
        look: (index) => {
          const style = wb.styles?.[index as number]
          return (
            style && {
              color: style.fontColor,
              fill: style.fillColor,
              size: style.fontSize,
              bold: style.bold,
              format: style.numberFormat,
            }
          )
        },
        painted: [
          ...(tables ?? []).map(({ range }) => range),
          ...(pivotTables ?? []).map(({ outputRef }) => parseRange(outputRef)),
          ...ruled,
        ],
      })
    })
    const objects = checkSheets(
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
    )
    return [...objects, ...colours].map(({ rule, sheet, message, area, visualId }) => ({
      code: rule,
      level: 'info' as const,
      accessibility: true as const,
      path: area ? `${sheet}!${formatAddress(area.startRow, area.startColumn)}` : sheet,
      ...(visualId ? { ids: [visualId] } : {}),
      message,
    }))
  })
}

/** A workbook the engine cannot open is still checked for everything else. */
export const checkSheetAccessibility = (
  ...of: Parameters<typeof findings>
): Promise<IssueDraft[]> =>
  findings(...of).catch((err: unknown) => [
    {
      code: 'accessibility_not_checked',
      level: 'info',
      path: 'workbook',
      message: `accessibility was not checked: ${err instanceof Error ? err.message : String(err)}`,
    },
  ])
