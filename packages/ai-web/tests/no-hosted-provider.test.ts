// SPDX-License-Identifier: Apache-2.0
// Copyright (c) GladOffice contributors.
import { describe, expect, it, vi } from 'vitest'
import { validateConfiguration } from '../src/settings'
import { PROVIDERS, type AiConfiguration } from '../src/types'
import { AI_PROVIDERS, getProviderAdapter } from '../../ai-provider/src/web-browser'

vi.mock('@gladoffice/platform', () => ({ platform: { settings: { get: vi.fn(), set: vi.fn() } } }))

const config: AiConfiguration = {
  provider: 'openai',
  apiKey: 'synthetic-byok-test-key',
  model: 'test-model',
  remember: false,
}

describe('browser configuration excludes hosted accounts', () => {
  it('exposes only direct BYOK providers in both browser configuration surfaces', () => {
    expect(PROVIDERS).toEqual(['anthropic', 'openai', 'gemini', 'custom'])
    expect(AI_PROVIDERS.map(({ id }) => id)).toEqual(PROVIDERS)
  })

  it('rejects a retired hosted provider even when an old saved setting includes a key', () => {
    const legacy = { ...config, provider: 'retired-hosted' } as unknown as AiConfiguration
    expect(() => validateConfiguration(legacy)).toThrow('Choose a supported AI provider')
    expect(() => getProviderAdapter('retired-hosted' as never)).toThrow('unavailable')
  })

  it('requires the user’s own key for every supported browser provider', () => {
    for (const provider of PROVIDERS) {
      expect(() =>
        validateConfiguration({
          ...config,
          provider,
          apiKey: '',
          baseUrl: 'https://api.example.test/v1',
        }),
      ).toThrow('Enter your own API key')
    }
  })
})
