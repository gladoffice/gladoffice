// SPDX-License-Identifier: Apache-2.0
import { readLocalPref } from '@gladoffice/platform/local-pref'
import { withBeat } from '@gladoffice/platform/with-beat'
import type { SheetsChrome } from './store.svelte'
import type { DelimitedFormat } from '../renderer/csv-export'

export const DELIMITED_SAVE_NO_WARNING = 'gladoffice.sheets.delimitedSaveNoWarning'

/** The preference means keep the text format, for CSV, TSV and JSON alike. */
export async function chooseDelimitedSave(
  chrome: SheetsChrome,
  format: DelimitedFormat | 'json',
  onProgress?: () => void,
): Promise<'keep' | 'xlsx' | 'cancel'> {
  if (readLocalPref(DELIMITED_SAVE_NO_WARNING) === '1') return 'keep'
  // loaded by the save itself, which says why when it cannot be; its host would only close
  await import('./dialogs/DelimitedSaveDialog.svelte')
  return withBeat(
    onProgress,
    () => new Promise((resolve) => chrome.openDialog({ kind: 'delimited-save', format, resolve })),
  )
}
