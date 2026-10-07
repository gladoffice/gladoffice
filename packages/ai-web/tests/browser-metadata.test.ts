// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  AI_PROVIDERS,
  AI_MEDIA_PROVIDERS,
  AI_SEARCH_PROVIDERS,
  activeProvider,
  cloudToolsEnabled,
  defaultAiSettings,
  getProviderAdapter,
  imageGenerationAvailable,
  mediaAnalysisAvailable,
} from '../../ai-provider/src/web-browser'

describe('browser-only shared provider compatibility', () => {
  it('lists only supported direct BYOK providers and defaults to an empty key', () => {
    expect(AI_PROVIDERS.map((p) => p.id)).toEqual(['anthropic', 'openai', 'gemini', 'custom'])
    const settings = defaultAiSettings()
    expect(settings.provider).toBe('openai')
    expect(settings.providers.openai.apiKey).toBe('')
    expect(activeProvider({ provider: 'unconfigured' as never })).toBe('openai')
  })
  it('does not enable unimplemented media, search, or cloud tools', () => {
    expect(cloudToolsEnabled({})).toBe(false)
    expect(imageGenerationAvailable({}, true)).toBe(false)
    expect(mediaAnalysisAvailable({}, true)).toBe(false)
    expect(AI_MEDIA_PROVIDERS).toEqual([])
    expect(AI_SEARCH_PROVIDERS).toEqual([])
  })
  it('resolves built-in origins independently of arbitrary config URLs', () => {
    expect(
      getProviderAdapter('openai').resolveEndpoint({
        apiKey: '',
        model: '',
        baseUrl: 'https://evil.invalid',
      }).baseUrl,
    ).toBe('https://api.openai.com/v1')
    expect(() => getProviderAdapter('unconfigured' as never)).toThrow('unavailable')
    expect(() =>
      getProviderAdapter('custom').resolveEndpoint({
        apiKey: '',
        model: '',
        baseUrl: 'https://evil.invalid?key=x',
      }),
    ).toThrow('cannot include')
  })
  it('has no runtime imports into the desktop provider or protocol graph', () => {
    const source = readFileSync(
      new URL('../../ai-provider/src/web-browser.ts', import.meta.url),
      'utf8',
    )
    expect(source).not.toMatch(/^import\s+(?!type\b)/m)
    expect(source).not.toMatch(
      /from\s+['"].*\/(?:providers|registry|protocols|media|search-settings)/,
    )
    expect(source).not.toContain('node:')
  })
  it('matches the production policy for local HTTP and HTTPS IPv6 providers', () => {
    const provider = getProviderAdapter('custom')
    expect(() =>
      provider.resolveEndpoint({
        apiKey: '',
        model: '',
        baseUrl: 'http://[::1]:11434/v1',
      }),
    ).toThrow('use http://localhost or http://127.0.0.1')
    expect(
      provider.resolveEndpoint({
        apiKey: '',
        model: '',
        baseUrl: 'https://[::1]:11434/v1',
      }).baseUrl,
    ).toBe('https://[::1]:11434/v1')
    for (const host of ['localhost', '127.0.0.1']) {
      expect(
        provider.resolveEndpoint({
          apiKey: '',
          model: '',
          baseUrl: `http://${host}:11434/v1`,
        }).baseUrl,
      ).toBe(`http://${host}:11434/v1`)
    }
  })
})
