// SPDX-License-Identifier: MIT
// The library records of the package's own pictures are up to date (IMAGES.md §12).
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { MEASURE_VERSION } from '../scripts/picture-measure.mjs'
import { checkLibrary, pictureUses } from '../scripts/picture-records.mjs'
import { libraryPaths, librarySources, readTemplates } from '../scripts/build-library.mjs'

it('every picture has an up-to-date library record', () => {
  const paths = libraryPaths()
  const manifest = JSON.parse(readFileSync(paths.manifest, 'utf8')).assets
  const library = JSON.parse(readFileSync(paths.library, 'utf8'))
  const errors = checkLibrary(manifest, library, pictureUses(readTemplates()), {
    measure: MEASURE_VERSION,
    ...librarySources(),
  })
  expect(errors.slice(0, 20)).toEqual([])
}, 120_000) // reads every template in the catalogue: under machine load 30 s is not enough
