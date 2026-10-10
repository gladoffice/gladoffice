// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { IContextService } from '@univerjs/core'
import { RENDER_RAW_FORMULA_KEY } from '@univerjs/preset-sheets-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { applyShowFormulasView, installFormulaViewInterceptor } from '../src/renderer/formula-view'
import { recordSetRangeValues, recordStructuralOp } from '../src/renderer/edit-journal'
import { t } from '../src/renderer/i18n/locale'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
const interceptors: { dispose(): void }[] = []
function boot(formulas = true) {
  const book = parityWorkbook({ 0: { 0: { f: '=2+3' }, 1: { v: 'neighbor' } } }, formulas, {
    numberFormats: true,
  })
  books.push(book)
  book.ribbon.lazyWorkbookRef = book.data.lazyWorkbookRef
  interceptors.push(installFormulaViewInterceptor(book.runtime, book.ribbon.lazyWorkbookRef))
  return book
}
afterEach(() => {
  for (const interceptor of interceptors.splice(0)) interceptor.dispose()
  for (const book of books.splice(0)) book.dispose()
})
function view(xml: string) {
  return new DOMParser().parseFromString(xml, 'application/xml').querySelector('sheetView')
}

describe('Show Formulas action workbook parity', () => {
  it('renders formulas above number formats, preserves raw cells, and saves the view flag', async () => {
    const book = boot()
    await vi.waitFor(() => expect(book.sheet.getRange('A1').getValue()).toBe(5))
    book.sheet.getRange('A1').setNumberFormat('$0.00')
    const before = book.workbook.save().sheets['sheet-1']!.cellData
    handleRibbonCommand(book.ribbon, 'toggle-show-formulas')
    expect(book.sheet.getRange('A1').getDisplayValue()).toBe('=2+3')
    expect(book.sheet.getRange('B1').getDisplayValue()).toBe('neighbor')
    expect(book.workbook.save().sheets['sheet-1']!.cellData).toEqual(before)
    expect(
      book.univer.__getInjector().get(IContextService).getContextValue(RENDER_RAW_FORMULA_KEY),
    ).toBe(true)
    const saved = await book.save()
    expect(view(saved.sheetXml)?.getAttribute('showFormulas')).toBe('1')
    expect(saved.cells.A1?.formula).toBe('=2+3')
    expect(book.sheet.getSheet().getCellRaw(0, 0)?.v).toBe(5)
    handleRibbonCommand(book.ribbon, 'toggle-show-formulas')
    expect(book.sheet.getRange('A1').getDisplayValue()).toBe('$5.00')
    expect(view((await book.save()).sheetXml)?.getAttribute('showFormulas') ?? null).toBeNull()
  })

  it('keeps each sheet preference and does not consume the preceding content Undo', async () => {
    const book = boot()
    const second = book.workbook.insertSheet('Other')
    second.getRange('A1').setValue({ f: '=6+1' })
    book.workbook.setActiveSheet(book.sheet)
    book.sheet.getRange('B1').setValue('edited')
    handleRibbonCommand(book.ribbon, 'toggle-show-formulas')
    book.workbook.setActiveSheet(second)
    applyShowFormulasView(book.runtime, book.state, second.getSheetId())
    await vi.waitFor(() => expect(second.getRange('A1').getDisplayValue()).toBe('7'))
    expect(book.state.showFormulaSheets).toEqual(new Set(['sheet-1']))
    book.workbook.setActiveSheet(book.sheet)
    applyShowFormulasView(book.runtime, book.state, book.sheet.getSheetId())
    expect(book.sheet.getRange('A1').getDisplayValue()).toBe('=2+3')
    await book.univerAPI.undo()
    expect(book.sheet.getRange('B1').getValue()).toBe('neighbor')
    expect(book.state.showFormulaSheets.has('sheet-1')).toBe(true)
    handleRibbonCommand(book.ribbon, 'toggle-show-formulas')
    await vi.waitFor(() => expect(book.sheet.getRange('A1').getDisplayValue()).toBe('5'))
  })

  it.each(['overwrite', 'structural'] as const)(
    'does not resurrect a streamed formula after a %s edit',
    (kind) => {
      const book = boot(false)
      book.sheet.getRange('A2').setValue(42)
      book.state.formulaText.set('sheet-1', new Map([['1:0', '=SUM(C1:C3)']]))
      handleRibbonCommand(book.ribbon, 'toggle-show-formulas')
      expect(book.sheet.getRange('A2').getDisplayValue()).toBe('=SUM(C1:C3)')
      if (kind === 'overwrite') {
        book.sheet.getRange('A2').setValue(8)
        recordSetRangeValues(book.state.editJournal, 'sheet-1', { 1: { 0: { v: 8 } } })
      } else {
        recordStructuralOp(book.state.editJournal, 'sheet-1', {
          kind: 'insert-rows',
          index: 0,
          count: 1,
        })
      }
      expect(book.sheet.getRange('A2').getDisplayValue()).toBe(kind === 'overwrite' ? '8' : '42')
      expect(book.sheet.getSheet().getCellRaw(1, 0)?.f).toBeFalsy()
    },
  )
})

describe('Gridlines action workbook parity', () => {
  it('toggles only the active sheet and preserves content through Undo, Redo, and XLSX view output', async () => {
    const book = boot(false)
    const second = book.workbook.insertSheet('Other')
    book.workbook.setActiveSheet(book.sheet)
    const before = book.workbook.save().sheets['sheet-1']!.cellData
    expect(book.sheet.hasHiddenGridLines()).toBe(false)
    handleRibbonCommand(book.ribbon, 'toggle-gridlines')
    expect(book.sheet.hasHiddenGridLines()).toBe(true)
    expect(second.hasHiddenGridLines()).toBe(false)
    expect(view((await book.save()).sheetXml)?.getAttribute('showGridLines') ?? null).toBe('0')
    await book.univerAPI.undo()
    expect(book.sheet.hasHiddenGridLines()).toBe(false)
    await book.univerAPI.redo()
    expect(book.sheet.hasHiddenGridLines()).toBe(true)
    expect(book.workbook.save().sheets['sheet-1']!.cellData).toEqual(before)
    handleRibbonCommand(book.ribbon, 'toggle-gridlines')
    expect(view((await book.save()).sheetXml)?.getAttribute('showGridLines') ?? null).toBeNull()
    expect(second.hasHiddenGridLines()).toBe(false)
  })
})

describe('Workbook Statistics action parity', () => {
  it('counts real populated cells and formulas across sheets without changing content or history', async () => {
    const book = boot(false)
    book.sheet.getRange('A1:C2').setValues([
      [{ v: 0, f: null }, { v: false }, { v: '' }],
      [{ f: '=1', v: 1 }, { s: { bl: 1 } }, { v: null }],
    ])
    const second = book.workbook.insertSheet('Other')
    second.getRange('A1:B1').setValues([[{ f: '=2' }, { v: 'text' }]])
    const before = book.workbook.save()
    handleRibbonCommand(book.ribbon, 'workbook-statistics')
    expect(book.messages.at(-1)).toBe(
      t('appWorkbookStats', { sheets: 2, cells: '4', formulas: '2', note: '' }),
    )
    expect(book.workbook.save()).toEqual(before)
    await book.univerAPI.undo()
    expect(second.getRange('A1:B1').getValues()).toEqual([[null, null]])
  })

  it('marks partial counts and removes the qualification after streaming finishes', () => {
    const book = boot(false)
    book.state.flags.preloadComplete = false
    handleRibbonCommand(book.ribbon, 'workbook-statistics')
    expect(book.messages.at(-1)).toBe(
      t('appWorkbookStats', {
        sheets: 1,
        cells: '1',
        formulas: '1',
        note: t('appLoadedRegionOnly'),
      }),
    )
    book.state.flags.preloadComplete = true
    handleRibbonCommand(book.ribbon, 'workbook-statistics')
    expect(book.messages.at(-1)).toBe(
      t('appWorkbookStats', { sheets: 1, cells: '1', formulas: '1', note: '' }),
    )
  })
})
