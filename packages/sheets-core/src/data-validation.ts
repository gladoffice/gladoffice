// SPDX-License-Identifier: Apache-2.0
/**
 * A `setDataValidation` rule as the Univer rule model (docs/spec/sheets-agent.md, Data
 * validation): the editor installs it in the grid and the CLI hands it to the gateway, whose
 * save writes that model as `<dataValidation>` (xlsx-dv.ts), so the two write the same file.
 */
import type { DvRule } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'

/** Univer's DataValidationErrorStyle: INFO 0, STOP 1, WARNING 2 */
const ERROR_STYLES = { information: 0, stop: 1, warning: 2 } as const

export function dvRuleModel(rule: DvRule): Record<string, unknown> {
  return { ...criteria(rule), ...options(rule) }
}

function criteria(rule: DvRule): Record<string, unknown> {
  switch (rule.kind) {
    case 'list':
      return {
        type: 'list',
        formula1: rule.values.join(','),
        showDropDown: rule.showDropdown ?? true,
      }
    case 'listRef':
      return { type: 'list', formula1: `=${rule.range}`, showDropDown: rule.showDropdown ?? true }
    case 'numberBetween':
      return {
        type: 'decimal',
        operator: 'between',
        formula1: String(rule.min),
        formula2: String(rule.max),
      }
    case 'dateBetween':
      return { type: 'date', operator: 'between', formula1: rule.start, formula2: rule.end }
    case 'number':
    case 'date':
    case 'textLength':
      return {
        type: rule.kind === 'number' ? (rule.integer ? 'whole' : 'decimal') : rule.kind,
        operator: rule.operator,
        formula1: String(rule.value),
        ...(rule.value2 === undefined ? {} : { formula2: String(rule.value2) }),
      }
    case 'checkbox':
      return { type: 'checkbox' }
    case 'formula':
      return { type: 'custom', formula1: rule.formula }
    case 'any':
      return { type: 'any' }
  }
}

function options(rule: DvRule): Record<string, unknown> {
  const input = rule.inputTitle !== undefined || rule.inputMessage !== undefined
  return {
    allowBlank: rule.ignoreBlank ?? true,
    showErrorMessage: true,
    ...(input ? { showInputMessage: true } : {}),
    ...(rule.inputTitle !== undefined ? { promptTitle: rule.inputTitle } : {}),
    ...(rule.inputMessage !== undefined ? { prompt: rule.inputMessage } : {}),
    // set even for Stop, the default: Univer refuses a wrong entry only when it is set
    errorStyle: ERROR_STYLES[rule.errorStyle ?? 'stop'],
    ...(rule.errorTitle !== undefined ? { errorTitle: rule.errorTitle } : {}),
    ...(rule.errorMessage !== undefined ? { error: rule.errorMessage } : {}),
  }
}
