// SPDX-License-Identifier: Apache-2.0
// What keeps readers who hear a workbook, or see little of it, from it
// (docs/spec/document-accessibility.md, Part E).
import { FILE_NAME_ALT, isFileName } from '@gladoffice/platform/accessibility'
import { contrastNeeded, contrastRatio } from '@gladoffice/platform/contrast'
import { formatAddress, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { patternSections } from './number-format'

export const SHEET_RULES = [
  'missing_alt_text',
  'sheet_name',
  'table_header',
  'merged_header',
  'low_contrast',
  'red_negatives',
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

/** How the text of a cell looks, as far as the cell itself says: #RRGGBB, points. */
export interface CellLook {
  color?: string | undefined
  fill?: string | undefined
  size?: number | undefined
  bold?: boolean | undefined
  format?: string | undefined
}

export interface SheetCells {
  id: string
  name: string
  /** the cells with a content and a format of their own; one `style` has one look */
  each: (visit: (row: number, column: number, style: unknown, value: unknown) => void) => void
  look: (style: unknown) => CellLook | undefined
  /** where more than the cell decides on the colours: tables, PivotTables, conditional formats */
  painted: readonly RangeBounds[]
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
      if (visual.altText === undefined || isFileName(visual.altText))
        add(
          'missing_alt_text',
          visual.altText
            ? FILE_NAME_ALT
            : `the ${visual.kind === 'image' ? 'picture' : visual.kind} has no alternative text and is not marked as decorative`,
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

const HEX = /^#[\da-f]{6}$/i
const channels = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number]
const FORMAT_COLOR = /\[(?:black|blue|cyan|green|magenta|red|white|yellow|color ?\d+)\]/gi

/** Why a cell of this look is hard to read; undefined where it is not, or where we cannot be sure. */
function contrastProblem({ color, fill, size = 11, bold, format }: CellLook): string | undefined {
  // a colour of the number format goes over the cell's; an empty first part shows nothing
  if (format && (format.search(FORMAT_COLOR) >= 0 || format.startsWith(';'))) return undefined
  const [ink, ground] = [color || '#000000', fill || '#FFFFFF']
  if (!HEX.test(ink) || !HEX.test(ground)) return undefined
  const ratio = contrastRatio(channels(ink), channels(ground))
  const needed = contrastNeeded(size, bold === true)
  if (ratio >= needed) return undefined
  return `a contrast of ${ratio.toFixed(1)}:1 (${ink} on ${ground}); it takes ${needed}:1 to be read easily`
}

/** `#,##0;[Red]#,##0`: nothing but the colour says that the number is negative. */
function redAlone(format: string | undefined): boolean {
  if (!format?.includes(';')) return false
  const [positive = '', negative = ''] = patternSections(format)
  const plain = negative.replace(FORMAT_COLOR, '')
  return plain !== negative && plain.trim() === positive.replace(FORMAT_COLOR, '').trim()
}

/** What the colours of the cells keep from a reader: once a sheet for each pair of colours, at the
 *  first cell. */
export function checkCells({ id, name, each, look, painted }: SheetCells): SheetFinding[] {
  const looks = new Map<unknown, { contrast: string | undefined; red: boolean }>()
  const found = new Map<string, { rule: SheetFinding['rule']; area: RangeBounds; count: number }>()
  const count = (rule: SheetFinding['rule'], what: string, area: RangeBounds) => {
    const seen = found.get(what)
    if (seen) seen.count += 1
    else found.set(what, { rule, area, count: 1 })
  }
  each((row, column, style, value) => {
    let known = looks.get(style)
    if (!known) {
      const own = look(style) ?? {}
      known = { contrast: contrastProblem(own), red: redAlone(own.format) }
      looks.set(style, known)
    }
    const red = known.red && typeof value === 'number' && value < 0
    if (!known.contrast && !red) return
    const area = { startRow: row, startColumn: column, endRow: row, endColumn: column }
    if (known.contrast && !painted.some((other) => overlap(area, other)))
      count('low_contrast', known.contrast, area)
    if (red) count('red_negatives', 'only the colour red to say that the number is negative', area)
  })
  return [...found].map(([what, { rule, area, count: cells }]) => ({
    rule,
    sheetId: id,
    sheet: name,
    area,
    message: `${cells === 1 ? 'the cell has' : `${cells} cells from here on have`} ${what}`,
  }))
}
