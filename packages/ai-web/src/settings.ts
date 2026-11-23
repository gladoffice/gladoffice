// SPDX-License-Identifier: Apache-2.0
import { platform } from '@gladoffice/platform'
import type { AgentDomain } from '@gladoffice/platform'
import type { AiConfiguration, Provider } from './types'
import { PROVIDERS } from './types'
import { en } from './locales/en'
import { acpAgent } from './acp-agents'

const STORAGE_KEY = 'gladoffice.ai.configuration.v1'
/** The desktop app's keychain entry for the remembered configuration, keys included. */
const KEYCHAIN_ENTRY = 'ai-configuration'
const VAULT_KEY = '__gladofficeAiSessionVault'
const REVISION_KEY = '__gladofficeAiSessionRevision'
const LISTENERS_KEY = '__gladofficeAiConfigurationListeners'
const ACCESS_LISTENERS_KEY = '__gladofficeAiAccessListeners'
/** The provider vault's key-free state; the generation moves on every provider change. */
export interface AgentAccess {
  generation: number
  available: boolean
}
export type AgentAccessChangeReason = 'configuration' | 'hydration'
type AccessListener = (access: AgentAccess, reason: AgentAccessChangeReason) => void
type VaultHost = typeof globalThis & {
  [VAULT_KEY]?: AiConfiguration | null
  [REVISION_KEY]?: number
  [LISTENERS_KEY]?: Set<() => void>
  [ACCESS_LISTENERS_KEY]?: Set<AccessListener>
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
/** Key-free synchronous view; call getConfiguration once to hydrate saved settings. */
export function getAgentAccess(): AgentAccess {
  const host = vault()
  return { generation: host[REVISION_KEY] ?? 0, available: !!host[VAULT_KEY] }
}
/** Access intent is delivered before any persistence await, unlike settings UI notifications. */
export function onAgentAccessChange(listener: AccessListener): () => void {
  const listeners = (vault()[ACCESS_LISTENERS_KEY] ??= new Set())
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function notifyAccess(host: VaultHost, reason: AgentAccessChangeReason = 'configuration'): void {
  for (const listener of [...(host[ACCESS_LISTENERS_KEY] ?? [])]) {
    try {
      listener({ generation: host[REVISION_KEY] ?? 0, available: !!host[VAULT_KEY] }, reason)
    } catch {
      /* A failing consumer cannot prevent revocation in another session. */
    }
  }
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
/**
 * In the desktop or mobile app (docs/spec/ai.md, Desktop; docs/spec/mobile.md): its
 * keychain and its own requests.
 */
export function isDesktopAi(): boolean {
  return !!platform.network
}

/** In the mobile app (docs/spec/mobile.md): the desktop's AI, worded for a phone. */
export function isMobileAi(): boolean {
  return platform.app === 'mobile'
}

/**
 * The `fetch` for provider requests: the desktop app's own (no browser CORS),
 * else the browser's. Read at each request, so a test's stub applies.
 */
export function providerFetch(): typeof fetch {
  return platform.network?.fetch ?? fetch
}

/** A remembered configuration: in the system keychain on the desktop, else IndexedDB. */
async function readRemembered(): Promise<AiConfiguration | null> {
  const keychain = platform.keychain
  if (!keychain) return platform.settings.get<AiConfiguration | null>(STORAGE_KEY, null)
  const text = await keychain.get(KEYCHAIN_ENTRY)
  if (!text) return null
  try {
    return JSON.parse(text) as AiConfiguration
  } catch {
    return null
  }
}
/** Replace (or, with null, forget) the remembered configuration as a whole. */
async function writeRemembered(configuration: AiConfiguration | null): Promise<void> {
  const keychain = platform.keychain
  if (!keychain) return platform.settings.set(STORAGE_KEY, configuration)
  if (configuration) return keychain.set(KEYCHAIN_ENTRY, JSON.stringify(configuration))
  return keychain.delete(KEYCHAIN_ENTRY)
}

/**
 * Whether Auto thinks, per editor (docs/spec/ai.md, Thinking): where accuracy matters
 * (sums, cleaning, document facts, code) it does; where speed matters it does not.
 */
export const EDITOR_THINKS: Readonly<Record<AgentDomain, boolean>> = Object.freeze({
  sheets: true,
  docs: true,
  pdf: true,
  text: true,
  artboard: false,
  music: false,
  // recipes are expressions and geometry: accuracy matters (docs/spec/scene3d.md)
  scene3d: true,
  // path data, coordinates and keyframes are numbers, like code (docs/spec/svg-editor.md)
  svg: true,
  audio: false,
  image: false,
  // answers from a file's facts (docs/spec/viewers.md, AI)
  viewer: true,
})

/** DeepSeek's own API: it thinks unless told not to (docs/spec/ai.md, Thinking). */
export function isDeepSeekEndpoint(baseUrl: string | undefined): boolean {
  try {
    return new URL(baseUrl ?? '').hostname === 'api.deepseek.com'
  } catch {
    return false
  }
}

/** Custom-endpoint model ids the app knows, with whether they read pictures. */
export const KNOWN_MODEL_PICTURES: Readonly<Record<string, boolean>> = {
  'deepseek-flash': true,
  'deepseek-v4-pro': false,
}
/**
 * Whether the configured model reads pictures (docs/spec/ai.md, Pictures): Anthropic,
 * OpenAI and Gemini models do; a custom endpoint's model as the user ticked it, else as
 * the app knows its id; undefined when nobody said (treated as able).
 */
export function modelReadsPictures(
  configuration: Pick<AiConfiguration, 'provider' | 'model' | 'pictures'>,
): boolean | undefined {
  if (configuration.provider !== 'custom') return true
  return configuration.pictures ?? KNOWN_MODEL_PICTURES[configuration.model.trim()]
}

/**
 * Text-only model ids and a model of the same provider that reads pictures, the ids of the
 * provider presets (docs/spec/ai.md, Review before finishing, Vision proxy).
 */
export const VISION_SIBLINGS: Readonly<Record<string, string>> = {
  'deepseek-v4-pro': 'deepseek-flash',
}
/** The configuration of a text-only model's vision sibling (same key and endpoint), or null. */
export function visionSibling(configuration: AiConfiguration): AiConfiguration | null {
  if (modelReadsPictures(configuration) !== false) return null
  const model = VISION_SIBLINGS[configuration.model.trim()]
  return model ? { ...configuration, model, pictures: true } : null
}

export type AiConfigurationProblem =
  | 'provider'
  | 'key'
  | 'model'
  | 'modelSpaces'
  | 'baseUrl'
  | 'ipv6'
  | 'https'
  | 'endpointParts'
  | 'agent'
/** A rejected setting; the panel shows `problem` in the reader's language. */
export class AiConfigurationError extends Error {
  constructor(readonly problem: AiConfigurationProblem) {
    super(en[`error_${problem}`])
    this.name = 'AiConfigurationError'
  }
}
export function validateConfiguration(value: AiConfiguration): AiConfiguration {
  if (!PROVIDERS.includes(value.provider)) throw new AiConfigurationError('provider')
  // a local agent has no key or model: its own login pays (docs/spec/ai-acp.md, Settings)
  if (value.provider === 'acp') {
    // the agent by its id only: its program is in the user's settings outside the page
    const agent = acpAgent(value.agent)
    if (!agent) throw new AiConfigurationError('agent')
    return {
      provider: 'acp',
      apiKey: '',
      model: '',
      agent: agent.id,
      remember: value.remember === true,
    }
  }
  // copy prompt: nothing is sent, so nothing to configure (docs/spec/ai-copy-prompt.md)
  if (value.provider === 'prompt')
    return { provider: 'prompt', apiKey: '', model: '', remember: value.remember === true }
  if (!value.apiKey.trim()) throw new AiConfigurationError('key')
  if (!value.model.trim()) throw new AiConfigurationError('model')
  if (/\s/.test(value.model.trim())) throw new AiConfigurationError('modelSpaces')
  if (value.provider === 'custom') {
    let url: URL
    try {
      // a pasted request URL is cut back to its base
      url = new URL(
        (value.baseUrl ?? '')
          .trim()
          .replace(/\/+$/, '')
          .replace(/\/chat\/completions$/i, ''),
      )
    } catch {
      throw new AiConfigurationError('baseUrl')
    }
    if (url.protocol === 'http:' && url.hostname === '[::1]') throw new AiConfigurationError('ipv6')
    const loopback = ['localhost', '127.0.0.1'].includes(url.hostname)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
      throw new AiConfigurationError('https')
    if (url.username || url.password || url.search || url.hash)
      throw new AiConfigurationError('endpointParts')
    return {
      provider: value.provider,
      apiKey: value.apiKey.trim(),
      model: value.model.trim(),
      baseUrl: url.href.replace(/\/+$/, ''),
      ...(typeof value.thinking === 'boolean' ? { thinking: value.thinking } : {}),
      ...(typeof value.pictures === 'boolean' ? { pictures: value.pictures } : {}),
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
/**
 * A provider without an endpoint: a local agent or copy prompt. The panel runs on it, and
 * the controls that call a provider directly hide (docs/spec/ai-copy-prompt.md, Hidden).
 */
export const noEndpoint = (provider: Provider | undefined): boolean =>
  provider === 'acp' || provider === 'prompt'
export async function getConfiguration(): Promise<AiConfiguration | null> {
  const host = vault()
  if (host[VAULT_KEY] !== undefined) return copyVault(host)
  const revision = host[REVISION_KEY] ?? 0
  const saved = await readRemembered()
  // A slow persisted read must not resurrect a key the user has just forgotten
  // or replace a newly chosen memory-only key in another editor frame.
  if ((host[REVISION_KEY] ?? 0) !== revision || host[VAULT_KEY] !== undefined)
    return copyVault(host)
  if (!saved) return null
  try {
    const configuration = validateConfiguration(saved)
    if (!configuration.remember) return null
    nextRevision(host)
    host[VAULT_KEY] = configuration
    notifyAccess(host, 'hydration')
    return { ...configuration }
  } catch {
    return null
  }
}
/** Persistence is never implicit; failed removal of an older key is disclosed. */
export async function setConfiguration(input: AiConfiguration): Promise<ConfigurationUpdateResult> {
  const config = validateConfiguration(input)
  const host = vault()
  const previous = copyVault(host)
  const revision = nextRevision(host)
  // A remembered replacement is unavailable until storage acknowledges it. The
  // old provider is revoked now, never after a slow persistence operation.
  host[VAULT_KEY] = config.remember ? null : config
  notifyAccess(host)
  try {
    await writeRemembered(config.remember ? config : null)
  } catch (error) {
    if (config.remember) {
      if ((host[REVISION_KEY] ?? 0) === revision) {
        nextRevision(host)
        host[VAULT_KEY] = previous
        notifyAccess(host)
        notifyChange(host)
      }
      // Storage implementations may echo their input, including the key.
      // eslint-disable-next-line preserve-caught-error -- Storage errors may contain the provider key.
      throw new Error(
        error instanceof DOMException && error.name === 'QuotaExceededError'
          ? 'Quota exceeded. AI settings could not be stored.'
          : 'AI settings could not be stored.',
      )
    }
    notifyChange(host)
    return {
      configuration: { ...config },
      warning: en.sessionNotStored,
    }
  }
  if ((host[REVISION_KEY] ?? 0) === revision) {
    if (config.remember) nextRevision(host)
    host[VAULT_KEY] = config
    if (config.remember) notifyAccess(host)
  }
  notifyChange(host)
  return { configuration: { ...config } }
}
export async function forgetConfiguration(): Promise<ForgetConfigurationResult> {
  const host = vault()
  nextRevision(host)
  // Revocation takes effect immediately, even while storage is blocked or a
  // prior settings read/write is pending. Null also suppresses future reloads.
  host[VAULT_KEY] = null
  notifyAccess(host)
  notifyChange(host)
  try {
    await writeRemembered(null)
    return {}
  } catch {
    return {
      warning: en.forgetPartial,
    }
  }
}

// ---- per-editor instructions (docs/spec/ai.md, Instructions) ----

const INSTRUCTIONS_KEY = 'gladoffice.ai.instructions.v1'
/** The editors that take their own instructions: `EditorKind` of `@gladoffice/platform`. */
export const INSTRUCTION_EDITORS = [
  'docs',
  'sheets',
  'slides',
  'pdf',
  'design',
  'code',
  'music',
  'svg',
  'scene3d',
] as const
export type InstructionEditor = (typeof INSTRUCTION_EDITORS)[number]
/** The longest instructions one editor keeps. */
export const MAX_INSTRUCTIONS = 4000
export type AiInstructions = Partial<Record<InstructionEditor, string>>

/**
 * The user's standing instructions per editor, stored like the other settings (in this
 * browser, without the key, whether or not Remember is ticked). Empty when none.
 */
export async function getInstructions(): Promise<AiInstructions> {
  const saved = await platform.settings.get<unknown>(INSTRUCTIONS_KEY, null)
  const instructions: AiInstructions = {}
  if (!saved || typeof saved !== 'object') return instructions
  for (const editor of INSTRUCTION_EDITORS) {
    const text = (saved as Record<string, unknown>)[editor]
    if (typeof text === 'string' && text.trim())
      instructions[editor] = text.trim().slice(0, MAX_INSTRUCTIONS)
  }
  return instructions
}
/** Replace one editor's instructions; empty text removes them. */
export async function setInstructions(editor: InstructionEditor, text: string): Promise<void> {
  if (!INSTRUCTION_EDITORS.includes(editor)) throw new AiConfigurationError('provider')
  const instructions = await getInstructions()
  const kept = text.trim().slice(0, MAX_INSTRUCTIONS)
  if (kept) instructions[editor] = kept
  else delete instructions[editor]
  await platform.settings.set(INSTRUCTIONS_KEY, instructions)
}
/**
 * The system prompt section for one editor's instructions, or '' without any. It sits
 * after the editor's prompt and before the date, so it stays in the cached prefix.
 */
export async function instructionsPrompt(editor: string): Promise<string> {
  if (!(INSTRUCTION_EDITORS as readonly string[]).includes(editor)) return ''
  const text = (await getInstructions())[editor as InstructionEditor]
  return text
    ? `\n\nThe user's standing instructions for this editor (from AI settings; follow them unless the user asks otherwise in this conversation):\n${text}`
    : ''
}

// ---- Review before finishing (docs/spec/ai.md, Style and self-review in the dock) ----

const REVIEW_KEY = 'gladoffice.ai.review.v1'
/** Whether runs in the visual editors review their result before finishing; on by default. */
export async function getReview(): Promise<boolean> {
  return (await platform.settings.get<unknown>(REVIEW_KEY, null)) !== false
}
/** Stored per browser with the other AI settings, without the key. */
export async function setReview(on: boolean): Promise<void> {
  await platform.settings.set(REVIEW_KEY, on)
}
