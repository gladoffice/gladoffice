// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import { initialSnapshot } from '../src/renderer/app-constants'
import { loadSheetsStrings } from '../src/renderer/i18n/strings'

it('new workbooks use a localized sheet name and keep user renames', async () => {
  await loadSheetsStrings('fr')
  const adapter = new InMemoryWorkbookAdapter(initialSnapshot('fr'))
  expect(adapter.getSnapshot().sheets[0]!.name).toBe('Feuil1')
  const plan = adapter.plan({
    dslVersion: 1,
    transactionId: 'rename',
    baseRevision: 0,
    summary: 'Rename sheet',
    operations: [{ op: 'rename_sheet', sheetId: 'sheet-1', name: 'Sales' }],
  })
  adapter.apply(plan)
  await loadSheetsStrings('de')
  expect(initialSnapshot('de').sheets[0]!.name).toBe('Tabelle1')
  expect(adapter.getSnapshot().sheets[0]!.name).toBe('Sales')
})
