// SPDX-License-Identifier: Apache-2.0
// Every conditional format of the grid passes here, from a file, a dialog, a paste, a fill, the
// format painter, Undo or cells that moved, and leaves with its formula written for the cell the
// grid counts from (docs/spec/editors/spreadsheet.md, Formats of several ranges).
import {
  CommandType,
  ICommandService,
  isFormulaString,
  toDisposable,
  type ICommandInfo,
  type IRange,
} from '@univerjs/core'
import {
  ConditionalFormattingRuleModel,
  type IConditionFormattingRule,
} from '@univerjs/preset-sheets-conditional-formatting'
import { getVisibleRanges, RefRangeService, type ISheetCommandSharedParams } from '@univerjs/sheets'
import { FormulaRefRangeService } from '@univerjs/sheets-formula'
import { formatInGrid } from '@gladoffice/xlsx-gateway/glad/format-origin'
import {
  areasOf,
  areaText,
  moveRule,
  ownCell,
  type Move,
  type Rule,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import type { UniverRuntime } from './univer-state'

const LINES = /^sheet\.command\.(insert|remove)-(row|col)-by-range$/

const sheetName = ({ univerAPI }: UniverRuntime, unitId: string, sheetId: string) =>
  univerAPI.getWorkbook(unitId)?.getSheetBySheetId(sheetId)?.getSheetName() ?? ''

/** Whole lines a command inserts or deletes. */
function lineMoves(runtime: UniverRuntime, command: ICommandInfo): Move[] | undefined {
  const [, does, line] = LINES.exec(command.id) ?? []
  if (!does) return undefined
  const { unitId, subUnitId, range } = command.params as ISheetCommandSharedParams & {
    range: IRange
  }
  const sheet = sheetName(runtime, unitId, subUnitId)
  // rows a filter hides are not deleted
  const spans =
    does === 'insert'
      ? [range]
      : getVisibleRanges([range], runtime.univer.__getInjector(), unitId, subUnitId).reverse()
  return spans.map(({ startRow, endRow, startColumn, endColumn }) => {
    const [at, end] = line === 'row' ? [startRow, endRow] : [startColumn, endColumn]
    return {
      kind: does === 'insert' ? 'insert' : 'delete',
      axis: line === 'row' ? 'row' : 'column',
      sheet,
      at,
      count: end - at + 1,
    }
  })
}

const [WHOLE_SHEET] = areasOf('A1:XFD1048576')

/** A rule of the grid with its formulas after the moves; undefined when they change nothing. */
function movedRule(sheet: string, moves: Move[], ranges: IRange[], formulas: string[]) {
  const texts = formulas.filter(isFormulaString)
  const rule: Rule = {
    kind: 'validation',
    ranges: ranges.map(areaText).join(' '),
    formulas: texts,
  }
  const parts = moves.reduce<Rule[]>(
    (rules, move) => rules.flatMap((part) => moveRule(part, sheet, move)),
    [rule],
  )
  if (JSON.stringify(parts) === JSON.stringify([rule])) return undefined
  return parts.map((part) => ({
    ranges: areasOf(part.ranges),
    formulas: formulas.map((text) => part.formulas[texts.indexOf(text)] ?? text),
  }))
}

export function installFormatRules(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  const rules = injector.get(ConditionalFormattingRuleModel)
  const { addRule, setRule } = rules
  rules.addRule = (unitId, sheetId, rule) =>
    addRule.call(rules, unitId, sheetId, formatInGrid(rule))
  rules.setRule = (unitId, sheetId, rule, cfId) => {
    const old = rules.getRule(unitId, sheetId, cfId)
    setRule.call(rules, unitId, sheetId, formatInGrid(rule, old), cfId)
  }

  // Univer writes the wrong formula for the cells below a row inserted among a rule's, and does
  // not follow a reference with two `$`. While whole lines are inserted or deleted it changes no
  // format and no validation: they move here, as in the file.
  let lines: Move[] | undefined
  injector.get(ICommandService).beforeCommandExecuted((command) => {
    if (command.type === CommandType.COMMAND) lines = lineMoves(runtime, command)
  })
  const refRanges = injector.get(RefRangeService)
  const mover = injector.get(FormulaRefRangeService)
  const { registerRangeFormula } = mover
  mover.registerRangeFormula = (unitId, sheetId, ranges, formulas, change) => {
    const none = { redos: [], undos: [] }
    const changed: typeof change = (parts) => {
      const mutations = change(parts)
      for (const { params } of mutations.redos) {
        // a copy of the old rule with the formula for the first of the new cells
        const moved = (params as { rule?: IConditionFormattingRule } | undefined)?.rule
        if (moved?.rule && 'origin' in moved.rule)
          moved.rule.origin = ownCell('validation', moved.ranges)
      }
      return mutations
    }
    const univers = registerRangeFormula.call(mover, unitId, sheetId, ranges, formulas, (parts) =>
      lines ? none : changed(parts),
    )
    const named = formulas.join().replaceAll("''", "'")
    const others = named.includes('!') ? runtime.univerAPI.getWorkbook(unitId)?.getSheets() : []
    const read = others?.filter((sheet) => named.includes(sheet.getSheetName())) ?? []
    const ours = [...new Set([sheetId, ...read.map((sheet) => sheet.getSheetId())])].map((id) =>
      refRanges.registerRefRange(
        WHOLE_SHEET!,
        () => {
          const sheet = sheetName(runtime, unitId, sheetId)
          const parts = lines && movedRule(sheet, lines, ranges, formulas)
          return parts ? changed(parts) : none
        },
        unitId,
        id,
      ),
    )
    return toDisposable(() => [univers, ...ours].forEach((each) => each.dispose()))
  }
}
