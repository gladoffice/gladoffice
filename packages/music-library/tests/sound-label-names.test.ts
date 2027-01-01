// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { SFX } from '@gladoffice/music-core/sfx-list'
import de from '../src/sound/locales/de'
import { en } from '../src/sound/locales/en'
import { soundLabelsIn } from '../src/sound/label-names'

describe('soundLabelsIn', () => {
  it('a translated sound shows its translation', async () => {
    const names = await soundLabelsIn('de')
    expect(names.applause).toBe('Applaus')
    expect(names).toEqual(de)
  })

  it('a sound left in English shows its English name', async () => {
    const names = await soundLabelsIn('en')
    expect(names['cafe-loop']).toBe('Café')
    // the translators' source is the list's own names
    expect(names).toEqual(en)
    expect(Object.entries(en)).toEqual(SFX.map((s) => [s.id, s.label]))
  })
})
