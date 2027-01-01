// SPDX-License-Identifier: Apache-2.0
// A table as an animated chart film for an island editor (`EditorContext.chartFilm`;
// docs/spec/data-film.md).
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
import { dataFilm, filmOf } from '@gladoffice/artboard/video/data-film'
import type { EditorContext } from '@gladoffice/platform'
import { regionLocale } from '@gladoffice/platform/region'

export const chartFilm: NonNullable<EditorContext['chartFilm']> = async (table, options, earlier) =>
  writeGlad(
    dataFilm(table, { ...options, locale: regionLocale() }, earlier && (await readGlad(earlier)))
      .doc,
  )

export const readChartFilm: NonNullable<EditorContext['readChartFilm']> = (file) =>
  readGlad(file).then(filmOf, () => null)
