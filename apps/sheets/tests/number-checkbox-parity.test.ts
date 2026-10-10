// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IDataValidationRule } from '@univerjs/core'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { toUniverDvRule } from '../src/renderer/univer-sync'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
function boot() {
  const book = parityWorkbook(
    {
      0: { 0: { f: '=5/4' }, 1: { v: 'outside', s: { it: 1 } } },
      1: { 0: { v: 1.25 } },
    },
    true,
    { numberFormats: true, validation: true },
  )
  books.push(book)
  book.select('A1:A2')
  return book
}
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

function numberFormatXml(
  saved: Awaited<ReturnType<ReturnType<typeof boot>['save']>>,
  address: string,
) {
  const sheet = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
  const styles = new DOMParser().parseFromString(saved.stylesXml, 'application/xml')
  const xf =
    styles.querySelector('cellXfs')!.children[
      Number(sheet.querySelector(`c[r="${address}"]`)!.getAttribute('s'))
    ]!
  return Number(xf.getAttribute('numFmtId')) < 164
    ? Number(xf.getAttribute('numFmtId'))
    : styles
        .querySelector(`numFmt[numFmtId="${xf.getAttribute('numFmtId')}"]`)
        ?.getAttribute('formatCode')
}

describe('Decimal action workbook parity', () => {
  it.each([
    ['General', 'decimal-inc', '0.000', '1.250', '0.000'],
    ['General', 'decimal-dec', '0.0', '1.3', '0.0'],
    ['0.00%', 'decimal-inc', '0.000%', '125.000%', '0.000%'],
    ['0.00%', 'decimal-dec', '0.0%', '125.0%', '0.0%'],
    ['$#,##0.00', 'decimal-inc', '$#,##0.000', '$1.250', '$#,##0.000'],
    ['$#,##0.00', 'decimal-dec', '$#,##0.0', '$1.3', '$#,##0.0'],
  ])(
    'adjusts %s with %s and preserves formula history and file output',
    async (initial, command, pattern, display, savedPattern) => {
      const book = boot()
      await vi.waitFor(() => expect(book.sheet.getRange('A1').getValue()).toBe(1.25))
      if (initial !== 'General') book.sheet.getRange('A1:A2').setNumberFormat(initial!)
      const before = book.sheet.getRange('A1:A2').getNumberFormats()
      handleRibbonCommand(book.ribbon, command!)
      await vi.waitFor(() =>
        expect(book.sheet.getRange('A1:A2').getNumberFormats()).toEqual([[pattern], [pattern]]),
      )
      expect(book.sheet.getRange('A1').getDisplayValue()).toBe(display)
      expect(book.workbook.save().sheets['sheet-1']!.cellData?.[1]?.[0]?.v).toBe(1.25)
      await book.univerAPI.undo()
      expect(book.sheet.getRange('A1:A2').getNumberFormats()).toEqual(before)
      expect(book.sheet.getRange('A1').getFormula()).toBe('=5/4')
      await book.univerAPI.redo()
      expect(book.sheet.getRange('A1:A2').getNumberFormats()).toEqual([[pattern], [pattern]])
      expect(book.sheet.getRange('A1').getFormula()).toBe('=5/4')
      const saved = await book.save()
      expect(saved.cells.A1?.formula).toBe('=5/4')
      expect(saved.cells.A2?.value).toBe(1.25)
      expect(saved.cells.B1?.value).toBe('outside')
      expect(numberFormatXml(saved, 'A1')).toBe(savedPattern)
      expect(numberFormatXml(saved, 'A2')).toBe(savedPattern)
      expect(book.sheet.getRange('B1').getNumberFormat()).toBe('')
      expect(book.sheet.getRange('B1').getCellStyleData()?.it).toBe(1)
    },
  )
})

describe('Checkbox action workbook parity', () => {
  it('applies only to the selection and restores the whole rule through Undo and Redo', async () => {
    const book = boot()
    await vi.waitFor(() => expect(book.sheet.getRange('A1').getValue()).toBe(1.25))
    handleRibbonCommand(book.ribbon, 'insert-checkbox')
    const rule = book.sheet.getRange('A1').getDataValidation()!.rule
    expect(rule).toMatchObject({
      type: 'checkbox',
      ranges: [{ startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }],
    })
    expect(book.sheet.getRange('B1').getDataValidation()).toBeUndefined()
    expect(book.sheet.getRange('A1').getFormula()).toBe('=5/4')
    expect(book.workbook.save().sheets['sheet-1']!.cellData?.[1]?.[0]?.v).toBe(1.25)
    await book.univerAPI.undo()
    expect(book.sheet.getDataValidations()).toEqual([])
    await book.univerAPI.redo()
    expect(book.sheet.getRange('A1').getDataValidation()!.rule).toEqual(rule)
    expect(book.sheet.getRange('A1').getFormula()).toBe('=5/4')
  })

  it('saves the checkbox list representation and restores it through the existing import mapper', async () => {
    const book = boot()
    handleRibbonCommand(book.ribbon, 'insert-checkbox')
    const saved = await book.save()
    const xml = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
    const dv = xml.querySelector('dataValidation')!
    expect(dv.getAttribute('type')).toBe('list')
    expect(dv.getAttribute('sqref')).toBe('A1:A2')
    expect(dv.querySelector('formula1')?.textContent).toBe('"1,0"')
    expect(saved.cells.A1?.formula).toBe('=5/4')
    expect(saved.cells.A2?.value).toBe(1.25)
    const restored = toUniverDvRule(
      {
        ruleType: dv.getAttribute('type')!,
        ranges: [{ startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }],
        formulas: [dv.querySelector('formula1')!.textContent!],
        allowBlank: dv.getAttribute('allowBlank') === '1',
        suppressDropdown: false,
        showInputMessage: false,
        showErrorMessage: false,
      },
      'saved-checkbox',
    )
    const reopened = boot()
    expect(
      reopened.univerAPI.syncExecuteCommand('data-validation.mutation.addRule', {
        unitId: reopened.workbook.getId(),
        subUnitId: reopened.sheet.getSheetId(),
        rule: restored as unknown as IDataValidationRule,
      }),
    ).toBe(true)
    expect(reopened.sheet.getRange('A2').getDataValidation()!.getCriteriaType()).toBe('checkbox')
    expect(reopened.sheet.getRange('B1').getDataValidation()).toBeUndefined()
  })

  it('restores replaced validation on Undo and preserves neighboring rules in saved output', async () => {
    const book = boot()
    const original = book.univerAPI.newDataValidation().requireNumberBetween(1, 10).build()
    book.sheet.getRange('A1:B2').setDataValidation(original)
    const before = book.sheet.getRange('A1').getDataValidation()!.rule
    handleRibbonCommand(book.ribbon, 'insert-checkbox')
    expect(book.sheet.getRange('A1').getDataValidation()!.getCriteriaType()).toBe('checkbox')
    expect(book.sheet.getRange('B1').getDataValidation()!.getCriteriaType()).toBe('decimal')
    await book.univerAPI.undo()
    expect(book.sheet.getRange('A1').getDataValidation()!.rule).toEqual(before)
    await book.univerAPI.redo()
    const saved = await book.save()
    const xml = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
    const rules = [...xml.querySelectorAll('dataValidation')]
    expect(rules).toHaveLength(2)
    expect(
      rules.find((rule) => rule.getAttribute('type') === 'decimal')?.getAttribute('sqref'),
    ).toBe('B1:B2')
    expect(rules.find((rule) => rule.getAttribute('type') === 'list')?.getAttribute('sqref')).toBe(
      'A1:A2',
    )
  })
})
