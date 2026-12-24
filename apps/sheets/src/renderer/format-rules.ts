// SPDX-License-Identifier: Apache-2.0
// Every conditional format of the grid passes here, from a file, a dialog, a paste, a fill, the
// format painter, Undo or cells that moved, and leaves with its formula written for the cell the
// grid counts from (docs/spec/editors/spreadsheet.md, Formats of several ranges).
import { Tools, type IRange } from '@univerjs/core'
import {
  ConditionalFormattingRuleModel,
  type IConditionFormattingRule,
} from '@univerjs/preset-sheets-conditional-formatting'
import { formatInGrid } from '@gladoffice/xlsx-gateway/glad/format-origin'
import {
  areasOf,
  areaText,
  ownCell,
  type Move,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import type { WorkbookCfState } from '../shared/desktop-api'
import { movedRule } from './moved-file-state'
import type { UniverRuntime } from './univer-state'

/** Where a format holds formulas. */
function formulaSlots(rule: object): { value?: unknown }[] {
  const { type, subType, config } = rule as {
    type?: string
    subType?: string
    config?: { min: object; max: object } | { value: object }[]
  }
  const slots: { value?: unknown }[] =
    type === 'highlightCell'
      ? subType === 'formula'
        ? [rule]
        : []
      : Array.isArray(config)
        ? config.map((stop) => stop.value)
        : config
          ? [config.min, config.max]
          : []
  return slots.filter(({ value }) => typeof value === 'string' && value.startsWith('='))
}

/** What the moves make of a format of the grid, nothing when its cells go; undefined when it
 *  stays as it is. */
export function movedFormat<Format extends { ranges: readonly IRange[]; rule: object }>(
  format: Format,
  sheet: string,
  moves: readonly Move[],
): Format[] | undefined {
  // move by move, as the grid puts a rule's ranges in order after each
  const parts = moves.reduce<Format[]>(
    (formats, move) => formats.flatMap((each) => afterMove(each, sheet, move)),
    [format],
  )
  return parts[0] === format ? undefined : parts
}

function afterMove<Format extends { ranges: readonly IRange[]; rule: object }>(
  format: Format,
  sheet: string,
  move: Move,
): Format[] {
  const formulas = formulaSlots(format.rule).map(({ value }) => value as string)
  const parts = movedRule(format.ranges, formulas, sheet, [move])
  if (!parts) return [format]
  return parts.map(({ ranges, formulas: moved }) => {
    const rule = Tools.deepClone(format.rule)
    formulaSlots(rule).forEach((slot, at) => (slot.value = moved[at]))
    if ('origin' in rule) rule.origin = ownCell('validation', ranges)
    return formatInGrid({ ...format, ranges, rule })
  })
}

const equal = Tools.diffValue

export const savedFormat = ({ ranges, stopIfTrue, rule }: IConditionFormattingRule) => ({
  ranges: areasOf(ranges.map(areaText).join(' ')),
  stopIfTrue: stopIfTrue === true,
  rule: rule as unknown as Record<string, unknown>,
})
type SavedFormat = ReturnType<typeof savedFormat>

/** A rule of the file: its place there, and what it was in the grid when it came in. */
export interface FileFormat {
  readonly n: number
  readonly type: string
  readonly priority: number
  readonly dxfId: number | undefined
  readonly as: SavedFormat
}

/** The rules of a sheet for the save. What still is a rule of the file stays the file's. */
export function savedFormats(
  rules: readonly IConditionFormattingRule[],
  file: readonly FileFormat[],
  sheet: string,
  moves: readonly Move[],
) {
  const grid = rules.map(savedFormat)
  const kept = new Map<SavedFormat | undefined, number | undefined>()
  const edited = new Map<FileFormat, SavedFormat[]>()
  for (const old of file) {
    const parts = movedFormat(old.as, sheet, moves) ?? [old.as]
    const found = parts.map((part) => grid.find((rule) => !kept.has(rule) && equal(rule, part)))
    if (found.length === 0 || found.includes(undefined)) edited.set(old, parts)
    // the save splits the file's rule likewise, so its first part stands for all
    else found.forEach((rule, part) => kept.set(rule, part === 0 ? old.n : undefined))
  }
  return grid.flatMap((rule): WorkbookCfState['rules'] => {
    const n = kept.get(rule)
    if (kept.has(rule)) return n === undefined ? [] : [{ ...rule, file: n, same: true }]
    const [old] =
      [...edited].find(([, parts]) =>
        parts.some((part) => equal(part.ranges, rule.ranges) || equal(part.rule, rule.rule)),
      ) ?? []
    const { style } = rule.rule
    const like = [...(old ? [old] : []), ...file].find(
      ({ as }) => style && equal(as.rule.style, style),
    )
    return [{ ...rule, file: old?.n, dxfId: like?.dxfId }]
  })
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
}
