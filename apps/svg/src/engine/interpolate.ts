// SPDX-License-Identifier: Apache-2.0
import type { AnimatableProperty, KeyframeValue } from '../model/types'
import { parseColor, type Rgba } from '@gladoffice/ui/color'
import { clamp } from '../model/geometry'
import { parsePathData } from './path'

function byte(value: number): string {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, '0')
}

function formatNumber(value: number, precision = 6): string {
  const rounded = Number(value.toFixed(precision))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

function formatColor(value: Rgba): string {
  const r = Math.round(clamp(value.r, 0, 255))
  const g = Math.round(clamp(value.g, 0, 255))
  const b = Math.round(clamp(value.b, 0, 255))
  const alpha = clamp(value.a, 0, 1)
  if (alpha >= 1 - 1e-9) return `#${byte(r)}${byte(g)}${byte(b)}`
  return `rgba(${r},${g},${b},${formatNumber(alpha)})`
}

export function arePathDataCompatible(paths: readonly string[]): boolean {
  if (paths.length === 0) return false
  const first = parsePathData(paths[0])
  if (!first) return false
  return paths.slice(1).every((path) => {
    const parsed = parsePathData(path)
    return (
      parsed !== null &&
      parsed.length === first.length &&
      first.every(
        (segment, index) =>
          segment.command === parsed[index].command &&
          segment.values.length === parsed[index].values.length,
      )
    )
  })
}

function interpolatePath(a: string, b: string, t: number): string {
  const left = parsePathData(a)
  const right = parsePathData(b)
  if (!left || !right || left.length !== right.length) return a
  if (
    left.some(
      (segment, index) =>
        segment.command !== right[index].command ||
        segment.values.length !== right[index].values.length,
    )
  )
    return a

  return left
    .map((segment, segmentIndex) => {
      const values = segment.values.map(
        (value, valueIndex) => value + (right[segmentIndex].values[valueIndex] - value) * t,
      )
      return values.length === 0
        ? segment.command
        : `${segment.command}${values.map((value) => formatNumber(value)).join(' ')}`
    })
    .join(' ')
}

export function interpolateValue(
  prop: AnimatableProperty,
  a: KeyframeValue,
  b: KeyframeValue,
  t: number,
): KeyframeValue {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t
  if (
    (prop === 'fillColor' || prop === 'strokeColor') &&
    typeof a === 'string' &&
    typeof b === 'string'
  ) {
    const left = parseColor(a)
    const right = parseColor(b)
    if (!left || !right) return a
    return formatColor({
      r: left.r + (right.r - left.r) * t,
      g: left.g + (right.g - left.g) * t,
      b: left.b + (right.b - left.b) * t,
      a: left.a + (right.a - left.a) * t,
    })
  }
  if (prop === 'pathD' && typeof a === 'string' && typeof b === 'string')
    return interpolatePath(a, b, t)
  return a
}
