// SPDX-License-Identifier: Apache-2.0
import { DataValidationType, ICommandService, type IDataValidationRule } from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import {
  AddSheetDataValidationCommand,
  UpdateSheetDataValidationSettingCommand,
} from '@univerjs/sheets-data-validation'
import { serial1904 } from '@gladoffice/sheets-core/data-validation'
import type { UniverRuntime } from './univer-state'

const STORING = new Set([
  AddSheetDataValidationCommand.id,
  UpdateSheetDataValidationSettingCommand.id,
])

/**
 * Univer stores a date rule's dates as text it reads in the 1900 system, a serial too. In a
 * 1904-dated workbook a typed date is stored as that system's serial and a serial stays as it
 * is (docs/spec/sheets-agent.md, Data validation): the grid's cells and the file hold these.
 */
export function installValidationDates(
  runtime: UniverRuntime,
  date1904: () => boolean,
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  let patched = false
  // Univer makes its validators with the first workbook, after the editor's own set-up
  return injector.get(ICommandService).beforeCommandExecuted(({ id }) => {
    if (patched || !STORING.has(id)) return
    const validator = injector
      .get(DataValidatorRegistryService)
      .getValidatorItem(DataValidationType.DATE)
    if (!validator) return
    patched = true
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
  })
}
