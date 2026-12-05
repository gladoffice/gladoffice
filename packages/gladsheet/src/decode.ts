// SPDX-License-Identifier: Apache-2.0
// gladsheetToXlsx: .gladsheet entries to a valid xlsx (the strict reader, then the package).
import { filesToWorkbook } from './files'
import { partsWithInfo } from './info'
import { buildXlsx } from './write-xlsx'
import type { GladsheetFiles } from './index'

/** Decode .gladsheet entries; throws GladsheetError with the entry and line on a refusal. */
export function gladsheetToXlsx(files: GladsheetFiles): Uint8Array {
  const { wb } = filesToWorkbook(files)
  // the metadata in `info` goes back into docProps/core.xml (docs/format/gladsheet.md, Info)
  return buildXlsx({ ...wb, parts: partsWithInfo(wb.parts, wb.binary, wb.info) })
}
