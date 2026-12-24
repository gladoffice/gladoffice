// SPDX-License-Identifier: Apache-2.0
// Setup of the tests that save workbooks (vitest.config.ts here and in apps/sheets):
// every worksheet and pivot table a save writes must have its elements in the schema's order, once each, as
// Excel repairs or refuses any other. A test that writes one in the wrong place fails.
import JSZip from 'jszip'
import { vi } from 'vitest'
import type * as Gateway from '../src/gateway/xlsx-gateway'
import { SHEET_CHILDREN, sheetChildren } from '../src/glad/sheet-children'

/// CT_pivotTableDefinition, ECMA-376 Part 1, 18.10.1.73
const PIVOT_CHILDREN = (
  'location pivotFields rowFields rowItems colFields colItems pageFields dataFields formats ' +
  'conditionalFormats chartFormats pivotHierarchies pivotTableStyleInfo filters ' +
  'rowHierarchiesUsage colHierarchiesUsage extLst'
).split(' ')

function assertOrder(path: string, xml: string): void {
  const folder = /^xl\/(worksheets|pivotTables)\/[^/]+\.xml$/.exec(path)?.[1]
  if (folder === undefined) return
  const order = folder === 'worksheets' ? SHEET_CHILDREN : PIVOT_CHILDREN
  let last = -1
  for (const { name } of sheetChildren(xml)) {
    const rank = order.indexOf(name)
    if (rank < 0) continue
    if (rank < last || (rank === last && name !== 'conditionalFormatting'))
      throw new Error(`${path}: <${name}> stands after <${order[last]}>`)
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
