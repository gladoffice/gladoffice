// SPDX-License-Identifier: Apache-2.0
import type { AnimatableProperty } from '../../model/types'

/** The property panel helpers shared by the generic sections and the Path section. */

let propertyEditSequence = 0

export function nextMergeKey(field: string): string {
  propertyEditSequence += 1
  return `property-${field}-${propertyEditSequence}`
}

function rounded(value: number): number {
  return Number(value.toFixed(3))
}

/** The selected layers' common value, rounded, or '' when they differ. */
export function sharedValue(values: number[]): number | '' {
  if (values.length === 0) return ''
  return values.every((value) => Math.abs(value - values[0]!) < 0.0001) ? rounded(values[0]!) : ''
}

export interface KeyframeControl {
  active: boolean
  animated: boolean
  disabled?: boolean
  property: AnimatableProperty
  onSet(): void
}
