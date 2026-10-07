// SPDX-License-Identifier: Apache-2.0
/** Browser-build metadata only. No imports of desktop protocols, proxy catalogs,
 * native sessions, sign-in state, search backends, or credential persistence. */
import type {
  AiProviderConfig,
  AiProviderId,
  AiProviderMeta,
  AiSettings,
  AiMediaProviderMeta,
  AiSearchProviderMeta,
} from './types'
export type {
  AiProviderConfig,
  AiProviderId,
  AiProviderMeta,
  AiSettings,
  CodexModelCatalog,
} from './types'

type BrowserProvider = 'anthropic' | 'openai' | 'gemini' | 'custom'
const SUPPORTED: readonly BrowserProvider[] = ['anthropic', 'openai', 'gemini', 'custom']
export const AI_PROVIDERS: AiProviderMeta[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    models: [],
    defaultModel: '',
    keyPlaceholder: 'Your Anthropic API key',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    models: [],
    defaultModel: '',
    keyPlaceholder: 'Your OpenAI API key',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    models: [],
    defaultModel: '',
    keyPlaceholder: 'Your Gemini API key',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-compatible',
    models: [],
    defaultModel: '',
    keyPlaceholder: 'Your endpoint API key',
    needsBaseUrl: true,
  },
]
/** Preserve the renderer interface, never silently select a proxy or account provider. */
export function activeProvider(settings: Pick<AiSettings, 'provider'>): BrowserProvider {
  return SUPPORTED.includes(settings.provider as BrowserProvider)
    ? (settings.provider as BrowserProvider)
    : 'openai'
}
/** Search/media transports are not implemented by the browser bridge. */
export function cloudToolsEnabled(_settings?: unknown): boolean {
  return false
}
export function imageGenerationAvailable(..._options: unknown[]): boolean {
  return false
}
export function mediaAnalysisAvailable(..._options: unknown[]): boolean {
  return false
}
export const AI_MEDIA_PROVIDERS: AiMediaProviderMeta[] = []
export const AI_SEARCH_PROVIDERS: AiSearchProviderMeta[] = []
export const DEFAULT_MAX_OUTPUT_TOKENS = 4096
export const MIN_MAX_OUTPUT_TOKENS = 1
export const MAX_MAX_OUTPUT_TOKENS = 65536
export function clampMaxOutputTokens(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_MAX_OUTPUT_TOKENS, Math.max(MIN_MAX_OUTPUT_TOKENS, Math.floor(value)))
    : DEFAULT_MAX_OUTPUT_TOKENS
}
export function defaultAiSettings(): AiSettings {
  return {
    provider: 'openai',
    providers: Object.fromEntries(
      SUPPORTED.map((provider) => [provider, { apiKey: '', model: '' }]),
    ),
    gskToolsEnabled: false,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
  } as AiSettings
}
/** Conservative model exceptions; custom endpoints remain explicitly unverified. */
export function modelLacksVision(model: string): boolean {
  return /(^|\/)(?:text-|gpt-3\.5|o1-mini|o1-preview)/i.test(model)
}
export function getProviderAdapter(provider: AiProviderId) {
  const meta = AI_PROVIDERS.find((item) => item.id === provider)
  if (!meta)
    throw new Error(
      'This provider is unavailable in the browser. Choose a direct BYOK provider in AI settings.',
    )
  return {
    meta,
    capabilities: { auth: 'api-key' as const, vision: provider !== 'custom' },
    resolveEndpoint(config: AiProviderConfig) {
      if (provider === 'anthropic')
        return { protocol: 'anthropic' as const, baseUrl: 'https://api.anthropic.com' }
      if (provider === 'gemini')
        return {
          protocol: 'gemini' as const,
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        }
      if (provider === 'openai')
        return {
          protocol: 'openai-compatible' as const,
          baseUrl: 'https://api.openai.com/v1',
          useMaxCompletionTokens: true,
        }
      let url: URL
      try {
        url = new URL(config.baseUrl ?? '')
      } catch {
        throw new Error('A custom provider requires a full API base URL.')
      }
      if (url.protocol === 'http:' && url.hostname === '[::1]')
        throw new Error(
          'For local HTTP endpoints, use http://localhost or http://127.0.0.1. IPv6 HTTP is blocked by the browser security policy.',
        )
      const local = ['localhost', '127.0.0.1'].includes(url.hostname)
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
        throw new Error('Custom providers require HTTPS or local HTTP.')
      if (url.username || url.password || url.search || url.hash)
        throw new Error(
          'Custom provider URLs cannot include credentials, query parameters, or fragments.',
        )
      return { protocol: 'openai-compatible' as const, baseUrl: url.href.replace(/\/+$/, '') }
    },
  }
}
