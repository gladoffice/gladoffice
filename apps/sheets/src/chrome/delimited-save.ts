// SPDX-License-Identifier: Apache-2.0
import type { SheetsChrome } from './store.svelte'
import type { DelimitedFormat } from '../renderer/csv-export'

export const DELIMITED_SAVE_NO_WARNING = 'gladoffice-sheets-delimited-save-no-warning'

/** The preference means keep the text format, for both CSV and TSV. */
export function chooseDelimitedSave(
  chrome: SheetsChrome,
  format: DelimitedFormat,
): Promise<'keep' | 'xlsx' | 'cancel'> {
  if (localStorage.getItem(DELIMITED_SAVE_NO_WARNING) === '1') return Promise.resolve('keep')
  return new Promise((resolve) => chrome.openDialog({ kind: 'delimited-save', format, resolve }))
}
