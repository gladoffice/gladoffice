// SPDX-License-Identifier: Apache-2.0
// A table as an animated chart film for an island editor (`EditorContext.chartFilm`;
// docs/spec/data-film.md).
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import { dataFilm } from '@gladoffice/artboard/video/data-film'
import type { EditorContext } from '@gladoffice/platform'
import { regionLocale } from '@gladoffice/platform/region'

export const chartFilm: NonNullable<EditorContext['chartFilm']> = (table, options) =>
  writeGlad(dataFilm(table, { ...options, locale: regionLocale() }).doc)
