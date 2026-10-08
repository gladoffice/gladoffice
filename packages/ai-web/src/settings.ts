// SPDX-License-Identifier: Apache-2.0
import { platform } from '@gladoffice/platform'
import type { AiConfiguration } from './types'
import { PROVIDERS } from './types'

const STORAGE_KEY = 'gladoffice.ai.configuration.v1'
const VAULT_KEY = '__gladofficeAiSessionVault'
const REVISION_KEY = '__gladofficeAiSessionRevision'
const LISTENERS_KEY = '__gladofficeAiConfigurationListeners'
type VaultHost = typeof globalThis & {
  [VAULT_KEY]?: AiConfiguration | null
  [REVISION_KEY]?: number
  [LISTENERS_KEY]?: Set<() => void>
}
export interface ConfigurationUpdateResult {
  configuration: AiConfiguration
  warning?: string
}
export interface ForgetConfigurationResult {
  warning?: string
}

function nextRevision(host: VaultHost): number {
  return (host[REVISION_KEY] = (host[REVISION_KEY] ?? 0) + 1)
}
function copyVault(host: VaultHost): AiConfiguration | null {
  const configuration = host[VAULT_KEY]
  return configuration ? { ...configuration } : null
}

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
/** Called after a key is saved or forgotten in any same-origin frame. */
export function onConfigurationChange(listener: () => void): () => void {
  const listeners = (vault()[LISTENERS_KEY] ??= new Set())
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function notifyChange(host: VaultHost): void {
  for (const listener of [...(host[LISTENERS_KEY] ?? [])]) {
    try {
      listener()
    } catch {
      /* One frame's listener cannot stop the others from hearing about it. */
    }
  }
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
    if (url.protocol === 'http:' && url.hostname === '[::1]')
      throw new Error(
        'For local HTTP endpoints, use http://localhost or http://127.0.0.1. IPv6 HTTP is blocked by the browser security policy.',
      )
    const loopback = ['localhost', '127.0.0.1'].includes(url.hostname)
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
  if (host[VAULT_KEY] !== undefined) return copyVault(host)
  const revision = host[REVISION_KEY] ?? 0
  const saved = await platform.settings.get<AiConfiguration | null>(STORAGE_KEY, null)
  // A slow persisted read must not resurrect a key the user has just forgotten
  // or replace a newly chosen memory-only key in another editor frame.
  if ((host[REVISION_KEY] ?? 0) !== revision || host[VAULT_KEY] !== undefined)
    return copyVault(host)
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
/** Persistence is never implicit; failed removal of an older key is disclosed. */
export async function setConfiguration(input: AiConfiguration): Promise<ConfigurationUpdateResult> {
  const config = validateConfiguration(input)
  const host = vault()
  const revision = nextRevision(host)
  if (!config.remember) host[VAULT_KEY] = config
  try {
    await platform.settings.set(STORAGE_KEY, config.remember ? config : null)
  } catch (error) {
    if (config.remember) throw error
    notifyChange(host)
    return {
      configuration: { ...config },
      warning:
        'Ready for this session. The new key was not stored, but a previously saved key may remain in browser storage and return after reload. Clear this site’s data in browser settings to remove it.',
    }
  }
  if ((host[REVISION_KEY] ?? 0) === revision) host[VAULT_KEY] = config
  notifyChange(host)
  return { configuration: { ...config } }
}
export async function forgetConfiguration(): Promise<ForgetConfigurationResult> {
  const host = vault()
  nextRevision(host)
  // Revocation takes effect immediately, even while storage is blocked or a
  // prior settings read/write is pending. Null also suppresses future reloads.
  host[VAULT_KEY] = null
  notifyChange(host)
  try {
    await platform.settings.set(STORAGE_KEY, null)
    return {}
  } catch {
    return {
      warning:
        'The key is disabled for this page, but a previously saved key may remain in browser storage. Clear this site’s data in browser settings to remove it.',
    }
  }
}
