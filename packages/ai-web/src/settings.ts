// SPDX-License-Identifier: Apache-2.0
import { platform } from '@gladoffice/platform'
import type { AiConfiguration } from './types'
import { PROVIDERS } from './types'

const STORAGE_KEY = 'gladoffice.ai.configuration.v1'
const VAULT_KEY = '__gladofficeAiSessionVault'
type VaultHost = typeof globalThis & { [VAULT_KEY]?: AiConfiguration | null }

/** Same-origin editor frames share only this in-memory vault. Keys never use postMessage. */
function vault(): VaultHost {
  if (typeof window !== 'undefined') {
    try {
      if (window.top?.location.origin === window.location.origin)
        return window.top as unknown as VaultHost
    } catch {
      /* A sandboxed embedding gets its own session. */
    }
  }
  return globalThis as VaultHost
}
export function validateConfiguration(value: AiConfiguration): AiConfiguration {
  if (!PROVIDERS.includes(value.provider)) throw new Error('Choose a supported AI provider.')
  if (!value.apiKey.trim()) throw new Error('Enter your own API key.')
  if (!value.model.trim()) throw new Error('Enter a model ID from your provider.')
  if (/\s/.test(value.model.trim())) throw new Error('A model ID cannot contain spaces.')
  if (value.provider === 'custom') {
    let url: URL
    try {
      url = new URL(value.baseUrl ?? '')
    } catch {
      throw new Error('Enter the full custom API base URL.')
    }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
      throw new Error('Custom endpoints must use HTTPS (or HTTP on localhost).')
    if (url.username || url.password || url.search || url.hash)
      throw new Error('The endpoint cannot contain credentials, query parameters, or a fragment.')
    return {
      provider: value.provider,
      apiKey: value.apiKey.trim(),
      model: value.model.trim(),
      baseUrl: url.href.replace(/\/+$/, ''),
      remember: value.remember === true,
    }
  }
  return {
    provider: value.provider,
    apiKey: value.apiKey.trim(),
    model: value.model.trim(),
    remember: value.remember === true,
  }
}
export async function getConfiguration(): Promise<AiConfiguration | null> {
  const host = vault()
  if (host[VAULT_KEY] !== undefined) return host[VAULT_KEY] ? { ...host[VAULT_KEY] } : null
  const saved = await platform.settings.get<AiConfiguration | null>(STORAGE_KEY, null)
  if (!saved) return null
  try {
    const configuration = validateConfiguration(saved)
    if (!configuration.remember) return null
    host[VAULT_KEY] = configuration
    return { ...configuration }
  } catch {
    return null
  }
}
/** Persistence is never implicit. Unchecking remember also removes an older remembered key. */
export async function setConfiguration(input: AiConfiguration): Promise<AiConfiguration> {
  const config = validateConfiguration(input)
  await platform.settings.set(STORAGE_KEY, config.remember ? config : null)
  vault()[VAULT_KEY] = config
  return { ...config }
}
export async function forgetConfiguration(): Promise<void> {
  await platform.settings.set(STORAGE_KEY, null)
  vault()[VAULT_KEY] = null
}
