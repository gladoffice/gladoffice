// SPDX-License-Identifier: Apache-2.0
// gladsheetToXlsx: .gladsheet entries to a valid xlsx (the strict reader, then the package).
import { filesToWorkbook } from './files'
import { buildXlsx } from './write-xlsx'
import type { GladsheetFiles } from './index'

/** Decode .gladsheet entries; throws GladsheetError with the entry and line on a refusal. */
export const gladsheetToXlsx = (files: GladsheetFiles): Uint8Array =>
  buildXlsx(filesToWorkbook(files).wb)
