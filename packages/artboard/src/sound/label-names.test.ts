// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import de from '../i18n/locales/de'
import { soundLabelsIn } from './label-names'

describe('soundLabelsIn', () => {
  it('a sound left in English shows its English name without the context', async () => {
    const names = await soundLabelsIn('de')
    expect(names.applause).toBe(de['Applause|sound'])
    // the English placeholder (the key itself) until a translation package replaces it
    expect(de['Soft click|sound']).toBe('Soft click|sound')
    expect(names['click-soft']).toBe('Soft click')
    expect((await soundLabelsIn('en'))['cafe-loop']).toBe('Café')
  })
})
