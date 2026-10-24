// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { PRESET_GROUP_NAMES, PRESET_NAMES, paramSpecs } from '@gladoffice/music-core'
import { en } from '../src/strings'

describe('music names', () => {
  it('every preset, preset family and parameter has an English label', () => {
    const keys = new Set(Object.keys(en))
    for (const group of PRESET_GROUP_NAMES) expect(keys.has(`group_${group}`), group).toBe(true)
    for (const preset of PRESET_NAMES) {
      expect(keys.has(`preset_${preset}`), preset).toBe(true)
      for (const param of Object.keys(paramSpecs(preset)))
        expect(keys.has(`param_${param}`), `${preset}.${param}`).toBe(true)
    }
  })
})
