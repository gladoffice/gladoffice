// SPDX-License-Identifier: Apache-2.0
// What keeps readers who hear a workbook, or see little of it, from it
// (docs/spec/document-accessibility.md, Part E).
import { formatAddress, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'

export const SHEET_RULES = [
  'missing_alt_text',
  'sheet_name',
  'table_header',
  'merged_header',
] as const

export interface SheetFacts {
  id: string
  name: string
  hidden?: boolean | undefined
  /** `altText` '' says that it is decorative; `inGroup`: a part of a group. The group is
   * what is described, where the reader has it as a visual (editAs oneCell or absolute). */
  visuals: {
    id: string
    kind: string
    area: RangeBounds
    altText?: string | undefined
    inGroup?: boolean
  }[]
  tables: { name: string; area: RangeBounds; headers: number }[]
  /** the sheet's own filter: its first row names the columns too */
  filter?: RangeBounds | undefined
  merges: RangeBounds[]
}

export interface SheetFinding {
  rule: (typeof SHEET_RULES)[number]
  sheetId: string
  sheet: string
  /** English, for the assistant and the CLI; the panel has its own words for each rule */
  message: string
  /** where it is: cells, or the sheet itself */
  area?: RangeBounds
  /** the picture, chart or group that `setAltText` describes; none for a part of a group the reader lacks */
  visualId?: string
}

/** The names Excel, LibreOffice and we give a new sheet, in the languages they have. */
const NEW_SHEET =
  /^(?:sheet|tabelle|feuil(?:le)?|hoja|foglio|planilha|folha|blad|ark|taul|arkusz|list|munka|sayfa|лист|аркуш|φύλλο|ورقة|גיליון|시트|シート|工作表)[ _]?\d+$/i

const overlap = (a: RangeBounds, b: RangeBounds) =>
  a.startRow <= b.endRow &&
  b.startRow <= a.endRow &&
  a.startColumn <= b.endColumn &&
  b.startColumn <= a.endColumn

const sameCorner = (a: RangeBounds, b: RangeBounds) =>
  a.startRow === b.startRow && a.startColumn === b.startColumn
const size = (a: RangeBounds) => (a.endRow - a.startRow + 1) * (a.endColumn - a.startColumn + 1)

export function checkSheets(sheets: readonly SheetFacts[]): SheetFinding[] {
  const shown = sheets.filter(({ hidden }) => !hidden)
  return shown.flatMap(({ id, name, visuals, tables, filter, merges }) => {
    const found: SheetFinding[] = []
    const add = (rule: SheetFinding['rule'], message: string, place: Partial<SheetFinding> = {}) =>
      found.push({ rule, sheetId: id, sheet: name, message, ...place })
    if (shown.length > 1 && NEW_SHEET.test(name))
      add('sheet_name', `the sheet's name "${name}" does not say what is on it`)
    // the reader does not say which group a part is of, but places the part from the group's own corner
    const groups = visuals
      .filter(({ kind }) => kind === 'group')
      .sort((a, b) => size(a.area) - size(b.area))
    const described = visuals
      .filter(({ kind }) => kind === 'image' || kind === 'chart')
      .map((v) => (v.inGroup && groups.find((g) => sameCorner(g.area, v.area))) || v)
    for (const visual of new Set(described))
      if (visual.altText === undefined)
        add(
          'missing_alt_text',
          `the ${visual.kind === 'image' ? 'picture' : visual.kind} has no alternative text and is not marked as decorative`,
          { area: visual.area, ...(visual.inGroup ? {} : { visualId: visual.id }) },
        )
    for (const { name: table, area, headers } of tables)
      if (headers === 0)
        add('table_header', `table ${table} has no header row, so its columns have no names`, {
          area,
        })
    const headed = [...tables.filter(({ headers }) => headers).map(({ area }) => area), filter]
    for (const merge of merges)
      if (headed.some((area) => area && overlap(merge, { ...area, endRow: area.startRow })))
        add(
          'merged_header',
          `the merged cells at ${formatAddress(merge.startRow, merge.startColumn)} are in the row that names the columns`,
          { area: merge },
        )
    return found
  })
}
