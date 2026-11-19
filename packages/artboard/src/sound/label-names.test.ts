// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import de from '../i18n/locales/de'
import { soundLabelsIn } from './label-names'

describe('soundLabelsIn', () => {
  it('a translated sound shows its translation', async () => {
    const names = await soundLabelsIn('de')
    expect(names.applause).toBe(de['Applause|sound'])
    expect(names['click-soft']).toBe(de['Soft click|sound'])
    expect(names['click-soft']).not.toContain('|')
  })

  it('a sound left in English shows its English name without the context', async () => {
    const names = await soundLabelsIn('en')
    expect(names['cafe-loop']).toBe('Café')
    expect(names['click-soft']).toBe('Soft click')
  })
})
