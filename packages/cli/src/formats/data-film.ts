// SPDX-License-Identifier: Apache-2.0
// `design create --data`: a workbook's or a CSV's range as a chart film (docs/spec/data-film.md).
// The table is read by sheets-core and drawn by artboard, as in the app.
import { basename, extname, join } from 'node:path'
import {
  dataFilm,
  FILM_KINDS,
  FILM_SECONDS,
  FILM_STYLES,
  filmKind,
  filmOf,
  filmPlan,
  noticeText,
  PROBLEM_TEXT,
  type FilmKind,
  type FilmStyle,
} from '@gladoffice/artboard/video/data-film'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { isRegion, regionLocale } from '@gladoffice/platform/region'
import { filmTable } from '@gladoffice/sheets-core/film-table'
import { columnLabel, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { readDataText } from '../exports/data'
import { readInput, resolveInput, writeOutput } from '../fs'
import { inRegion } from '../region-scope'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { csvToXlsx, sheetNameFromStem } from './csv'
import { readDesignFile } from './design'
import { withSheetFile, withTempDir } from './gladsheet'

const FIELDS = {
  file: 'string',
  sheet: 'string',
  range: 'string',
  periods: 'string',
  kind: 'string',
  style: 'string',
  title: 'string',
  seconds: 'number',
  portrait: 'boolean',
  region: 'string',
  film: 'string',
} as const
interface DataSpec {
  file: string
  sheet?: string
  range?: string
  periods?: 'columns' | 'rows'
  kind?: FilmKind
  style?: FilmStyle
  title?: string
  seconds?: number
  portrait?: boolean
  region?: string
  /** an earlier chart film to draw again */
  film?: string
}

const bad = (message: string) =>
  new CliError(EXIT.usage, `--data: ${message}`, undefined, { reason: 'invalid_argument' })

function readSpec(given: string, ctx: CommandContext): DataSpec {
  let spec: unknown
  try {
    spec = JSON.parse(
      given.trimStart().startsWith('{') ? given : readDataText(resolveInput(given, ctx)),
    )
  } catch (error) {
    if (error instanceof CliError) throw error
    throw bad('not JSON')
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw bad('not a JSON object')
  for (const [key, value] of Object.entries(spec)) {
    if (!Object.hasOwn(FIELDS, key))
      throw bad(`unknown field "${key}"; it takes ${Object.keys(FIELDS).join(', ')}`)
    if (typeof value !== FIELDS[key as keyof typeof FIELDS])
      throw bad(`${key} is a ${FIELDS[key as keyof typeof FIELDS]}`)
  }
  const s = spec as DataSpec
  const [least, most] = FILM_SECONDS
  if (!s.file) throw bad('file is missing: the workbook or CSV the table is in')
  if (s.kind && !FILM_KINDS.includes(s.kind)) throw bad(`kind is one of ${FILM_KINDS.join(', ')}`)
  if (s.style && !FILM_STYLES.includes(s.style))
    throw bad(`style is one of ${FILM_STYLES.join(', ')}`)
  if (s.periods && s.periods !== 'columns' && s.periods !== 'rows')
    throw bad('periods is columns (time runs across) or rows (down)')
  if (s.seconds !== undefined && !(s.seconds >= least && s.seconds <= most))
    throw bad(`seconds is ${least} to ${most}`)
  if (s.region) s.region = s.region.toUpperCase()
  if (s.region && !isRegion(s.region))
    throw bad(`${s.region} is not a two-letter region such as DE`)
  return s
}

/** the film `--data` describes, and what it leaves out */
export async function filmFromData(
  given: string,
  ctx: CommandContext,
): Promise<{ doc: ArtboardDocument; detail: Record<string, unknown> }> {
  const asked = readSpec(given, ctx)
  const earlier =
    asked.film === undefined
      ? undefined
      : await readDesignFile(resolveInput(asked.film, ctx), asked.film)
  const made = earlier && filmOf(earlier)
  if (made === null) throw bad(`${asked.film} is not a chart film in its original size`)
  if (made && asked.portrait !== undefined && asked.portrait !== made.portrait)
    throw bad(`${asked.film} keeps its shape: leave out portrait`)
  const spec = { ...made, ...asked }
  const path = resolveInput(spec.file, ctx)
  const { readSheet } = await import('./xlsx-read')
  return inRegion(spec.region, async () => {
    const read = (xlsx: string) =>
      readSheet(xlsx, {
        formats: true,
        hidden: true,
        ...(spec.sheet === undefined ? {} : { sheet: spec.sheet }),
        ...(spec.range === undefined ? {} : { range: spec.range }),
      })
    const sheet = /\.(csv|tsv)$/i.test(path)
      ? await withTempDir(async (dir) => {
          const name = sheetNameFromStem(basename(path, extname(path)))
          const tab = /\.tsv$/i.test(path) ? { delimiter: '\t' } : {}
          const copy = join(dir, 'data.xlsx')
          writeOutput(copy, Buffer.from(await csvToXlsx(readInput(path), name, ctx.warn, tab)))
          return read(copy)
        })
      : await withSheetFile(path, read, { computed: true })
    // the last periods or names would be missing unsaid
    if (sheet.truncated)
      throw bad(`${sheet.sheet} is too large to read whole: name the table in range`)
    for (const warning of sheet.warnings ?? []) ctx.warn(warning)
    const { startRow, startColumn } = parseRange(sheet.range)
    const formats = sheet.rows.map((row, r) =>
      row.map(
        (_, c) =>
          sheet.formats?.[`${columnLabel(startColumn + c)}${startRow + r + 1}`]?.numberFormat,
      ),
    )
    const table = filmTable(sheet.rows, {
      formats,
      ...(sheet.date1904 ? { date1904: true } : {}),
      ...(sheet.hidden ? { hidden: sheet.hidden } : {}),
      ...(spec.periods ? { periods: spec.periods } : {}),
    })
    if (!table)
      throw bad(
        `${sheet.sheet}!${sheet.range} has no table: names or periods and a number for each`,
      )
    const kind = spec.kind ?? filmKind(table)
    const { problem } = filmPlan(table, { kind, portrait: spec.portrait })
    if (problem) throw bad(`${PROBLEM_TEXT[problem]} (${sheet.sheet}!${sheet.range})`)
    const options = {
      kind,
      locale: regionLocale(spec.region ?? 'US'),
      ...(spec.style === undefined ? {} : { style: spec.style }),
      ...(spec.title === undefined ? {} : { title: spec.title }),
      ...(spec.seconds === undefined ? {} : { seconds: spec.seconds }),
      ...(spec.portrait === undefined ? {} : { portrait: spec.portrait }),
    }
    const film = dataFilm(table, options, earlier)
    return {
      doc: film.doc,
      detail: {
        film: {
          kind,
          seconds: film.seconds,
          range: `${sheet.sheet}!${sheet.range}`,
          names: table.names.length,
          periods: table.periods.length,
          // time ran the other way? periods turns the table
          along: table.along,
          notices: film.notices.map(noticeText),
        },
      },
    }
  })
}
