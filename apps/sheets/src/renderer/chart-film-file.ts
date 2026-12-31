// SPDX-License-Identifier: Apache-2.0
// What the Chart video dialog needs of the film (docs/spec/data-film.md), apart from the code
// that reads the workbook: the chrome's typecheck follows its imports (tsconfig.chrome.json).
import type { FilmTable } from '@gladoffice/artboard/video/data-film-plan'
import type { OfficeFile } from '@gladoffice/platform'
import { filmTable, type FilmPeriods } from '@gladoffice/sheets-core/film-table'
import type { ChartGridValue } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { linkHost } from './link-host'

/** a range's values and how its cells write them */
export interface FilmGrid {
  readonly values: ChartGridValue[][]
  readonly formats: string[][]
  readonly date1904: boolean
}

export const gridTable = (grid: FilmGrid, periods?: FilmPeriods) =>
  filmTable(grid.values, {
    formats: grid.formats,
    date1904: grid.date1904,
    ...(periods ? { periods } : {}),
  })

/** The film of a table as a new, unsaved video document; the shell draws it. */
export async function filmFile(
  table: FilmTable,
  options: Parameters<NonNullable<typeof linkHost.chartFilm>>[1],
): Promise<OfficeFile> {
  return {
    id: crypto.randomUUID(),
    name: `${options.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 200)}.glad`,
    mimeType: 'application/vnd.gladoffice.design+zip',
    bytes: await linkHost.chartFilm!(table, options),
    lastModified: Date.now(),
  }
}
