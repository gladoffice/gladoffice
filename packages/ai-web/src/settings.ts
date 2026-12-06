// SPDX-License-Identifier: Apache-2.0
import { platform } from '@gladoffice/platform'
import type { AgentDomain } from '@gladoffice/platform'
import type { AiConfiguration, Provider } from './types'
import { PROVIDERS } from './types'
import { en } from './locales/en'
import { acpAgent } from './acp-agents'
import {
  session,
  type AccessListener,
  type AgentAccess,
  type AgentAccessChangeReason,
} from './settings-session'

const STORAGE_KEY = 'gladoffice.ai.configuration'
/** The settings revision all windows share (storedRevision). */
const REVISION_KEY = 'gladoffice.ai.revision'
/** The desktop app's keychain entry for the remembered configuration, keys included. */
const KEYCHAIN_ENTRY = 'ai-configuration'
/** Where the shell offers its AI to its editor frames: key-free calls, never the key. */
const SHELL_KEY = '__gladofficeAiShell'
/**
 * What an editor frame's configuration carries instead of the key: the shell puts the
 * real key into the request headers itself (`shellFetch`), so it never reaches a frame.
 */
export const KEY_HELD_BY_SHELL = 'gladoffice-key-held-by-the-shell'
export type { AgentAccess, AgentAccessChangeReason } from './settings-session'

export interface ConfigurationUpdateResult {
  configuration: AiConfiguration
  warning?: string
  /** another window's save or Forget overtook this save: nothing was stored */
  dropped?: true
}
export interface ForgetConfigurationResult {
  warning?: string
}

/**
 * The shell's AI as its editor frames reach it (docs/spec/ai.md, Keys stay in the shell):
 * the key-free view, changes and requests the shell sends with the key. Nothing here
 * returns the key.
 */
interface AiShell {
  access(): AgentAccess
  onAccessChange(listener: AccessListener): () => void
  onChange(listener: () => void): () => void
  configuration(): Promise<AiConfiguration | null>
  set(input: AiConfiguration): Promise<ConfigurationUpdateResult>
  forget(): Promise<ForgetConfigurationResult>
  fetch(url: string, init?: RequestInit): Promise<Response>
}
type ShellHost = Window & { [SHELL_KEY]?: AiShell }

/** The top page when this page is a same-origin frame of it (an editor frame); else null. */
function shellHost(): ShellHost | null {
  if (typeof window === 'undefined') return null
  try {
    const top = window.top
    if (top && top !== window && top.location.origin === window.location.origin)
      return top as ShellHost
  } catch {
    /* a frame of another origin, or sandboxed: its own session */
  }
  return null
}

/** The shell's AI, once the shell has loaded this module (it does after its first paint). */
async function shellAi(host: ShellHost): Promise<AiShell | null> {
  for (let wait = 0; wait < 200; wait++) {
    const shell = host[SHELL_KEY]
    if (shell) return shell
    await new Promise((done) => setTimeout(done, 50))
  }
  return null
}

/** A copy for an editor frame: everything but the key. */
const keyFree = (configuration: AiConfiguration): AiConfiguration => ({
  ...configuration,
  apiKey: configuration.apiKey ? KEY_HELD_BY_SHELL : '',
})

function nextRevision(): number {
  return (session.revision += 1)
}
function copyVault(): AiConfiguration | null {
  return session.configuration ? { ...session.configuration } : null
}

/** Key-free synchronous view; call getConfiguration once to hydrate saved settings. */
export function getAgentAccess(): AgentAccess {
  const host = shellHost()
  if (host) return host[SHELL_KEY]?.access() ?? { generation: 0, available: false }
  return localAccess()
}
/** Available only with a usable configuration: a key that failed its test sends nothing. */
function localAccess(): AgentAccess {
  return { generation: session.revision, available: usableConfiguration(session.configuration) }
}
/** Subscribes now in the shell, or as soon as the shell offers its AI in a frame. */
function subscribe<L>(
  local: Set<L>,
  listener: L,
  remote: (shell: AiShell) => () => void,
): () => void {
  const host = shellHost()
  if (!host) {
    local.add(listener)
    return () => local.delete(listener)
  }
  let stop: (() => void) | undefined
  let stopped = false
  const attach = (shell: AiShell | null) => {
    if (shell && !stopped) stop = remote(shell)
  }
  const shell = host[SHELL_KEY]
  if (shell) attach(shell)
  else void shellAi(host).then(attach)
  return () => {
    stopped = true
    stop?.()
  }
}
/** Access intent is delivered before any persistence await, unlike settings UI notifications. */
export function onAgentAccessChange(listener: AccessListener): () => void {
  return subscribe(session.accessListeners, listener, (shell) => shell.onAccessChange(listener))
}
function notifyAccess(reason: AgentAccessChangeReason = 'configuration'): void {
  for (const listener of [...session.accessListeners]) {
    try {
      listener(localAccess(), reason)
    } catch {
      /* A failing consumer cannot prevent revocation in another session. */
    }
  }
}
/** Called after a key is saved or forgotten in the shell or any of its editor frames. */
export function onConfigurationChange(listener: () => void): () => void {
  return subscribe(session.listeners, listener, (shell) => shell.onChange(listener))
}
function notifyChange(): void {
  for (const listener of [...session.listeners]) {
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
  // an editor frame holds no key: the shell sends its requests (Keys stay in the shell)
  const host = shellHost()
  if (host)
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const shell = await shellAi(host)
      if (!shell) throw new TypeError('The AI is not available.')
      return shell.fetch(String(input instanceof Request ? input.url : input), init)
    }) as typeof fetch
  return platform.network?.fetch ?? fetch
}

/** The origin a configuration's requests go to; null without an endpoint. */
export function providerOrigin(configuration: AiConfiguration): string | null {
  switch (configuration.provider) {
    case 'anthropic':
      return 'https://api.anthropic.com'
    case 'openai':
      return 'https://api.openai.com'
    case 'gemini':
      return 'https://generativelanguage.googleapis.com'
    case 'custom':
      try {
        return new URL(configuration.baseUrl ?? '').origin
      } catch {
        return null
      }
    default:
      return null
  }
}

/**
 * A request from an editor frame, sent by the shell: only to the configured provider's
 * origin, with the key put into the headers here. The frame gets the response, never the key.
 */
async function shellFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const configuration = session.configuration
  const origin = configuration && providerOrigin(configuration)
  let target: URL
  try {
    target = new URL(url)
  } catch {
    throw new TypeError('Refused a request to an invalid address.')
  }
  if (!configuration || !origin || target.origin !== origin)
    throw new TypeError('Refused a request to another address than the AI provider.')
  // a key that failed its connection test sends nothing (docs/spec/ai.md, Usable configuration)
  if (!usableConfiguration(configuration))
    throw new TypeError('Refused a request: the AI settings have not passed their test.')
  const headers: Record<string, string> = {}
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value.replaceAll(KEY_HELD_BY_SHELL, configuration.apiKey)
  })
  return providerFetch()(target.href, {
    ...init,
    headers,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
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
  // the shell conversation answers where things are and how to do them (shell.md, Agent dock)
  shell: false,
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
      ...verifiedOf(value),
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
      ...verifiedOf(value),
      remember: value.remember === true,
    }
  }
  return {
    provider: value.provider,
    apiKey: value.apiKey.trim(),
    model: value.model.trim(),
    ...verifiedOf(value),
    remember: value.remember === true,
  }
}
/** `verified` is kept only as `true` (docs/spec/ai.md, Usable configuration). */
const verifiedOf = (value: AiConfiguration): { verified?: true } =>
  value.verified === true ? { verified: true } : {}
/**
 * Whether a configuration is usable (docs/spec/ai.md, Usable configuration): Copy prompt
 * always; a key or a local agent once it passed its connection test.
 */
export function usableConfiguration(configuration: AiConfiguration | null | undefined): boolean {
  if (!configuration) return false
  return configuration.provider === 'prompt' || configuration.verified === true
}
/**
 * A provider without an endpoint: a local agent or copy prompt. The panel runs on it, and
 * the controls that call a provider directly hide (docs/spec/ai-copy-prompt.md, Hidden).
 */
export const noEndpoint = (provider: Provider | undefined): boolean =>
  provider === 'acp' || provider === 'prompt'
// ---- the windows of one browser (docs/spec/ai.md, Use these settings runs the connection test)
// The remembered configuration and its revision live together in the settings store: a save
// and a Forget move the revision in the same transaction that writes the key, a save prepared
// before another window's change is dropped, and every other window drops its key at once.

/**
 * Whether this page keeps the shared revision: the shell, with a transactional settings
 * store (the browser's IndexedDB). The desktop and mobile apps keep the key in the keychain
 * and have one window; an editor frame asks the shell.
 */
const sharedRevision = (): boolean =>
  !shellHost() && !platform.keychain && typeof platform.settings.swap === 'function'
/** What this window last saw of the stored revision; undefined until first read. */
let seenRevision: number | undefined
/** The stored revision as stored (undefined before the first save); throws when storage does. */
const readStoredRevision = (): Promise<unknown> =>
  platform.settings.get<unknown>(REVISION_KEY, undefined)
/** The stored settings revision, for a save prepared now (`setConfiguration`'s `revision`). */
export async function storedRevision(): Promise<number> {
  if (!sharedRevision()) return 0
  return Number(await readStoredRevision().catch(() => 0)) || 0
}
/** Tells the other windows a save or Forget happened; null where there is no channel. */
const channel = (() => {
  if (typeof BroadcastChannel !== 'function' || shellHost()) return null
  const opened = new BroadcastChannel('gladoffice-ai')
  opened.addEventListener('message', () => void syncWithOtherWindows())
  ;(opened as { unref?: () => void }).unref?.()
  return opened
})()
if (channel && typeof window !== 'undefined')
  window.addEventListener('focus', () => void syncWithOtherWindows())
/**
 * Stores `value` (null forgets) and moves the revision in one transaction; false when
 * `expected` is given and the stored revision moved since (another window's change won).
 * The desktop and mobile apps keep the key in the keychain and have one window.
 */
async function commitStored(value: AiConfiguration | null, expected?: number): Promise<boolean> {
  if (!sharedRevision()) {
    await writeRemembered(value)
    return true
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const raw = await readStoredRevision()
    const current = Number(raw) || 0
    if (expected !== undefined && current !== expected) return false
    const writes = { [REVISION_KEY]: current + 1, [STORAGE_KEY]: value }
    if (await platform.settings.swap!(REVISION_KEY, raw, writes)) {
      seenRevision = current + 1
      channel?.postMessage('changed')
      return true
    }
    if (expected !== undefined) return false
  }
  throw new Error('AI settings could not be stored.')
}
/**
 * Before a keyed request, and when another window says so: a stored revision this window has
 * not seen means another window saved or forgot. The key held here is dropped at once (its
 * requests abort), then the stored configuration is read again.
 */
export async function syncWithOtherWindows(): Promise<void> {
  if (!sharedRevision()) return
  // storage blocked: no other window can have stored anything this window could read
  const current = Number(await readStoredRevision().catch(() => seenRevision)) || 0
  if (seenRevision === undefined || current === seenRevision) {
    seenRevision ??= current
    return
  }
  seenRevision = current
  const revision = nextRevision()
  session.configuration = null
  notifyAccess()
  let saved: AiConfiguration | null
  try {
    const read = await readRemembered()
    saved = read && validateConfiguration(read)
  } catch {
    saved = null
  }
  if (session.revision !== revision) return
  if (saved?.remember) {
    nextRevision()
    session.configuration = saved
    notifyAccess()
  }
  notifyChange()
}
/**
 * The one gate of a keyed request outside a conversation (a template choice, a semantic
 * export): `request` runs only with a usable configuration, read fresh now, and its signal
 * aborts when the settings change, in this window or another. It listens before it reads,
 * so a change during the read stops it before it starts. Null without a usable configuration.
 */
export async function withUsableConfiguration<T>(
  request: (configuration: AiConfiguration, signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  const controller = new AbortController()
  const stop = onAgentAccessChange(() => controller.abort())
  try {
    await syncWithOtherWindows()
    const configuration = await getConfiguration()
    if (controller.signal.aborted || !usableConfiguration(configuration)) return null
    return await request(configuration!, controller.signal)
  } finally {
    stop()
  }
}
export async function getConfiguration(): Promise<AiConfiguration | null> {
  const host = shellHost()
  if (host) return (await shellAi(host))?.configuration() ?? null
  if (session.configuration !== undefined) return copyVault()
  const revision = session.revision
  // the revision first: a change after it is one this window has not seen
  const stored = sharedRevision() ? await storedRevision() : 0
  const saved = await readRemembered()
  seenRevision ??= stored
  // A slow persisted read must not resurrect a key the user has just forgotten
  // or replace a newly chosen memory-only key.
  if (session.revision !== revision || session.configuration !== undefined) return copyVault()
  if (!saved) return null
  try {
    const configuration = validateConfiguration(saved)
    if (!configuration.remember) return null
    nextRevision()
    session.configuration = configuration
    notifyAccess('hydration')
    return { ...configuration }
  } catch {
    return null
  }
}
/**
 * Persistence is never implicit; failed removal of an older key is disclosed. With
 * `revision` (`storedRevision()` read when the save was prepared), a save another window's
 * change overtook is dropped: `dropped`, and this window takes the stored settings.
 */
export async function setConfiguration(
  input: AiConfiguration,
  options: { revision?: number } = {},
): Promise<ConfigurationUpdateResult> {
  const host = shellHost()
  if (host) {
    const shell = await shellAi(host)
    if (!shell) throw new Error('AI settings could not be stored.')
    return shell.set(input)
  }
  const config = validateConfiguration(input)
  const previous = copyVault()
  const revision = nextRevision()
  // A remembered replacement is unavailable until storage acknowledges it. The
  // old provider is revoked now, never after a slow persistence operation.
  session.configuration = config.remember ? null : config
  notifyAccess()
  try {
    if (!(await commitStored(config.remember ? config : null, options.revision))) {
      if (session.revision === revision) session.configuration = null
      // this window takes whatever the winning change stored
      seenRevision = -1
      await syncWithOtherWindows()
      return { configuration: { ...config }, dropped: true }
    }
  } catch (error) {
    if (config.remember) {
      if (session.revision === revision) {
        nextRevision()
        session.configuration = previous
        notifyAccess()
        notifyChange()
      }
      // Storage implementations may echo their input, including the key.
      // eslint-disable-next-line preserve-caught-error -- Storage errors may contain the provider key.
      throw new Error(
        error instanceof DOMException && error.name === 'QuotaExceededError'
          ? 'Quota exceeded. AI settings could not be stored.'
          : 'AI settings could not be stored.',
      )
    }
    notifyChange()
    return {
      configuration: { ...config },
      warning: en.sessionNotStored,
    }
  }
  if (session.revision === revision) {
    if (config.remember) nextRevision()
    session.configuration = config
    if (config.remember) notifyAccess()
  }
  notifyChange()
  return { configuration: { ...config } }
}
export async function forgetConfiguration(): Promise<ForgetConfigurationResult> {
  const host = shellHost()
  if (host) return (await shellAi(host))?.forget() ?? {}
  nextRevision()
  // Revocation takes effect immediately, even while storage is blocked or a
  // prior settings read/write is pending. Null also suppresses future reloads.
  session.configuration = null
  notifyAccess()
  notifyChange()
  try {
    await commitStored(null)
    return {}
  } catch {
    return {
      warning: en.forgetPartial,
    }
  }
}

/**
 * The shell offers its AI to its same-origin editor frames, key-free (docs/spec/ai.md,
 * Keys stay in the shell). The property can be neither replaced nor removed, and what it
 * holds returns no key.
 */
function offerToFrames(): void {
  if (typeof window === 'undefined' || shellHost() || Object.hasOwn(window, SHELL_KEY)) return
  const shell: AiShell = Object.freeze({
    access: getAgentAccess,
    onAccessChange: onAgentAccessChange,
    onChange: onConfigurationChange,
    configuration: async () => {
      const configuration = await getConfiguration()
      return configuration && keyFree(configuration)
    },
    set: async (given: AiConfiguration) => {
      // one plain copy, read once: the check and the save see the same values
      const input = JSON.parse(JSON.stringify(given)) as AiConfiguration
      // a frame re-saving what it was given keeps the key the shell holds, for the same
      // provider origin only: a key never moves to another provider or endpoint
      let apiKey = input.apiKey
      const held = session.configuration
      if (apiKey === KEY_HELD_BY_SHELL) {
        const origin = held && providerOrigin(held)
        if (!held || !origin || providerOrigin(input) !== origin)
          throw new AiConfigurationError('key')
        apiKey = held.apiKey
      }
      // only the shell's own test verifies: a frame's `verified` stands only for exactly the
      // provider, address, model and key the shell holds verified now
      const target = (c: AiConfiguration) =>
        JSON.stringify([c.provider, c.baseUrl, c.model, c.agent, c.apiKey])
      const verified =
        input.verified === true &&
        !!held &&
        usableConfiguration(held) &&
        target(held) === target({ ...input, apiKey })
      const { verified: _given, ...rest } = input
      const result = await setConfiguration({
        ...rest,
        apiKey,
        ...(verified ? { verified: true } : {}),
      })
      return { ...result, configuration: keyFree(result.configuration) }
    },
    forget: forgetConfiguration,
    fetch: shellFetch,
  })
  Object.defineProperty(window, SHELL_KEY, { value: shell })
}
offerToFrames()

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
