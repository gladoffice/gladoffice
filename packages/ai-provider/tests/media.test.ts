// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AI_MEDIA_PROVIDERS,
  activeMediaConfig,
  activeMediaProvider,
  defaultAiMediaSettings,
  imageGenerationAvailable,
  mediaAnalysisAvailable,
  resolveAiMediaSettings,
} from '../src/media'
import { defaultAiSettings, resolveAiSettings } from '../src/providers'
import type { AiSettings } from '../src/types'

afterEach(() => {
  vi.unstubAllGlobals()
})

function withMedia(media: Partial<AiSettings['media']>): AiSettings {
  const base = defaultAiSettings()
  return { ...base, media: { ...base.media!, ...media } as AiSettings['media'] }
}

function openaiSettings(apiKey = 'sk-test', imageModel = 'gpt-image-2'): AiSettings {
  const media = defaultAiMediaSettings()
  media.imageProvider = 'openai'
  media.analysisProvider = 'openai'
  media.providers.openai = { apiKey, imageModel, analysisModel: 'gpt-5.6-luna' }
  return withMedia(media)
}

describe('media settings', () => {
  it('defaults to unconfigured direct providers with default models', () => {
    const media = defaultAiMediaSettings()
    expect(media.imageProvider).toBe('openai')
    expect(media.analysisProvider).toBe('openai')
    expect(media.videoAnalysisProvider).toBe('gemini')
    for (const meta of AI_MEDIA_PROVIDERS) {
      expect(media.providers[meta.id].imageModel).toBe(meta.defaultImageModel)
      expect(media.providers[meta.id].apiKey).toBe('')
    }
    expect(media.providers.custom.baseUrl).toBe('')
    expect(media.providers.openai.baseUrl).toBeUndefined()
  })

  it('is carried by defaultAiSettings and healed in from a pre-media settings file', () => {
    const defaults = defaultAiSettings()
    expect(defaults.media?.imageProvider).toBe('openai')
    const resolved = resolveAiSettings(
      { provider: 'legacyCloud', providers: defaults.providers },
      defaultAiSettings(),
    )
    expect(resolved.media).toEqual(defaultAiMediaSettings())
  })

  it('merges and trims a stored media block over defaults', () => {
    const media = resolveAiMediaSettings({
      provider: 'gemini',
      providers: {
        gemini: { apiKey: ' AIza ', imageModel: ' gemini-3-pro-image ', analysisModel: '' },
      } as never,
    })
    // the pre-catalog single `provider` seeds both capabilities
    expect(media.imageProvider).toBe('gemini')
    expect(media.analysisProvider).toBe('gemini')
    expect(
      resolveAiMediaSettings({ imageProvider: 'doubao', analysisProvider: 'qwen' })
        .analysisProvider,
    ).toBe('qwen')
    // pre-split files used one vendor for all analysis
    expect(
      resolveAiMediaSettings({ imageProvider: 'doubao', analysisProvider: 'qwen' })
        .videoAnalysisProvider,
    ).toBe('qwen')
    expect(
      resolveAiMediaSettings({ analysisProvider: 'openai', videoAnalysisProvider: 'gemini' })
        .videoAnalysisProvider,
    ).toBe('gemini')
    expect(media.providers.gemini).toEqual({
      apiKey: 'AIza',
      imageModel: 'gemini-3-pro-image',
      analysisModel: '',
    })
    expect(media.providers.openai.imageModel).toBe('gpt-image-2')
  })

  it('tolerates non-string values in a hand-edited settings file', () => {
    const media = resolveAiMediaSettings({
      providers: {
        openai: { apiKey: 123, baseUrl: null, imageModel: 42, analysisModel: {} },
      },
    } as never)
    expect(media.providers.openai.apiKey).toBe('')
    expect(media.providers.openai.baseUrl).toBe('')
    expect(media.providers.openai.imageModel).toBe('gpt-image-2')
  })

  it('activates a BYOK media provider per capability, only when usable and capable', () => {
    expect(activeMediaProvider(openaiSettings(), 'image')).toBe('openai')
    expect(activeMediaProvider(openaiSettings(), 'analysis')).toBe('openai')
    expect(activeMediaProvider(openaiSettings(''), 'image')).toBeNull()
    expect(activeMediaProvider(openaiSettings('   '), 'image')).toBeNull()
    const custom = defaultAiMediaSettings()
    custom.imageProvider = 'custom'
    expect(activeMediaProvider(withMedia(custom), 'image')).toBeNull()
    custom.providers.custom.baseUrl = 'http://localhost:1234/v1'
    expect(activeMediaProvider(withMedia(custom), 'image')).toBe('custom')
    expect(activeMediaProvider(withMedia(custom), 'analysis')).toBeNull()
    expect(activeMediaConfig(withMedia(custom), 'image')?.provider).toBe('custom')
    // MiniMax-M3 supports both image and video analysis
    const mm = defaultAiMediaSettings()
    mm.analysisProvider = 'minimax'
    mm.providers.minimax.apiKey = 'k'
    expect(activeMediaProvider(withMedia(mm), 'analysis')).toBe('minimax')
    mm.videoAnalysisProvider = 'minimax'
    expect(activeMediaProvider(withMedia(mm), 'video')).toBe('minimax')
    // DeepSeek reads images (V4.1 Flash vision) but takes no video
    const ds = defaultAiMediaSettings()
    ds.analysisProvider = 'deepseek'
    ds.providers.deepseek.apiKey = 'sk-ds'
    expect(activeMediaProvider(withMedia(ds), 'analysis')).toBe('deepseek')
    ds.videoAnalysisProvider = 'deepseek'
    expect(activeMediaProvider(withMedia(ds), 'video')).toBeNull()
    // OpenAI reads images but not video: as the video provider it falls back
    const oa = openaiSettings()
    oa.media!.videoAnalysisProvider = 'openai'
    expect(activeMediaProvider(oa, 'video')).toBeNull()
    oa.media!.videoAnalysisProvider = 'gemini'
    oa.media!.providers.gemini.apiKey = 'AIza'
    expect(activeMediaProvider(oa, 'video')).toBe('gemini')
    expect(activeMediaProvider({ media: undefined }, 'image')).toBeNull()
    expect(
      activeMediaProvider({ media: { imageProvider: 'nope', providers: {} } as never }, 'image'),
    ).toBeNull()
  })

  it('gates tools on a configured BYOK model regardless of old cloud login', () => {
    const legacyCloud = defaultAiSettings()
    expect(imageGenerationAvailable(legacyCloud, true)).toBe(false)
    expect(imageGenerationAvailable(legacyCloud, false)).toBe(false)
    expect(imageGenerationAvailable({ ...legacyCloud, gskToolsEnabled: false }, true)).toBe(false)
    expect(mediaAnalysisAvailable({ ...legacyCloud, gskToolsEnabled: false }, true)).toBe(false)

    const byok = openaiSettings()
    expect(imageGenerationAvailable(byok, false)).toBe(true)
    expect(imageGenerationAvailable({ ...byok, gskToolsEnabled: false }, false)).toBe(true)
    expect(mediaAnalysisAvailable(byok, false)).toBe(true)
    // built-in vendors fall back to their default model; a custom endpoint
    // without a model for one capability disables that tool alone
    const noAnalysis = openaiSettings()
    noAnalysis.media!.providers.openai.analysisModel = ''
    expect(mediaAnalysisAvailable(noAnalysis, false)).toBe(true)
    const custom = defaultAiMediaSettings()
    custom.imageProvider = 'custom'
    custom.analysisProvider = 'custom'
    custom.providers.custom = {
      apiKey: '',
      baseUrl: 'http://localhost:1234/v1',
      imageModel: 'flux',
      analysisModel: '',
    }
    expect(mediaAnalysisAvailable(withMedia(custom), false)).toBe(false)
    expect(imageGenerationAvailable(withMedia(custom), false)).toBe(true)
    expect(imageGenerationAvailable(null, true)).toBe(false)
  })
})
