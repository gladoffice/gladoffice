// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// spreadsheet.md, CSV delimiter and CSV decimal separator
import { expect, it } from 'vitest'
import CsvDelimiterDialog from '../src/chrome/dialogs/CsvDelimiterDialog.svelte'
import { click, mountChromePart } from './chrome-harness'

it('Reopen as… starts at the tab’s delimiter and decimal', () => {
  const reopen = mountChromePart(
    CsvDelimiterDialog,
    { reopen: true },
    { snapshot: { csvDelimiter: ';', csvDecimal: ',' } },
  )
  try {
    click(reopen.target.querySelector('.gladoffice-dialog-primary')!)
    expect(reopen.commands).toEqual(['csv-reopen:;:,'])
  } finally {
    reopen.destroy()
  }
  // From Text/CSV starts at Automatic whatever the tab opened with
  const fresh = mountChromePart(
    CsvDelimiterDialog,
    { reopen: false },
    { snapshot: { csvDelimiter: ';', csvDecimal: ',' } },
  )
  try {
    click(fresh.target.querySelector('.gladoffice-dialog-primary')!)
    expect(fresh.commands).toEqual(['import-csv::'])
  } finally {
    fresh.destroy()
  }
})
