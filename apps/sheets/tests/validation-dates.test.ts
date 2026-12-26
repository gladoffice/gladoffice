// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Data Validation panel's dates in a 1904-dated workbook (docs/spec/sheets-agent.md, Data
// validation): the panel's own commands, then the saved file.
import { afterEach, expect, it, vi } from 'vitest'
import { DataValidationRenderMode } from '@univerjs/core'
import {
  AddSheetDataValidationCommand,
  createDefaultNewRule,
  UpdateSheetDataValidationSettingCommand,
} from '@univerjs/sheets-data-validation'
import { installValidationDates } from '../src/renderer/validation-dates'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const book of books.splice(0)) book.dispose()
})

function boot(date1904: boolean) {
  const book = parityWorkbook({}, true, { validation: true })
  books.push(book)
  installValidationDates(book.runtime, () => date1904)
  const at = { unitId: book.workbook.getId(), subUnitId: book.sheet.getSheetId() }
  return {
    add: (formula1: string, formula2: string) =>
      book.univerAPI.executeCommand(AddSheetDataValidationCommand.id, {
        ...at,
        rule: {
          uid: 'dates',
          type: 'date',
          operator: 'between',
          formula1,
          formula2,
          bizInfo: { showTime: true },
          ranges: [{ startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }],
        },
      }),
    set: (setting: Record<string, unknown>) =>
      book.univerAPI.executeCommand(UpdateSheetDataValidationSettingCommand.id, {
        ...at,
        ruleId: 'dates',
        setting: { type: 'date', ...setting },
      }),
    rule: () => book.sheet.getRange('A1').getDataValidation()!.rule,
    async saved() {
      const { sheetXml } = await book.save()
      const xml = new DOMParser().parseFromString(sheetXml, 'application/xml')
      return ['formula1', 'formula2'].map((name) => xml.querySelector(name)?.textContent)
    },
  }
}

it('a list rule made in the panel looks as the same rule from a file, unless a look is chosen', async () => {
  const book = parityWorkbook({}, true, { validation: true })
  books.push(book)
  installValidationDates(book.runtime, () => false)
  const add = async (row: number, look: object = {}) => {
    const rule = {
      uid: `rule-${row}`,
      type: 'decimal',
      operator: 'equal',
      formula1: '100',
      ranges: [{ startRow: row, endRow: row, startColumn: 0, endColumn: 0 }],
      ...look,
    }
    const at = { unitId: book.workbook.getId(), subUnitId: book.sheet.getSheetId() }
    await book.univerAPI.executeCommand(AddSheetDataValidationCommand.id, { ...at, rule })
    // the panel adds a rule for numbers, whose type is chosen after
    await book.univerAPI.executeCommand(UpdateSheetDataValidationSettingCommand.id, {
      ...at,
      ruleId: rule.uid,
      setting: { type: 'list', formula1: 'Pen,Ink' },
    })
    return book.sheet.getRange(row, 0).getDataValidation()!.rule
  }
  expect(await add(0)).toMatchObject({ type: 'list', renderMode: DataValidationRenderMode.TEXT })
  const chip = { renderMode: DataValidationRenderMode.CUSTOM }
  expect(await add(1, chip)).toMatchObject(chip)
})

it("a date typed in the panel of a 1904-dated workbook is that system's serial", async () => {
  const book = boot(true)
  // 2026-01-01 is 46023 from 1900 and 44561 from 1904
  await book.add('2026-01-01', '2026-12-31 12:00:00')
  expect(await book.saved()).toEqual(['44561', '44925.5'])
  // the serial is what the grid compares with its cells, and what the panel gives back
  const { formula1, formula2 } = book.rule()
  expect([formula1, formula2]).toEqual(['44561', '44925.5'])
  await book.set({ operator: 'notBetween', formula1, formula2 })
  expect(await book.saved()).toEqual(['44561', '44925.5'])
  await book.set({ operator: 'between', formula1: '=B1', formula2: '2026-01-02' })
  expect(await book.saved()).toEqual(['B1', '44562'])
})

it('a date typed in the panel of any other workbook counts from 1900, as before', async () => {
  const book = boot(false)
  await book.add('2026-01-01', '46387')
  expect(await book.saved()).toEqual(['46023', '46387'])
})

it('a new panel rule over dates starts at today and keeps an explicit 100', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 0, 1, 0, 15))
  for (const date1904 of [false, true]) {
    const book = parityWorkbook({}, true, { validation: true })
    books.push(book)
    installValidationDates(book.runtime, () => date1904)
    const { sheet, workbook, univerAPI } = book
    sheet.getRange('A1:B1').setValues([[45000, 5]])
    sheet.getSheet().getCellRaw(0, 0)!.s = { n: { pattern: 'yyyy-mm-dd' } }
    const at = { unitId: workbook.getId(), subUnitId: sheet.getSheetId() }
    const add = async (address: string) => {
      book.select(address)
      const rule = createDefaultNewRule(book.univer.__getInjector())
      await univerAPI.executeCommand(AddSheetDataValidationCommand.id, { ...at, rule })
      return rule
    }
    const today = date1904 ? '44561' : '46023'
    const rule = await add('A1')
    expect(rule.formula1).toBe(today)
    expect((await book.save()).sheetXml).toContain(`<formula1>${today}</formula1>`)
    await univerAPI.executeCommand(UpdateSheetDataValidationSettingCommand.id, {
      ...at,
      ruleId: rule.uid,
      setting: { type: 'decimal', operator: 'equal', formula1: '100' },
    })
    const limit = () => sheet.getRange('A1').getDataValidation()!.rule.formula1
    expect(limit()).toBe('100')
    sheet
      .getRange('A1')
      .setDataValidation(univerAPI.newDataValidation().requireNumberEqualTo(100).build())
    expect(limit()).toBe('100')
    expect((await add('B1')).formula1).toBe('100')
  }
})
