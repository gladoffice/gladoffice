// SPDX-License-Identifier: Apache-2.0
import { createElement, useState, type ComponentType } from 'react'
import {
  DataValidationOperator,
  DataValidationRenderMode,
  DataValidationType,
  ICommandService,
  type IDataValidationRule,
  type IDataValidationRuleBase,
  type Injector,
} from '@univerjs/core'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import {
  AddSheetDataValidationCommand,
  BASE_FORMULA_INPUT_NAME,
  UpdateSheetDataValidationSettingCommand,
} from '@univerjs/sheets-data-validation'
import { ComponentManager } from '@univerjs/ui'
import { serial1904, validationDate } from '@gladoffice/sheets-core/data-validation'
import { DATE_1904_OFFSET } from '@gladoffice/sheets-core/number-format'
import { todaySerial } from './numfmt-dialog'
import { holdDates } from './panel-dates'
import { regionNumber } from './region-typing'
import type { UniverRuntime } from './univer-state'

const STORING = new Set([
  AddSheetDataValidationCommand.id,
  UpdateSheetDataValidationSettingCommand.id,
])
const OPEN_PANEL = 'data-validation.operation.open-validation-panel'
// the panels a number is typed in
const PANELS = /\.open.(?:validation|(?:table-)?filter|conditional\.formatting).panel$/
const DATE_FIELD = 'gladoffice-validation-date-field'

type Limits = { [key in 'formula1' | 'formula2']?: string | undefined }
interface FieldProps {
  value: Limits
  onChange(next: Limits): void
}

const dateValidator = (injector: Injector) =>
  injector.get(DataValidatorRegistryService).getValidatorItem(DataValidationType.DATE)

/**
 * Univer stores a date rule's dates as text it reads in the 1900 system, a serial too. In a
 * 1904-dated workbook a typed date is stored as that system's serial and a serial stays as it
 * is (docs/spec/sheets-agent.md, Data validation): the grid's cells and the file hold these.
 */
function storeSerials(injector: Injector, date1904: () => boolean): boolean {
  const validator = dateValidator(injector)
  if (!validator) return false
  const normalize = validator.normalizeFormula.bind(validator)
  validator.normalizeFormula = (rule: IDataValidationRule, unitId, subUnitId) => {
    const stored = normalize(rule, unitId, subUnitId)
    if (!date1904()) return stored
    const own = (typed: string | undefined, text: string | undefined) =>
      typed && !Number.isNaN(Number(typed)) ? typed : text && serial1904(text)
    return {
      formula1: own(rule.formula1, stored.formula1),
      formula2: own(rule.formula2, stored.formula2),
    }
  }
  return true
}

/**
 * The panel shows those serials as dates, in its list and in a rule's fields. Univer 0.25.1
 * names the date rule's fields by a key it never registers, so without this the panel has none,
 * in any workbook.
 */
function showDates(injector: Injector, date1904: () => boolean): boolean {
  const validator = dateValidator(injector)
  const components = injector.get(ComponentManager)
  // read at each drawing: panel-numbers.ts puts its own in, once loaded
  const fields = () => components.get(BASE_FORMULA_INPUT_NAME) as ComponentType<FieldProps>
  if (!validator || !fields()) return false
  const dates = ({ formula1, formula2 }: Limits): Limits => ({
    formula1: formula1 && validationDate(formula1, date1904()),
    formula2: formula2 && validationDate(formula2, date1904()),
  })
  const name = validator.generateRuleName.bind(validator)
  validator.generateRuleName = (rule) => name({ ...rule, ...dates(rule) } as IDataValidationRule)
  validator.formulaInput = DATE_FIELD
  components.register(DATE_FIELD, ({ value, onChange, ...rest }: FieldProps) => {
    // only a limit the fields opened with shows as its date: one being typed may be a number
    const [opened] = useState(value)
    const shown = { ...value }
    const written = dates(opened)
    for (const key of ['formula1', 'formula2'] as const)
      if (value[key] === opened[key]) shown[key] = written[key]
    return createElement(fields(), {
      ...rest,
      value: shown,
      onChange(next) {
        const typed = { ...next }
        for (const key of ['formula1', 'formula2'] as const)
          if (key in next && next[key] === shown[key]) typed[key] = value[key]
        onChange(typed)
      },
    })
  })
  return true
}

/** A number rule's name in the panel and its message at a refused cell, as the Region writes them. */
function sayDecimals(injector: Injector): boolean {
  const validator = injector
    .get(DataValidatorRegistryService)
    .getValidatorItem(DataValidationType.DECIMAL)
  if (!validator) return false
  const own = <Rule extends IDataValidationRuleBase>(rule: Rule): Rule => ({
    ...rule,
    formula1: regionNumber(rule.formula1),
    formula2: regionNumber(rule.formula2),
  })
  const name = validator.generateRuleName.bind(validator)
  const error = validator.generateRuleErrorMessage.bind(validator)
  validator.generateRuleName = (rule) => name(own(rule))
  validator.generateRuleErrorMessage = (rule, at) => error(own(rule), at)
  return true
}

export function installValidationDates(
  runtime: UniverRuntime,
  date1904: () => boolean,
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  let says = false
  let stores = false
  let shows = false
  let limits: Promise<void> | undefined
  let numbers: Promise<void> | undefined
  // Univer makes its validators with the first workbook, after the editor's own set-up
  return injector.get(ICommandService).beforeCommandExecuted(({ id, params }) => {
    // as a file's rule has it: Univer's own default is a chip, whose click opens the list and
    // gives the typing to its search field. On this very object, which the panel goes on with.
    if (id === AddSheetDataValidationCommand.id) {
      const { rule, subUnitId } = params as { rule: IDataValidationRule; subUnitId: string }
      rule.renderMode ??= DataValidationRenderMode.TEXT
      // createDefaultNewRule uses the selection's range itself. An op supplies its own range.
      if (
        rule.type === DataValidationType.DECIMAL &&
        rule.operator === DataValidationOperator.EQUAL &&
        rule.formula1 === '100' &&
        rule.ranges[0] === injector.get(SheetsSelectionsService).getCurrentSelections()[0]?.range &&
        holdDates(injector, rule.ranges, subUnitId)
      )
        rule.formula1 = String(Math.floor(todaySerial()) - (date1904() ? DATE_1904_OFFSET : 0))
    }
    if (!says) says = sayDecimals(injector)
    if (!stores && STORING.has(id)) stores = storeSerials(injector, date1904)
    if (!PANELS.test(id)) return
    // offline, or the workbook closed meanwhile: the next opening tries again
    numbers ??= import('./panel-numbers')
      .then((m) => m.installPanelNumbers(injector, date1904))
      .catch(() => (numbers = undefined))
    if (id !== OPEN_PANEL) return
    if (!shows) shows = showDates(injector, date1904)
    limits ??= import('./validation-limits')
      .then((m) => m.installValidationLimits(injector))
      .catch(() => (limits = undefined))
  })
}
