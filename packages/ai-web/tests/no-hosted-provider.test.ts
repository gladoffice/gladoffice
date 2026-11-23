// SPDX-License-Identifier: Apache-2.0
// Copyright (c) Tom Chen & GladOffice contributors.
import { describe, expect, it, vi } from 'vitest'
import { buildRequest } from '../src/client'
import { validateConfiguration } from '../src/settings'
import { PROVIDERS, type AiConfiguration } from '../src/types'

vi.mock('@gladoffice/platform', () => ({ platform: { settings: { get: vi.fn(), set: vi.fn() } } }))

const config: AiConfiguration = {
  provider: 'openai',
  apiKey: 'synthetic-byok-test-key',
  model: 'test-model',
  remember: false,
}

describe('browser configuration excludes hosted accounts', () => {
  it('exposes only direct BYOK providers', () => {
    // and the user's own local agent and copy prompt, which need no key (docs/spec/ai-acp.md,
    // docs/spec/ai-copy-prompt.md)
    expect(PROVIDERS).toEqual(['anthropic', 'openai', 'gemini', 'custom', 'acp', 'prompt'])
  })

  it('rejects a retired hosted provider even when an old saved setting includes a key', () => {
    const legacy = { ...config, provider: 'retired-hosted' } as unknown as AiConfiguration
    expect(() => validateConfiguration(legacy)).toThrow('Choose a supported AI provider')
  })

  it('requires the user’s own key for every supported browser provider', () => {
    for (const provider of PROVIDERS.filter((p) => p !== 'acp' && p !== 'prompt')) {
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

  it('a local agent needs no key and never builds a provider request', () => {
    const local: AiConfiguration = { ...config, provider: 'acp', agent: 'codex', apiKey: 'x' }
    expect(validateConfiguration(local)).toEqual({
      provider: 'acp',
      apiKey: '',
      model: '',
      agent: 'codex',
      remember: false,
    })
    expect(() => validateConfiguration({ ...local, agent: 'claude' })).toThrow(
      'Choose a local agent',
    )
    // a command line saved by an earlier build is dropped: the page never names a program
    expect(
      validateConfiguration({ ...local, agent: 'custom', command: 'bash -c x' } as AiConfiguration),
    ).toEqual({
      provider: 'acp',
      apiKey: '',
      model: '',
      agent: 'custom',
      remember: false,
    })
    expect(() =>
      buildRequest(local, { system: 's', messages: [{ role: 'user', text: 'hi' }] }),
    ).toThrow('Choose a supported AI provider')
  })
})
