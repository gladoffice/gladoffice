// SPDX-License-Identifier: Apache-2.0
// Insert › Chart video and the assistant's create_document type video (docs/spec/data-film.md):
// the cells are read here, the table by sheets-core, the film is made by artboard. Loaded on
// first use.
import {
  dataFilm,
  FILM_KINDS,
  FILM_SECONDS,
  filmKind,
  filmPlan,
  noticeText,
  PROBLEM_TEXT,
  type FilmKind,
  type FilmNotice,
  type FilmOptions,
  type FilmTable,
} from '@gladoffice/artboard/video/data-film'
import type { OfficeFile } from '@gladoffice/platform'
import { regionLocale } from '@gladoffice/platform/region'
import { filmTable, type FilmPeriods } from '@gladoffice/sheets-core/film-table'
import type { ChartGridValue } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { t } from './i18n/locale'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { readChartGridValues, readSheetRangeMapped } from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import type { VisualActionContext } from './visual-actions'

/** a range's values and how its cells write them */
export interface FilmGrid {
  readonly values: ChartGridValue[][]
  readonly formats: string[][]
  readonly date1904: boolean
}

async function readFilmGrid(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  range: string,
): Promise<FilmGrid> {
  const values = await readChartGridValues(state, runtime, sheetId, range)
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(sheetId)!
  const formats: string[][] = sheet.getRange(range).getNumberFormats()
  const meta = state.file.sheets.find(({ id }) => id === sheetId)
  if (!state.formulaMode && meta) {
    // the grid has no format for a cell still to be loaded: the file's, unless changed here
    const bounds = parseRange(range)
    const edited = state.editJournal.cells.get(sheetId)
    const mapped = await readSheetRangeMapped(state, sheetId, { ...bounds }, meta)
    for (const { row, column, styleIndex } of mapped?.screen.cells ?? []) {
      const edit = edited?.get(`${row}:${column}`)
      const own = state.file.styles[styleIndex ?? -1]?.numberFormat
      if (own && !edit?.styleReset && edit?.style?.numberFormat === undefined)
        formats[row - bounds.startRow]![column - bounds.startColumn] = own
    }
  }
  return {
    values,
    formats,
    date1904: state.file.date1904 === true,
  }
}

export const gridTable = (grid: FilmGrid, periods?: FilmPeriods) =>
  filmTable(grid.values, {
    formats: grid.formats,
    date1904: grid.date1904,
    ...(periods ? { periods } : {}),
  })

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

/** The film of a table as a new, unsaved video document. */
export async function filmFile(
  table: FilmTable,
  options: Omit<FilmOptions, 'locale'>,
): Promise<{ file: OfficeFile; notices: FilmNotice[]; seconds: number }> {
  const { doc, notices, seconds } = dataFilm(table, { ...options, locale: regionLocale() })
  const { writeGlad } = await import('@gladoffice/artboard/export/glad-package')
  const name = doc.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 200)
  return {
    file: {
      id: crypto.randomUUID(),
      name: `${name}.glad`,
      mimeType: 'application/vnd.gladoffice.design+zip',
      bytes: await writeGlad(doc),
      lastModified: Date.now(),
    },
    notices,
    seconds,
  }
}

/** The assistant's film of a range, or what is wrong with what it asked. */
export async function agentFilm(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  input: Record<string, unknown>,
): Promise<string | { file: OfficeFile; output: string }> {
  const { range, periods, seconds, portrait, title } = input
  if (typeof range !== 'string')
    return 'range is required: the table with its headings, such as A1:F9.'
  if (input.kind !== undefined && !FILM_KINDS.includes(input.kind as FilmKind))
    return `kind is one of ${FILM_KINDS.join(', ')}.`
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
  const { problem } = filmPlan(table, { kind, portrait: portrait === true })
  if (problem) return `${PROBLEM_TEXT[problem]}.`
  const film = await filmFile(table, {
    kind,
    portrait: portrait === true,
    title: (typeof title === 'string' && title.trim()) || table.title || t('appChartVideo'),
    rest: t('dlgFnCatOther'),
    ...(seconds === undefined ? {} : { seconds }),
  })
  const notes = film.notices.map((n) => ` ${noticeText(n)}.`).join('')
  return {
    file: film.file,
    output: `Created the unsaved video ${film.file.name} (${kind}, ${film.seconds} s) in a new tab: ${table.names.length} names, ${table.periods.length} points in time, time across the ${table.along}.${notes} The workbook is unchanged.`,
  }
}
