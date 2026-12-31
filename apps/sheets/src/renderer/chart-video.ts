// SPDX-License-Identifier: Apache-2.0
// Insert › Chart video and the assistant's create_document type video (docs/spec/data-film.md):
// the cells are read here, the table by sheets-core, the film is made by artboard. Loaded on
// first use.
import {
  FILM_KINDS,
  FILM_SECONDS,
  FILM_STYLES,
  filmKind,
  filmPlan,
  noticeText,
  PROBLEM_TEXT,
  type FilmKind,
  type FilmStyle,
} from '@gladoffice/artboard/video/data-film-plan'
import type { OfficeFile } from '@gladoffice/platform'
import type { FilmHidden } from '@gladoffice/sheets-core/film-table'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { t } from './i18n/locale'
import { readCellFormats } from './cell-formats'
import { filmFile, gridTable, type FilmGrid } from './chart-film-file'
import { readChartGridValues, readSheetRangeMapped } from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import type { VisualActionContext } from './visual-actions'

/** a table of one value a row is long: 6,000 rows of name, date and value */
const FILM_GRID_CELLS = 18_000

/** the range's rows and columns the sheet hides, counted from its first */
async function hiddenLines(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  range: string,
): Promise<FilmHidden> {
  const { startRow, endRow, startColumn, endColumn } = parseRange(range)
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(sheetId)!.getSheet()
  const lines = (from: number, to: number, away: (at: number) => boolean) =>
    Array.from({ length: to - from + 1 }, (_, i) => i).filter((i) => away(from + i))
  // the grid does not know yet what the file hides in rows still to be loaded
  const meta = state.formulaMode ? undefined : state.file.sheets.find(({ id }) => id === sheetId)
  const mapped =
    meta &&
    (await readSheetRangeMapped(state, sheetId, { startRow, endRow, startColumn, endColumn }, meta))
  const later = new Set(
    mapped?.screen.rows
      .filter((r) => r.hidden && !state.hiddenFileRows.get(sheetId)?.has(r.row))
      .map((r) => r.row),
  )
  return {
    rows: lines(startRow, endRow, (row) => later.has(row) || !sheet.getRowVisible(row)),
    columns: lines(startColumn, endColumn, (column) => !sheet.getColVisible(column)),
  }
}

async function readFilmGrid(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  range: string,
): Promise<FilmGrid> {
  const values = await readChartGridValues(state, runtime, sheetId, range, FILM_GRID_CELLS)
  const formats = await readCellFormats(state, runtime, sheetId, range)
  return {
    values,
    formats,
    date1904: state.file.date1904 === true,
    hidden: await hiddenLines(state, runtime, sheetId, range),
  }
}

/** The selection's cells, or null with the reason in the status bar. */
export async function selectedFilmGrid(ctx: VisualActionContext): Promise<FilmGrid | null> {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const range = workbook?.getActiveRange()
  if (!runtime || !state || !workbook || !range) {
    ctx.setMessage(t('appSelectDataRangeFirst'))
    return null
  }
  const sheetId = workbook.getActiveSheet().getSheetId()
  const grid = await readFilmGrid(state, runtime, sheetId, range.getA1Notation())
  if (gridTable(grid)) return grid
  ctx.setMessage(t('appChartVideoNeedsTable'))
  return null
}

/** The assistant's film of a range, or what is wrong with what it asked. */
export async function agentFilm(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  input: Record<string, unknown>,
): Promise<string | { file: OfficeFile; output: string }> {
  const { range, periods, seconds, portrait, title, style } = input
  if (typeof range !== 'string')
    return 'range is required: the table with its headings, such as A1:F9.'
  if (input.kind !== undefined && !FILM_KINDS.includes(input.kind as FilmKind))
    return `kind is one of ${FILM_KINDS.join(', ')}.`
  if (style !== undefined && !FILM_STYLES.includes(style as FilmStyle))
    return `style is one of ${FILM_STYLES.join(', ')}.`
  if (periods !== undefined && periods !== 'columns' && periods !== 'rows')
    return 'periods is columns or rows.'
  const [least, most] = FILM_SECONDS
  if (
    seconds !== undefined &&
    !(typeof seconds === 'number' && seconds >= least && seconds <= most)
  )
    return `seconds is ${least} to ${most}.`
  let grid: FilmGrid
  try {
    grid = await readFilmGrid(state, runtime, sheetId, range)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  const table = gridTable(grid, periods)
  if (!table) return `${range} has no table: names or periods and a number for each.`
  const kind = (input.kind as FilmKind | undefined) ?? filmKind(table)
  const plan = filmPlan(table, { kind, portrait: portrait === true })
  if (plan.problem) return `${PROBLEM_TEXT[plan.problem]}.`
  const length = typeof seconds === 'number' ? seconds : plan.seconds
  const file = await filmFile(table, {
    kind,
    ...(style ? { style: style as FilmStyle } : {}),
    portrait: portrait === true,
    title: (typeof title === 'string' && title.trim()) || table.title || t('appChartVideo'),
    rest: t('dlgFnCatOther'),
    seconds: length,
  })
  const notes = plan.notices.map((n) => ` ${noticeText(n)}.`).join('')
  return {
    file,
    output: `Created the unsaved video ${file.name} (${kind}, ${length} s, style ${style ?? FILM_STYLES[0]} of ${FILM_STYLES.join(', ')}) in a new tab: ${table.names.length} names, ${table.periods.length} points in time, time across the ${table.along}.${notes} The workbook is unchanged.`,
  }
}
