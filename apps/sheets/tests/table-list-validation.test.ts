// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Data validation: a drop-down list that names a table's column
// keeps the name when the sheet's rules are written, so that it goes on growing with the table.
import { afterAll, afterEach, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { applyDataValidations } from '../src/renderer/univer-sync/data-validation'
import { editWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { withTable } from './helpers/table-workbook'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

const list = (cells: string, source: string) =>
  `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${cells}"><formula1>${source}</formula1></dataValidation>`
const open = async () => {
  const rules = `<dataValidations count="2">${list('D2:D5', 'Items')}${list('E2:E5', 'Sales[Amount]')}</dataValidations>`
  f = await editWorkbook(
    client,
    withTable(rules, '<definedName name="Items">Sales[Item]</definedName>'),
  )
}
/** The lists of Data in the saved file after another rule of the sheet was edited. */
const lists = async () => {
  f.state.editJournal.dvDirty.add('data')
  const { parts } = await f.saved()
  const xml = parts['xl/worksheets/sheet1.xml']!
  return Array.from(xml.matchAll(/<(?:formula1|xm:f)>(.*?)</g), ([, formula]) => formula)
}
const inGrid = (cell: string) => f.worksheet.getRange(cell).getDataValidation()!.rule.formula1

it('a list that names a table column is written back by its name', async () => {
  await open()
  expect(inGrid('D3')).toBe("='Data'!$A$2:$A$10")
  expect(await lists()).toEqual(['Items', 'Sales[Amount]'])
})

it('it keeps the name when rows and columns before the table moved it', async () => {
  await open()
  f.worksheet.insertRowsBefore(0, 2)
  f.worksheet.insertColumnsBefore(0, 1)
  expect(inGrid('E5')).toBe("='Data'!$B$4:$B$12")
  expect(await lists()).toEqual(['Items', 'Sales[Amount]'])
})

it('rules read after the table moved show its cells where they are now', async () => {
  await open()
  const rule = f.worksheet.getRange('D3').getDataValidation()!.rule
  f.worksheet.insertRowsBefore(0, 2)
  await f.runtime.univerAPI.executeCommand('data-validation.mutation.removeRule', {
    unitId: f.workbook.getId(),
    subUnitId: 'data',
    ruleId: rule.uid,
  })
  f.state.appliedDvSheets.delete('data')
  applyDataValidations(f.runtime, f.state, 'data', [
    {
      ranges: [{ startRow: 1, endRow: 4, startColumn: 3, endColumn: 3 }],
      ruleType: 'list',
      formulas: ['Items'],
      allowBlank: true,
      suppressDropdown: false,
      showInputMessage: false,
      showErrorMessage: true,
    },
  ])
  expect(inGrid('D5')).toBe("='Data'!$A$4:$A$12")
})

it('a list changed to other cells, or whose name is gone, is written as its cells', async () => {
  await open()
  const { rule } = f.worksheet.getRange('E3').getDataValidation()!
  await f.command('data-validation.mutation.updateRule', {
    ruleId: rule.uid,
    payload: { type: 0, payload: { ...rule, formula1: '=$C$2:$C$4' } },
  })
  f.workbook.deleteDefinedName('Items')
  f.state.editJournal.definedNames.dirty = true
  expect(await lists()).toEqual(['$C$2:$C$4', "'Data'!$A$2:$A$10"])
})
