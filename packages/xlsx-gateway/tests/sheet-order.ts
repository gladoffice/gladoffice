// SPDX-License-Identifier: Apache-2.0
// Setup of the tests that save workbooks (vitest.config.ts here and in apps/sheets):
// every worksheet a save writes must have its elements in the schema's order, once each, as
// Excel repairs or refuses any other. A test that writes one in the wrong place fails.
import JSZip from 'jszip'
import { vi } from 'vitest'
import type * as Gateway from '../src/gateway/xlsx-gateway'
import { SHEET_CHILDREN, sheetChildren } from '../src/glad/sheet-children'

function assertOrder(path: string, xml: string): void {
  if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) return
  let last = -1
  for (const { name } of sheetChildren(xml)) {
    const rank = SHEET_CHILDREN.indexOf(name)
    if (rank < 0) continue
    if (rank < last || (rank === last && name !== 'conditionalFormatting'))
      throw new Error(`${path}: <${name}> stands after <${SHEET_CHILDREN[last]}>`)
    last = rank
  }
}

vi.mock('../src/gateway/xlsx-gateway', async (importOriginal) => {
  const gateway = await importOriginal<typeof Gateway>()
  return {
    ...gateway,
    planCellEditsToXlsx: async (...args: Parameters<typeof gateway.planCellEditsToXlsx>) => {
      const plan = await gateway.planCellEditsToXlsx(...args)
      for (const [path, xml] of [...plan.replaced, ...plan.added]) assertOrder(path, xml)
      return plan
    },
    applyCellEditsToXlsx: async (...args: Parameters<typeof gateway.applyCellEditsToXlsx>) => {
      const saved = await gateway.applyCellEditsToXlsx(...args)
      const zip = await JSZip.loadAsync(saved.buffer)
      for (const path of saved.touchedEntries)
        assertOrder(path, (await zip.file(path)?.async('text')) ?? '')
      return saved
    },
  }
})
