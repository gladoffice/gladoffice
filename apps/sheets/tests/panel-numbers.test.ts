// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet-screen.md, Numbers typed in the grid library's panels: Univer's own
// fields and panels, typed into key by key.
import { act, createElement, useState, type ComponentType, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { NEVER } from 'rxjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  ICommandService,
  InterceptorEffectEnum,
  LocaleService,
  type Ctor,
  type Dependency,
  type ICommand,
  type Injector,
} from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { InputNumber } from '@univerjs/design'
import { UniverSheetsDataValidationUIPlugin } from '@univerjs/preset-sheets-data-validation'
import { UniverSheetsFilterUIPlugin } from '@univerjs/preset-sheets-filter'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { ComponentManager, IUIPartsService, RediContext, UIPartsService } from '@univerjs/ui'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import { recordFilterChange } from '../src/renderer/edit-journal'
import { installPanelNumbers } from '../src/renderer/panel-numbers'
import { installValidationDates } from '../src/renderer/validation-dates'
import { applySheetFilter, collectFilterStates } from '../src/renderer/univer-sync/filters'
import type { WorkbookRangeResult } from '../src/shared/desktop-api'
import { parityWorkbook } from './parity-workbook'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

// the panels' packages draw their icons as they load
vi.hoisted(() => (globalThis.Path2D ??= class {} as never))

const OPEN = 'data-validation.operation.open-validation-panel'
const ends: (() => void)[] = []
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  useRegionFormats('DE')
})
afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
  useRegionFormats(undefined)
  vi.unstubAllGlobals()
})

function show(injector: Injector, content: ReactNode) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  act(() =>
    root.render(createElement(RediContext.Provider, { value: { injector } as never }, content)),
  )
  ends.push(() => (act(() => root.unmount()), host.remove()))
  const inputs = () => [...host.querySelectorAll('input')]
  return {
    host,
    shown: () => inputs().map((input) => input.value),
    /** The text selected, then each key in turn: the next is added to what the field shows. */
    type(text: string, index = 0) {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      const put = (value: string) =>
        act(() => {
          const input = inputs()[index]!
          set.call(input, value)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
      put(text[0]!)
      for (const key of text.slice(1)) put(inputs()[index]!.value + key)
    },
    leave: (index = 0) =>
      act(() => {
        inputs()[index]!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      }),
  }
}

/** A Univer UI plugin's parts, without starting it. */
function parts(plugin: { prototype: { onStarting(): void } }): Ctor<unknown>[] {
  const found: Dependency[] = []
  plugin.prototype.onStarting.call({
    _config: {},
    _injector: { add: (part: Dependency) => found.push(part) },
    _commandService: { registerCommand() {} },
  } as never)
  return found.map(([part]) => part as unknown as Ctor<unknown>)
}

function validationBook(date1904 = false) {
  const { runtime, dispose } = parityWorkbook({}, true, { validation: true })
  ends.push(dispose)
  const injector = runtime.univer.__getInjector()
  injector.add([ComponentManager])
  injector.createInstance(parts(UniverSheetsDataValidationUIPlugin as never).at(-1)!)
  return { runtime, injector, date1904: () => date1904 }
}

it("a number field reads what is typed as a cell does and shows the Region's decimal", () => {
  const { injector, date1904 } = validationBook()
  installPanelNumbers(injector, date1904)
  let stored: number | null = 1.5
  // as the conditional formats' panel holds it
  function Field() {
    const [value, setValue] = useState(1.5)
    const onChange = (next: number | null) => setValue((stored = next || 0))
    // the limits its fields of plain numbers have
    const [min, max] = [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]
    return createElement(InputNumber, { min, max, value, onChange })
  }
  const { shown, type, leave } = show(injector, createElement(Field))
  expect(shown()).toEqual(['1,5'])
  for (const [text, number] of [
    ['2,5', 2.5],
    ['1.234,5', 1234.5],
    ['1234,56', 1234.56],
    ['12,5 %', 0.125],
    ['24.12.2026', 46380],
    ['2,5 kg', 2.5],
    ['-3,5', -3.5],
    ['0,0000001', 1e-7],
  ] as const) {
    type(text)
    expect([text, stored, shown()]).toEqual([text, number, [text]])
  }
  type('0,250')
  leave()
  expect(shown()).toEqual(['0,25'])
  useRegionFormats('US')
  type('1,234.5')
  expect(stored).toBe(1234.5)
})

it('a field that counts in per cent takes a percent sign as its unit', () => {
  const { injector, date1904 } = validationBook()
  installPanelNumbers(injector, date1904)
  // a data bar's limit, the top ten's number, an icon set's limit
  for (const limits of [{ min: 0, max: 100 }, { min: 1, max: 1000 }, {}]) {
    let stored: number | null = null
    const onChange = (next: number | null) => (stored = next)
    const { type } = show(injector, createElement(InputNumber, { ...limits, onChange }))
    for (const [text, number] of [
      ['50%', 50],
      ['12,5 %', 12.5],
      ['10', 10],
    ] as const) {
      type(text)
      expect([limits, text, stored]).toEqual([limits, text, number])
    }
  }
})

it('Data Validation takes a decimal comma and keeps the plain number', async () => {
  const { runtime, injector, date1904 } = validationBook()
  installValidationDates(runtime, date1904)
  const commands = injector.get(ICommandService)
  commands.registerCommand({ id: OPEN, type: 1, handler: () => true } as ICommand)
  commands.syncExecuteCommand(OPEN, {})
  const locale = injector.get(LocaleService)
  locale.load({
    [locale.getCurrentLocale()]: {
      'sheets-data-validation': {
        ruleName: { equal: 'equals {FORMULA1}' },
        errorMsg: { equal: 'must equal {FORMULA1}' },
      },
    },
  } as never)
  const registry = injector.get(DataValidatorRegistryService)
  const decimal = registry.getValidatorItem('decimal')!
  const ranges = [{ startRow: 0, startColumn: 0 }]
  const rule = { type: 'decimal', operator: 'equal', formula1: '2.5', ranges } as never
  expect(decimal.generateRuleName(rule)).toContain('equals 2,5')
  // at a refused cell
  expect(decimal.getRuleFinalError(rule, { row: 0, col: 0 } as never)).toBe('must equal 2,5')
  // the panel's own opening loads the reader
  const loaded = () => injector.get(ComponentManager).get('gladoffice-typed-value')
  await vi.waitFor(() => expect(loaded()).toBeTruthy())

  const field = (type: string, opened: Record<string, string>) => {
    const Field = injector
      .get(ComponentManager)
      .get(registry.getValidatorItem(type)!.formulaInput!) as ComponentType<Record<string, unknown>>
    let rule = opened
    function Detail() {
      const [value, setValue] = useState(opened)
      const onChange = (next: object) => setValue((rule = { ...value, ...next }))
      return createElement(Field, { isTwoFormula: true, value, onChange })
    }
    return { ...show(injector, createElement(Detail)), rule: () => rule }
  }
  const numbers = field('decimal', { formula1: '100', formula2: '200.25' })
  expect(numbers.shown()).toEqual(['100', '200,25'])
  numbers.type('2,50')
  expect(numbers.shown()).toEqual(['2,50', '200,25'])
  expect(numbers.rule()).toEqual({ formula1: '2.5', formula2: '200.25' })
  expect(decimal.validatorFormula(numbers.rule() as never, '', '').success).toBe(true)
  numbers.type('=A1*1.5', 1)
  expect(numbers.rule()).toEqual({ formula1: '2.5', formula2: '=A1*1.5' })
  const dates = field('date', { formula1: '2026-01-01', formula2: '2026-12-31' })
  dates.type('3.4.2026')
  expect(dates.shown()).toEqual(['3.4.2026', '2026-12-31'])
  expect(dates.rule()).toEqual({ formula1: '46115', formula2: '2026-12-31' })
})

it('a filter condition with a decimal comma hides the smaller numbers only', async () => {
  const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsFilterPlugin))
  ends.push(() => f.dispose())
  const sheet = f.sheet()
  sheet.getRange('A1:A5').setValues([['Preis'], [1.5], [2.5], [3.5], [30]])
  const filter = sheet.getRange('A1:A5').createFilter()!
  const injector = f.runtime.univer.__getInjector()
  injector.add([ComponentManager])
  injector.add([DataValidatorRegistryService])
  injector.add([IUIPartsService, { useClass: UIPartsService }])
  const ui = parts(UniverSheetsFilterUIPlugin as never)
  let Panel: ComponentType | undefined
  for (const part of ui)
    if ('_initUI' in part.prototype)
      part.prototype._initUI.call({
        disposeWithMe() {},
        _componentManager: { register: (_key: string, own: ComponentType) => (Panel ??= own) },
        _contextService: { subscribeContextValue$: () => NEVER },
        _sheetsFilterService: { errorMsg$: NEVER },
      })
  const Service = ui.find((part) => 'setupCol' in part.prototype)!
  injector.add([Service] as never)
  installPanelNumbers(injector, () => false)
  const panel = injector.get(Service) as {
    setupCol(model: unknown, col: number): void
    changeFilterBy(by: number): void
    filterByModel: {
      filterConditionFormParams: { val1: string }
      conditionItem: { operator: string }
      rawFilterItems: { title: string }[]
      onPrimaryConditionChange(operator: string): void
      apply(): Promise<boolean>
    }
  }
  const open = () => {
    panel.setupCol((filter as unknown as { _filterModel: unknown })._filterModel, 0)
    panel.changeFilterBy(2)
    return show(injector, createElement(Panel!))
  }
  const { type, shown } = open()
  act(() => panel.filterByModel.onPrimaryConditionChange('greaterThan'))
  type('2,5')
  expect(shown().at(-1)).toBe('2,5')
  await act(() => panel.filterByModel.apply())
  await settle()
  expect(filter.getFilteredOutRows()).toEqual([1, 2])
  recordFilterChange(f.state.editJournal, sheet.getSheetId())
  expect(collectFilterStates(f.runtime, f.state)[0]!.filter!.columns).toEqual([
    { colId: 0, customs: { filters: [{ val: '2.5', operator: 'greaterThan' }] } },
  ])
  const again = open()
  expect(again.shown().at(-1)).toBe('2,5')
  // a condition on texts keeps its text
  act(() => panel.filterByModel.onPrimaryConditionChange('contains'))
  again.type('2,5')
  expect(panel.filterByModel.filterConditionFormParams.val1).toBe('2,5')

  // a saved equality names no operator: a number's comes back as the condition on numbers
  for (const [val, operator, hidden] of [
    ['2.5', 'equal', [1, 3, 4]],
    ['Rest', 'equals', [1, 2, 3, 4]],
  ] as const) {
    const customFilters = { customFilters: [{ val }] as [{ val: string }] }
    filter.setColumnFilterCriteria(0, { colId: 0, customFilters })
    expect([filter.getFilteredOutRows(), open().shown().at(-1)]).toEqual([
      hidden,
      val.replace('.', ','),
    ])
    expect(panel.filterByModel.conditionItem.operator).toBe(operator)
  }

  // the list of values has the numbers by size, whatever the Region makes of their text
  injector.get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    priority: 100,
    effect: InterceptorEffectEnum.Value,
    handler: (cell, _at, next) =>
      next(cell && { ...cell, v: String(cell.v ?? '').replace('.', ',') }),
  })
  sheet.getRange('A2:A5').setValues([[30], [1.5], ['Rest'], [2.5]])
  panel.changeFilterBy(0)
  await vi.waitFor(() =>
    expect(panel.filterByModel.rawFilterItems.map(({ title }) => title)).toEqual([
      '1,5',
      '2,5',
      '30',
      'Rest',
    ]),
  )
})

it("the rule list writes a rule's number as the Region does", () => {
  const { injector, date1904 } = validationBook()
  installPanelNumbers(injector, date1904)
  const locale = injector.get(LocaleService)
  const describe = 'sheets-conditional-formatting-ui.preview.describe'
  locale.load({
    [locale.getCurrentLocale()]: {
      'sheets-conditional-formatting-ui': {
        preview: { describe: { between: '{0} … {1}', containsText: 'has {0}', equal: 'is {0}' } },
      },
    },
  } as never)
  expect(locale.t(`${describe}.between`, '2.5', '30')).toBe('2,5 … 30')
  expect(locale.t(`${describe}.containsText`, '2.5')).toBe('has 2.5')
  // one key for both: a number's rule and a text's
  expect(locale.t(`${describe}.equal`, 2.5 as never)).toBe('is 2,5')
  expect(locale.t(`${describe}.equal`, '2.5')).toBe('is 2.5')
})

it('a filter read from a file compares sizes with its number and keeps every other text as written', () => {
  const f = ribbonOpsFixture(true, (univer) => univer.registerPlugin(UniverSheetsFilterPlugin))
  ends.push(() => f.dispose())
  const sheet = f.sheet()
  const read = (val: string, operator?: 'greaterThan' | 'equal' | 'notEqual') => {
    f.state.appliedFilterSheets.clear()
    applySheetFilter(f.runtime, sheet, f.state, sheet.getSheetId(), {
      autoFilter: { startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 },
      autoFilterColumns: [{ colId: 0, customs: { filters: [{ val, operator }] } }],
    } as unknown as WorkbookRangeResult)
    recordFilterChange(f.state.editJournal, sheet.getSheetId())
    // any change of a filter compares every row again
    expect(() => sheet.getFilter()!.getFilteredOutRows()).not.toThrow()
    const model = sheet.getFilter()!.getColumnFilterCriteria(0)!.customFilters!.customFilters[0].val
    const saved = collectFilterStates(f.runtime, f.state)[0]!.filter!.columns[0]!.customs!
      .filters[0]
    return [model, saved!.val]
  }
  // 1.234 is the file's plain number, not Germany's 1234; 3.5 is one too, not 3 May
  for (const [text, number] of [
    ['2,5', 2.5],
    ['0,0', 0],
    ['1.234,5', 1234.5],
    ['1.234', '1.234'],
    ['3.5', '3.5'],
    ['1-2-2020', '1-2-2020'],
    ['24.12.2026', '24.12.2026'],
    ['50%', '50%'],
  ] as const) {
    expect(read(text, 'greaterThan')[0]).toBe(number)
    for (const operator of [undefined, 'equal', 'notEqual'] as const)
      expect([text, operator, ...read(text, operator)]).toEqual([text, operator, text, text])
  }
})
