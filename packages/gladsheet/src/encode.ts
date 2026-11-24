// SPDX-License-Identifier: Apache-2.0
// xlsxToGladsheet: an Excel package to .gladsheet entries.
import type { GladsheetFiles } from './index'

export interface EncodeOptions {
  /** what the file held before this save: ids carried over, layout marks written */
  previous?: GladsheetFiles
  /** the workbook's name, kept in workbook.json */
  name?: string
  /** a person checked the review issues: the marks of every sheet collapse */
  reviewed?: boolean
  /** write the `cache/<sid>.tsv` sidecar from the xlsx's cached values */
  cache?: boolean
}

export function xlsxToGladsheet(_xlsx: Uint8Array, _options: EncodeOptions = {}): GladsheetFiles {
  throw new Error('not implemented')
}
