// SPDX-License-Identifier: Apache-2.0
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { tMain } from '../../src/shared/dialog-strings'

describe('browser provider setup messages', () => {
  it.each(LANGS)('routes both legacy errors to AI settings in %s', (language) => {
    const setup = tMain(language, 'errGskNotLoggedIn')
    expect(setup).toContain('GladOffice')
    expect(setup).toContain('API')
    expect(setup).not.toMatch(/genspark|legacycloud|\bgsk\b|https?:\/\//i)
    expect(tMain(language, 'errGskCli')).toBe(setup)
  })

  it('names all required browser configuration fields instead of a hosted login', () => {
    expect(tMain('en', 'errGskNotLoggedIn')).toBe(
      'Open GladOffice AI settings, configure a provider, API key and model, then retry.',
    )
    expect(tMain('en', 'errNoApiKey', { provider: 'OpenAI' })).toBe(
      'No API key configured for OpenAI',
    )
  })
})
