// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as providers from '../src/providers'
import { AI_MEDIA_PROVIDERS, activeMediaProvider, imageGenerationAvailable } from '../src/media'
import { AI_SEARCH_PROVIDERS, activeSearchProvider } from '../src/search-settings'

describe('retired hosted-provider surface', () => {
  it('catalogs omit the retired hosted provider', () => {
    for (const catalog of [providers.AI_PROVIDERS, AI_MEDIA_PROVIDERS, AI_SEARCH_PROVIDERS]) {
      expect(catalog.some((entry) => entry.id === 'legacyCloud')).toBe(false)
    }
  })

  it('fresh settings require explicit usable provider configuration', () => {
    const settings = providers.defaultAiSettings()
    expect(settings.provider).toBe('openai')
    expect(providers.activeProvider(settings)).toBeNull()
    expect(activeMediaProvider(settings, 'image')).toBeNull()
    expect(activeMediaProvider(settings, 'analysis')).toBeNull()
    expect(activeMediaProvider(settings, 'video')).toBeNull()
    expect(activeSearchProvider(settings)).toBeNull()
    expect(providers.cloudToolsEnabled(settings)).toBe(false)
    expect(imageGenerationAvailable(settings, true)).toBe(false)
  })

  it('unconfigured and retired selections never choose another provider', () => {
    const settings = providers.defaultAiSettings({ openai: 'fake-saved-key' })
    for (const provider of ['legacyCloud', 'anthropic', 'unknown'] as const) {
      settings.provider = provider as typeof settings.provider
      expect(providers.activeProvider(settings)).toBeNull()
    }
  })

  it('stored hosted credentials and opt-ins cannot restore hosted capabilities', () => {
    const settings = providers.resolveAiSettings(
      {
        provider: 'legacyCloud',
        providers: { legacyCloud: { apiKey: 'fake-retired-key', model: 'retired-model' } },
        gskToolsEnabled: true,
        media: {
          imageProvider: 'legacyCloud',
          providers: { legacyCloud: { apiKey: 'fake-retired-key' } },
        },
        search: { provider: 'legacyCloud' },
      },
      providers.defaultAiSettings(),
    )
    expect(settings.providers.legacyCloud).toEqual({ apiKey: '', model: '' })
    expect(settings.media?.providers.legacyCloud).toBeUndefined()
    expect(settings.gskToolsEnabled).toBe(false)
    expect(providers.activeProvider(settings)).toBeNull()
    expect(activeMediaProvider(settings, 'image')).toBeNull()
    expect(activeSearchProvider(settings)).toBeNull()
    expect(imageGenerationAvailable(settings, true)).toBe(false)
  })

  it('direct protocols never construct hosted attribution', () => {
    expect(providers).not.toHaveProperty('LEGACY_CLOUD_LLM_BASE_URLS')
    expect(providers).not.toHaveProperty('LEGACY_CLOUD_AGENT_TYPE')
    expect(providers).not.toHaveProperty('legacyCloudAttributionHeaders')
  })
})
