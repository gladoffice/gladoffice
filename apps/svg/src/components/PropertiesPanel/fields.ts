// SPDX-License-Identifier: Apache-2.0
import type { AnimatableProperty } from '../../model/types'

/** The property panel helpers shared by the generic sections and the Path section. */

let propertyEditSequence = 0

export function nextMergeKey(field: string): string {
  propertyEditSequence += 1
  return `property-${field}-${propertyEditSequence}`
}

export interface KeyframeControl {
  active: boolean
  animated: boolean
  disabled?: boolean
  property: AnimatableProperty
  onSet(): void
}
