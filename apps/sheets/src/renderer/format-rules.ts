// SPDX-License-Identifier: Apache-2.0
// Every conditional format of the grid passes here, from a file, a dialog, a paste, a fill, the
// format painter, Undo or cells that moved, and leaves with its formula written for the cell the
// grid counts from (docs/spec/editors/spreadsheet.md, Formats of several ranges).
import { Tools, type IRange } from '@univerjs/core'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingViewModel,
  type IConditionFormattingRule,
  type IDataBar,
  type IValueConfig,
} from '@univerjs/preset-sheets-conditional-formatting'
import { cfRuleUnsaveableReason } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import type { BarChange } from '@gladoffice/xlsx-gateway/glad/data-bar'
import { formatInGrid } from '@gladoffice/xlsx-gateway/glad/format-origin'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { areaText, ownCell, type Move } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { WorkbookCfState } from '../shared/desktop-api'
import { movedRule, type RuleStep } from './moved-file-state'
import { installFormatFilters } from './univer-sync/file-criteria'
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
  moves: readonly RuleStep[],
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
  move: RuleStep,
): Format[] {
  const formulas = formulaSlots(format.rule).map(({ value }) => value as string)
  const parts = movedRule(format.ranges, formulas, sheet, [move], true)
  if (!parts) return [format]
  return parts.map(({ ranges, formulas: moved }) => {
    const rule = Tools.deepClone(format.rule)
    formulaSlots(rule).forEach((slot, at) => (slot.value = moved[at]))
    if ('origin' in rule) rule.origin = ownCell('validation', ranges)
    return formatInGrid({ ...format, ranges, rule })
  })
}

// A split keeps the file id even when the first part is later deleted.
export const splitFormatId = (id: string, next: string) => `${id.split(':')[0]}:${next}`

const equal = Tools.diffValue

export const savedFormat = ({ ranges, stopIfTrue, rule }: IConditionFormattingRule) => ({
  ranges: ranges.map(({ startRow, endRow, startColumn, endColumn }) => ({
    startRow,
    endRow,
    startColumn,
    endColumn,
  })),
  stopIfTrue: stopIfTrue === true,
  rule: rule as unknown as Record<string, unknown>,
})
type SavedFormat = ReturnType<typeof savedFormat>

/** A rule of the file: its place there, and what it was in the grid when it came in. */
export interface FileFormat {
  readonly n: number
  /** its `cfId`, which the first part of a split rule keeps, and a copy of the sheet has too */
  readonly id: string
  /** a data bar with its part in the extension list, which can have settings the grid has not */
  readonly linked: boolean
  readonly type: string
  readonly priority: number
  readonly dxfId: number | undefined
  readonly as: SavedFormat
}

/** Whether only the ranges changed, with the formula that is written for the first of them. */
const onlyResized = (old: SavedFormat | undefined, now: SavedFormat): boolean =>
  old?.stopIfTrue === now.stopIfTrue &&
  equal(formatInGrid({ ...now, rule: old.rule }).rule, now.rule)

/** What a person changed of a data bar whose part in the extension list has more than the grid;
 *  undefined when it is none any more. */
function barChange(old: SavedFormat | undefined, { rule }: SavedFormat): BarChange | undefined {
  if (!old || rule.type !== 'dataBar') return undefined
  const [was, now] = [old.rule, rule].map(({ config, isShowValue }) => {
    const { min, max, ...others } = config as IDataBar['config']
    // the dialog gives "lowest" and "highest" a number too
    const limit = ({ type, value }: IValueConfig) =>
      type === 'min' || type === 'max' ? [type] : [type, value]
    return { ...others, min: limit(min), max: limit(max), isShowValue }
  })
  const settings = [
    'min',
    'max',
    'positiveColor',
    'nativeColor',
    'isGradient',
    'isShowValue',
  ] as const
  return { rule, changed: settings.filter((name) => !equal(was![name], now![name])) }
}

/** The rules of a sheet for the save. What still is a rule of the file stays the file's. One that
 *  cannot be written is told to `fault`, and the file keeps what it had for it. */
export function savedFormats(
  rules: readonly IConditionFormattingRule[],
  file: readonly FileFormat[],
  sheet: string,
  moves: readonly Move[],
  fault: (place: string) => void,
) {
  const grid = rules.map((rule) => ({ id: rule.cfId, now: savedFormat(rule) }))
  const kept = new Map<(typeof grid)[number] | undefined, number | undefined>()
  /** as they are now, but for the split ones */
  const edited = new Map<FileFormat, SavedFormat | undefined>()
  files: for (const old of file) {
    // Keeping the original XML too would send the cut part twice.
    let parts = [old.as]
    for (const move of moves) {
      if (
        move.kind === 'block' &&
        move.sheet === sheet &&
        move.toSheet !== sheet &&
        parts.some((part) => part.ranges.some((range) => areasOverlap(range, move.from)))
      )
        continue files
      parts = parts.flatMap((part) => afterMove(part, sheet, move))
    }
    const found = parts.map((part) => grid.find((rule) => !kept.has(rule) && equal(rule.now, part)))
    if (found.length === 0 || found.includes(undefined))
      edited.set(old, parts.length === 1 ? parts[0] : old.linked ? old.as : undefined)
    // the save splits the file's rule likewise, so its first part stands for all
    else found.forEach((rule, part) => kept.set(rule, part === 0 ? old.n : undefined))
  }
  return grid.flatMap((rule): WorkbookCfState['rules'] => {
    const { id, now } = rule
    const n = kept.get(rule)
    if (kept.has(rule)) return n === undefined ? [] : [{ file: n, same: true }]
    const [old, was] =
      [...edited].find(([old]) => old.id === id || (old.linked && id.startsWith(old.id + ':'))) ??
      []
    const cannot = cfRuleUnsaveableReason(now.rule) !== null
    const resized = onlyResized(was, now)
    if (!resized && cannot) fault(`${sheet}!${areaText(now.ranges[0]!)}`)
    const bar = old?.linked && !resized && !cannot ? barChange(was, now) : undefined
    if (old && was && (resized || cannot || bar)) {
      return [{ file: old.n, same: true, ranges: now.ranges, bar }]
    }
    if (cannot) return []
    const { style } = now.rule
    const like = [...(old ? [old] : []), ...file].find(
      ({ as }) => style && equal(as.rule.style, style),
    )
    return [{ ...now, file: old?.n, dxfId: like?.dxfId }]
  })
}

export function installFormatRules(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector()
  const rules = injector.get(ConditionalFormattingRuleModel)
  installFormatFilters(injector.get(ConditionalFormattingViewModel))
  const { addRule, setRule } = rules
  rules.addRule = (unitId, sheetId, rule) =>
    addRule.call(rules, unitId, sheetId, formatInGrid(rule))
  rules.setRule = (unitId, sheetId, rule, cfId) => {
    const old = rules.getRule(unitId, sheetId, cfId)
    setRule.call(rules, unitId, sheetId, formatInGrid(rule, old), cfId)
  }
}
