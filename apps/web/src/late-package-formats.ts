// SPDX-License-Identifier: Apache-2.0
// The folder kinds the shell can save, with their codecs' table left to the first save: the
// table's lists of files to preload are 1.2 KB of the shell's first load (docs/spec/quality.md,
// Budgets). The kinds themselves stay here, so a folder that needs no codec (.gladaudio) is read
// and saved also when the table cannot load.
import type { FormatLoader } from '@gladoffice/platform/package-formats'
import {
  GLAD_MIMETYPE,
  GLADDOC_MIMETYPE,
  GLADIMAGE_MIMETYPE,
  GLADSHEET_MIMETYPE,
} from '@gladoffice/platform/zip-head'

export const LATE_PACKAGE_FORMATS: Readonly<Record<string, FormatLoader>> = Object.fromEntries(
  [GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE, GLAD_MIMETYPE, GLADIMAGE_MIMETYPE].map((type) => [
    type,
    async () => (await import('./package-formats')).PACKAGE_FORMATS[type]!(),
  ]),
)
