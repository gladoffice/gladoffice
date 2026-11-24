// SPDX-License-Identifier: Apache-2.0
// The repository's sample workbooks (the ones present: generated fixtures are not in git).
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export const ROOT = join(__dirname, '../../..')

const dirs = [
  'fixtures/sheets',
  'fixtures/blank',
  'apps/sheets/fixtures',
  'apps/sheets/fixtures/generated',
  'apps/sheets/tests/fixtures',
  'e2e/fixtures/conversion-matrix',
  'e2e/fixtures/conversion-matrix/office',
  'packages/xlsx-wasm/tests',
]

/** absolute paths of every sample .xlsx / .xlsm */
export const SAMPLES: string[] = dirs
  .map((d) => join(ROOT, d))
  .filter((d) => existsSync(d))
  .flatMap((d) =>
    readdirSync(d)
      .filter((f) => /\.xls[xm]$/.test(f))
      .sort()
      .map((f) => join(d, f)),
  )
