// SPDX-License-Identifier: Apache-2.0
/**
 * A `setDataValidation` rule as the Univer rule model (docs/spec/sheets-agent.md, Data
 * validation): the editor installs it in the grid and the CLI hands it to the gateway, whose
 * save writes that model as `<dataValidation>` (xlsx-dv.ts), so the two write the same file.
 */
import type { DvRule } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'

/** Univer's DataValidationErrorStyle: INFO 0, STOP 1, WARNING 2 */
export const DV_ERROR_STYLES = { information: 0, stop: 1, warning: 2 } as const

/**
 * `date1904`: the workbook counts dates from 1904, so its dates go in as that system's
 * serials; the grid compares them with the cells and the save writes them as they are. Else
 * ISO text, which Univer and the save both read as the 1900 system.
 */
export function dvRuleModel(rule: DvRule, date1904 = false): Record<string, unknown> {
  const model = { ...criteria(rule), ...options(rule) }
  if (date1904 && model.type === 'date')
    for (const key of ['formula1', 'formula2'] as const)
      if (typeof model[key] === 'string') model[key] = serial1904(model[key])
  return model
}

const DAY_MS = 86_400_000

function serial1904(iso: string): string {
  const days = (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1904, 0, 1)) / DAY_MS
  // the 1904 system has no serial before 1904: such a date stays text, as before
  return days >= 0 ? String(days) : iso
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
    errorStyle: DV_ERROR_STYLES[rule.errorStyle ?? 'stop'],
    ...(rule.errorTitle !== undefined ? { errorTitle: rule.errorTitle } : {}),
    ...(rule.errorMessage !== undefined ? { error: rule.errorMessage } : {}),
  }
}
