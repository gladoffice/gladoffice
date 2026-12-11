// SPDX-License-Identifier: Apache-2.0
import { readLocalPref } from '@gladoffice/platform/local-pref'
import type { SheetsChrome } from './store.svelte'
import type { DelimitedFormat } from '../renderer/csv-export'

export const DELIMITED_SAVE_NO_WARNING = 'gladoffice.sheets.delimitedSaveNoWarning'

/** The preference means keep the text format, for CSV, TSV and JSON alike. */
export function chooseDelimitedSave(
  chrome: SheetsChrome,
  format: DelimitedFormat | 'json',
): Promise<'keep' | 'xlsx' | 'cancel'> {
  if (readLocalPref(DELIMITED_SAVE_NO_WARNING) === '1') return Promise.resolve('keep')
  return new Promise((resolve) => chrome.openDialog({ kind: 'delimited-save', format, resolve }))
}
