// SPDX-License-Identifier: Apache-2.0
// The Data Validation panel keeps Excel's lengths, as the assistant's op does
// (docs/spec/sheets-agent.md, Data validation): Excel repairs a longer rule away on open.
// Loaded with the panel (validation-dates.ts).
import { createElement, Fragment, type ComponentType } from 'react'
import {
  DataValidationType,
  ICommandService,
  isFormulaString,
  type IDataValidationRuleOptions,
  type Injector,
} from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { UpdateSheetDataValidationOptionsCommand } from '@univerjs/sheets-data-validation'
import { ComponentManager } from '@univerjs/ui'
import { DV_TEXT_MAX } from '@gladoffice/sheets-core/data-validation'
import { DV_LIST_MAX, isListChoice, typedChoices } from '@gladoffice/xlsx-gateway/glad/dv-list'
import { t } from './i18n/locale'

const TEXTS = Object.entries(DV_TEXT_MAX) as [keyof typeof DV_TEXT_MAX, number][]

interface OptionsProps {
  value: IDataValidationRuleOptions
}

export function installValidationLimits(injector: Injector): void {
  const registry = injector.get(DataValidatorRegistryService)
  const components = injector.get(ComponentManager)

  const list = registry.getValidatorItem(DataValidationType.LIST)
  if (list) {
    const check = list.validatorFormula.bind(list)
    // a rule that fails here is not stored, and Done says why
    list.validatorFormula = (rule, unitId, subUnitId) => {
      const { formula1 = '' } = rule
      const choices = typedChoices(formula1)
      if (choices && !choices.every(isListChoice))
        return { success: false, formula1: t('appDvListChoice') }
      // as text, so that a list without choices is blank to Univer, whose JSON never is
      const text = choices?.join(',') ?? formula1
      // Univer finds the cell A3 in the choice XA3: choices meet no range
      const ranges = isFormulaString(text) ? rule.ranges : []
      return isFormulaString(text) || text.length <= DV_LIST_MAX
        ? check({ ...rule, formula1: text, ranges }, unitId, subUnitId)
        : { success: false, formula1: t('appDvListTooLong', { max: DV_LIST_MAX }) }
    }
  }

  // the panel's list of types; Excel has no list of several choices for a cell
  const byScope = registry.getValidatorsByScope.bind(registry)
  registry.getValidatorsByScope = (scope) =>
    byScope(scope)?.filter(({ id }) => id !== DataValidationType.LIST_MULTIPLE)

  injector.get(ICommandService).beforeCommandExecuted(({ id, params }) => {
    if (id !== UpdateSheetDataValidationOptionsCommand.id) return
    const { options } = params as { options: IDataValidationRuleOptions }
    for (const [key, max] of TEXTS) if (options[key]) options[key] = options[key].slice(0, max)
  })

  for (const type of Object.values(DataValidationType)) {
    const validator = registry.getValidatorItem(type)
    if (!validator) continue
    const Own = validator.optionsInput && components.get(validator.optionsInput)
    const key = `gladoffice-validation-options-${type}`
    validator.optionsInput = key
    components.register(key, (props: OptionsProps) =>
      createElement(
        Fragment,
        null,
        Own && createElement(Own as ComponentType<OptionsProps>, props),
        (props.value.error?.length ?? 0) > DV_TEXT_MAX.error &&
          createElement(
            'div',
            { role: 'alert', className: 'univer-mb-3 univer-text-xs univer-text-red-500' },
            t('appDvMessageTooLong', { max: DV_TEXT_MAX.error }),
          ),
      ),
    )
  }
}
