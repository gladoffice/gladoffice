// SPDX-License-Identifier: Apache-2.0
// Every conditional format of the grid passes here, from a file, a dialog, a paste, a fill, the
// format painter, Undo or cells that moved, and leaves with its formula written for the cell the
// grid counts from (docs/spec/editors/spreadsheet.md, Formats of several ranges).
import {
  ConditionalFormattingRuleModel,
  type IConditionFormattingRule,
} from '@univerjs/preset-sheets-conditional-formatting'
import { FormulaRefRangeService } from '@univerjs/sheets-formula'
import { formatInGrid } from '@gladoffice/xlsx-gateway/glad/format-origin'
import { ownCell } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { UniverRuntime } from './univer-state'

export function installFormatRules({ univer }: UniverRuntime): void {
  const injector = univer.__getInjector()
  const rules = injector.get(ConditionalFormattingRuleModel)
  const { addRule, setRule } = rules
  rules.addRule = (unitId, sheetId, rule) =>
    addRule.call(rules, unitId, sheetId, formatInGrid(rule))
  rules.setRule = (unitId, sheetId, rule, cfId) => {
    const old = rules.getRule(unitId, sheetId, cfId)
    setRule.call(rules, unitId, sheetId, formatInGrid(rule, old), cfId)
  }

  const mover = injector.get(FormulaRefRangeService)
  const { registerRangeFormula } = mover
  mover.registerRangeFormula = (unitId, sheetId, ranges, formulas, change) =>
    registerRangeFormula.call(mover, unitId, sheetId, ranges, formulas, (parts) => {
      const mutations = change(parts)
      for (const { params } of mutations.redos) {
        // a copy of the old rule with the formula for the first of the new cells
        const moved = (params as { rule?: IConditionFormattingRule } | undefined)?.rule
        if (moved?.rule && 'origin' in moved.rule)
          moved.rule.origin = ownCell('validation', moved.ranges)
      }
      return mutations
    })
}
