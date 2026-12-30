// SPDX-License-Identifier: Apache-2.0
// The thresholds of color scales, data bars and icon sets (docs/spec/sheets-agent.md, Icon sets
// and thresholds).
import type { CfRule } from './dsl-schemas'

export type CfValueType = 'min' | 'max' | 'num' | 'percent' | 'percentile' | 'formula'

/// A threshold: `min`/`max` take the data's extremes; `num` a number; `percent` and
/// `percentile` 0-100; `formula` a formula starting with `=`.
export interface CfThreshold {
  readonly type: CfValueType
  readonly value?: number | string | undefined
}

/// Icons in a set: the leading digit of its OOXML name (3Arrows, 4Rating, 5Quarters).
export function iconCount(iconSet: string): number {
  return Number(/^\d/.exec(iconSet)?.[0] ?? 3)
}

/// Why a threshold cannot stand in its slot, or null. `slot` is where it sits: min accepts
/// `min`, max accepts `max`, neither is valid in the middle or in an icon set.
export function cfThresholdProblem(
  threshold: CfThreshold,
  slot: 'min' | 'mid' | 'max' | 'icon',
): string | null {
  const { type, value } = threshold
  if (type === 'min' || type === 'max') {
    if (slot !== type) return `type "${type}" only fits the ${type} threshold`
    return value === undefined ? null : `type "${type}" takes no value`
  }
  if (type === 'formula') {
    return typeof value === 'string' && value.startsWith('=')
      ? null
      : 'type "formula" needs value: a formula starting with ='
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return `type "${type}" needs a numeric value`
  }
  if ((type === 'percent' || type === 'percentile') && (value < 0 || value > 100)) {
    return `type "${type}" needs a value from 0 to 100`
  }
  return null
}

/// Threshold checks the schema cannot express: types per slot, value ranges, icon counts.
export function cfScaleProblem(rule: CfRule): string | null {
  const slots: [CfThreshold | undefined, 'min' | 'mid' | 'max' | 'icon', string][] = []
  if (rule.kind === 'colorScale') {
    if (rule.mid !== undefined && rule.midColor === undefined) return 'mid needs midColor'
    slots.push([rule.min, 'min', 'min'], [rule.mid, 'mid', 'mid'], [rule.max, 'max', 'max'])
  } else if (rule.kind === 'dataBar') {
    slots.push([rule.min, 'min', 'min'], [rule.max, 'max', 'max'])
  } else if (rule.kind === 'iconSet') {
    const expected = iconCount(rule.icons) - 1
    if (rule.thresholds !== undefined && rule.thresholds.length !== expected) {
      return `${rule.icons} needs ${expected} thresholds (one per icon above the lowest)`
    }
    rule.thresholds?.forEach((threshold, index) => {
      slots.push([threshold, 'icon', `thresholds[${index}]`])
    })
  }
  for (const [threshold, slot, label] of slots) {
    const problem = threshold === undefined ? null : cfThresholdProblem(threshold, slot)
    if (problem) return `${label}: ${problem}`
  }
  return null
}
