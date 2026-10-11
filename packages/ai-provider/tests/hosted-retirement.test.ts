// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import * as providers from '../src/providers'
import * as media from '../src/media'
import { AI_PROVIDER_ADAPTERS } from '../src/registry'
import { sanitizeAiSettings } from '../src/ai-settings-guard'
import { chatForProvider } from '../src/chat'
import { streamForProvider } from '../src/stream'

const RETIRED: string = 'legacyCloud'

describe('retired hosted-provider surface', () => {
  it('catalogs and the registry list only direct providers', () => {
    for (const catalog of [providers.AI_PROVIDERS, media.AI_MEDIA_PROVIDERS]) {
      expect(catalog.some((entry) => entry.id === RETIRED)).toBe(false)
    }
    expect(AI_PROVIDER_ADAPTERS).not.toHaveProperty(RETIRED)
    expect(Object.keys(AI_PROVIDER_ADAPTERS).sort()).toEqual(
      providers.AI_PROVIDERS.map((meta) => meta.id).sort(),
    )
    const settings = providers.defaultAiSettings()
    expect(settings.providers).not.toHaveProperty(RETIRED)
    expect(settings).not.toHaveProperty('gskToolsEnabled')
    expect(providers).not.toHaveProperty('cloudToolsEnabled')
    expect(media).not.toHaveProperty('imageGenerationAvailable')
  })

  it('fresh settings require explicit usable provider configuration', () => {
    const settings = providers.defaultAiSettings()
    expect(settings.provider).toBe('openai')
    expect(providers.activeProvider(settings)).toBeNull()
    expect(media.activeMediaProvider(settings, 'image')).toBeNull()
    expect(media.activeMediaProvider(settings, 'analysis')).toBeNull()
    expect(media.activeMediaProvider(settings, 'video')).toBeNull()
  })

  it('unknown selections never choose another provider', () => {
    const settings = providers.defaultAiSettings({ openai: 'fake-saved-key' })
    for (const provider of [RETIRED, 'anthropic', 'unknown']) {
      settings.provider = provider as typeof settings.provider
      expect(providers.activeProvider(settings)).toBeNull()
    }
  })

  it('stored settings keep only known providers', () => {
    const stored = {
      provider: RETIRED,
      providers: { [RETIRED]: { apiKey: 'fake-retired-key', model: 'retired-model' } },
    }
    const settings = providers.resolveAiSettings(stored as never, providers.defaultAiSettings())
    expect(settings.providers).not.toHaveProperty(RETIRED)
    expect(providers.activeProvider(settings)).toBeNull()
    const sanitized = sanitizeAiSettings({ ...stored, provider: 'openai' })
    expect(sanitized?.providers ?? {}).not.toHaveProperty(RETIRED)
  })

  it('unknown providers fail without fetching', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    try {
      const config = { apiKey: 'fake-key', model: 'gpt-5.2' }
      const chat = await chatForProvider(RETIRED as never, config, 'sys', 'hi')
      expect(chat.ok).toBe(false)
      await expect(
        streamForProvider(RETIRED as never, config, 'sys', [], [], 100, {} as never),
      ).rejects.toThrow('Unknown provider')
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('direct protocols never construct hosted attribution', () => {
    expect(providers).not.toHaveProperty('LEGACY_CLOUD_LLM_BASE_URLS')
    expect(providers).not.toHaveProperty('LEGACY_CLOUD_AGENT_TYPE')
    expect(providers).not.toHaveProperty('legacyCloudAttributionHeaders')
  })
})
