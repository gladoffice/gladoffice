// SPDX-License-Identifier: Apache-2.0
/// Color scales, data bars and icon sets of `add_conditional_format` as the conditional-format
/// rule model the editor installs and the gateway saves (docs/spec/sheets-beta.md, Icon sets
/// and thresholds). One builder for the CLI's wire rule, the dock's op and the file reader's
/// icon order, so the three agree with the save path.
import { WORST_FIRST_ICON_SETS } from '../gateway/xlsx-cf'

export type CfValueType = 'min' | 'max' | 'num' | 'percent' | 'percentile' | 'formula'

/// A threshold: `min`/`max` take the data's extremes; `num` a number; `percent` and
/// `percentile` 0-100; `formula` a formula starting with `=`.
export interface CfThreshold {
  readonly type: CfValueType
  readonly value?: number | string | undefined
}

export interface CfValueConfig {
  type: CfValueType
  value?: number | string
}

export interface CfIconConfig {
  iconType: string
  iconId: string
  operator: 'greaterThan' | 'greaterThanOrEqual'
  value: CfValueConfig
}

/// An icon threshold; `gte: false` makes it "greater than" instead of "greater than or equal".
export interface CfIconThreshold extends CfThreshold {
  readonly gte?: boolean | undefined
}

export interface CfColorScaleInput {
  readonly kind: 'colorScale'
  readonly minColor: string
  readonly midColor?: string | undefined
  readonly maxColor: string
  readonly min?: CfThreshold | undefined
  readonly mid?: CfThreshold | undefined
  readonly max?: CfThreshold | undefined
}

export interface CfDataBarInput {
  readonly kind: 'dataBar'
  readonly color?: string | undefined
  readonly min?: CfThreshold | undefined
  readonly max?: CfThreshold | undefined
}

export interface CfIconSetInput {
  readonly kind: 'iconSet'
  readonly icons: string
  readonly thresholds?: readonly CfIconThreshold[] | undefined
  readonly reverse?: boolean | undefined
  readonly showValue?: boolean | undefined
}

export type CfScaleInput = CfColorScaleInput | CfDataBarInput | CfIconSetInput

/// Icons in a set: the leading digit of its OOXML name (3Arrows, 4Rating, 5Quarters).
export function iconCount(iconSet: string): number {
  return Number(/^\d/.exec(iconSet)?.[0] ?? 3)
}

/// Excel's default icon thresholds: an even percent split (33/67, 25/50/75, 20/40/60/80).
export function defaultIconThresholds(iconSet: string): CfIconThreshold[] {
  const count = iconCount(iconSet)
  return Array.from({ length: count - 1 }, (_, index) => ({
    type: 'percent' as const,
    value: Math.round(((index + 1) * 100) / count),
  }))
}

function valueConfig(threshold: CfThreshold): CfValueConfig {
  if (threshold.type === 'min' || threshold.type === 'max') return { type: threshold.type }
  if (threshold.type === 'formula') {
    const body = String(threshold.value ?? '0')
    return { type: 'formula', value: body.startsWith('=') ? body : `=${body}` }
  }
  return { type: threshold.type, value: Number(threshold.value ?? 0) }
}

/// The editor's icon-set chain: best icon first with descending thresholds, from the file's
/// ascending thresholds (the first is the catch-all minimum) and its reverse flag. The rating
/// sets run worst-first in the editor's icon map.
export function iconSetConfigs(
  iconType: string,
  ascending: readonly { value: CfValueConfig; gte?: boolean | undefined }[],
  reverse: boolean,
): CfIconConfig[] {
  const count = ascending.length
  const worstFirst = WORST_FIRST_ICON_SETS.has(iconType)
  const configs: CfIconConfig[] = []
  for (let index = count - 1; index >= 0; index -= 1) {
    const fileIcon = reverse ? count - 1 - index : index
    const iconIndex = worstFirst ? fileIcon : count - 1 - fileIcon
    configs.push({
      iconType,
      iconId: String(iconIndex),
      operator: index > 0 && ascending[index]?.gte === false ? 'greaterThan' : 'greaterThanOrEqual',
      value: index === 0 ? { type: 'min' } : ascending[index]!.value,
    })
  }
  return configs
}

/// The rule model of a color scale, data bar or icon set op (thresholds default as Excel's
/// dialog sets them).
export function cfScaleRule(rule: CfScaleInput): Record<string, unknown> {
  if (rule.kind === 'colorScale') {
    const stops: { color: string; threshold: CfThreshold }[] = [
      { color: rule.minColor, threshold: rule.min ?? { type: 'min' } },
      ...(rule.midColor === undefined
        ? []
        : [{ color: rule.midColor, threshold: rule.mid ?? { type: 'percentile', value: 50 } }]),
      { color: rule.maxColor, threshold: rule.max ?? { type: 'max' } },
    ]
    return {
      type: 'colorScale',
      config: stops.map((stop, index) => ({
        index,
        color: stop.color,
        value: valueConfig(stop.threshold),
      })),
    }
  }
  if (rule.kind === 'dataBar') {
    return {
      type: 'dataBar',
      config: {
        min: valueConfig(rule.min ?? { type: 'min' }),
        max: valueConfig(rule.max ?? { type: 'max' }),
        positiveColor: rule.color ?? '#638EC6',
        nativeColor: '#FF555A',
      },
      isShowValue: true,
    }
  }
  const thresholds = rule.thresholds ?? defaultIconThresholds(rule.icons)
  const ascending = [
    { value: { type: 'min' as const } },
    ...thresholds.map((threshold) => ({ value: valueConfig(threshold), gte: threshold.gte })),
  ]
  return {
    type: 'iconSet',
    config: iconSetConfigs(rule.icons, ascending, rule.reverse === true),
    isShowValue: rule.showValue !== false,
  }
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
