// SPDX-License-Identifier: Apache-2.0
/**
 * The reference side of the Sheets fidelity harness (tools/sheets-fidelity/README.md):
 * LibreOffice exports every sheet of a workbook as CSV with the cells as shown (number
 * formats applied), headless, with its own profile and without network (`unshare -rn` when
 * the box allows it: the corpus files are untrusted). The Docs harness's `convertTo` runs it.
 */
import { readFileSync } from 'node:fs'
import { convertTo } from '../docs-fidelity/lo.mjs'
import { loPairs, parseCsv } from './score.mjs'

/**
 * soffice's CSV filter options: separator `,` (44), quote `"` (34), UTF-8 (76), first line 1,
 * no column formats, language en-US (1033), then: quote all text no, detect special numbers
 * (import only), save cell contents as shown YES, formulas no, remove spaces no, and sheet -1,
 * which writes every sheet to its own file and prints `Writing sheet NAME -> PATH` for each.
 */
export const CSV_TARGET =
  'csv:Text - txt - csv (StarCalc):44,34,76,1,,1033,false,true,true,false,false,-1'

/** Every sheet of `file` as rows of fields: `Map` of sheet name → rows. */
export async function loSheets(file, outDir, options) {
  const { files, output } = await convertTo(file, outDir, {
    ...options,
    target: CSV_TARGET,
    extension: 'csv',
  })
  const pairs = loPairs(output).filter((pair) => files.includes(pair.path))
  if (!pairs.length) throw new Error(`soffice named no sheet of ${files.length} CSV file(s)`)
  return new Map(pairs.map(({ name, path }) => [name, parseCsv(readFileSync(path, 'utf8'))]))
}
