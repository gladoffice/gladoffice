// SPDX-License-Identifier: Apache-2.0
import type { LightFieldElement } from '../types-lightfield'
import { uid } from '../utils/id'
import { FIELD_PRESETS } from './presets'

export function createLightField({
  width,
  height,
}: {
  width: number
  height: number
}): LightFieldElement {
  return {
    id: uid(),
    type: 'lightfield',
    x: 0,
    y: 0,
    width,
    height,
    rotation: 0,
    opacity: 1,
    field: structuredClone(FIELD_PRESETS[0].field),
  }
}
