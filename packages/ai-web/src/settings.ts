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
/**
 * Told when the key is forgotten, here or in another window (the shell's key form empties its
 * key field and drops a save or test still pending).
 */
export function onRevoked(listener: () => void): () => void {
  session.revokedListeners.add(listener)
  return () => session.revokedListeners.delete(listener)
}
function notifyRevoked(): void {
  for (const listener of [...session.revokedListeners]) {
    try {
      listener()
    } catch {
      /* one listener cannot keep the others from hearing it */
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

/** The `fetch` for provider requests: `keyedFetch` (docs/spec/ai.md, Keys stay in the shell). */
export function providerFetch(): typeof fetch {
  return keyedFetch as typeof fetch
}
/** Whether headers (read once, as a `Headers`) carry the held key's placeholder. */
const heldKeyIn = (headers: Headers): boolean => {
  let held = false
  headers.forEach((value) => {
    if (value.includes(KEY_HELD_BY_SHELL)) held = true
  })
  return held
}
/** Whether `text` repeats `key`, as written or once a JSON answer (or SSE event) is decoded. */
function echoes(text: string, key: string): boolean {
  if (!key || text.includes(key)) return !!key
  const found = (value: unknown): boolean =>
    typeof value === 'string'
      ? value.includes(key)
      : !!value &&
        typeof value === 'object' &&
        Object.entries(value).some(([name, child]) => name.includes(key) || found(child))
  for (const piece of [text, ...text.split('\n').map((line) => line.replace(/^data:\s*/, ''))]) {
    try {
      if (found(JSON.parse(piece))) return true
    } catch {
      /* not JSON */
    }
  }
  return false
}
/**
 * Every keyed request goes here (docs/spec/ai.md, Keys stay in the shell). The code that
 * builds a request holds only the key-free configuration (`getConfiguration`), whose key is
 * `KEY_HELD_BY_SHELL`; this puts the key in right before the request is sent: a remembered
 * key read from its store now (one forgotten or replaced in another window is not sent), a
 * memory-only key from this window (per window by design). Only to that key's provider
 * origin, and only while its configuration is usable. A request without the placeholder
 * carries a key the user typed and has not saved (a connection test) and goes as it is. An
 * editor frame sends through the shell. The desktop app's own `fetch` (no browser CORS),
 * else the browser's, read at each request so a test's stub applies.
 */
export async function keyedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  /**
   * `test`: the shell's own connection test, which may try a held key that has not passed
   * yet. `frame`: an editor frame's request, whose answer the shell reads whole and refuses
   * if it repeats the key (a frame's own echo check knows only the placeholder).
   */
  mode: 'request' | 'test' | 'frame' = 'request',
): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  // the headers are read once: every check below sees the same ones
  const given = new Headers(init.headers)
  const host = shellHost()
  if (host) {
    const shell = await shellAi(host)
    if (!shell) throw new TypeError('The AI is not available.')
    return shell.fetch(url, { ...init, headers: given })
  }
  const send = platform.network?.fetch ?? fetch
  if (!heldKeyIn(given)) return send(url, { ...init, headers: given })
  let target: URL
  try {
    target = new URL(url)
  } catch {
    throw new TypeError('Refused a request to an invalid address.')
  }
  const configuration = await currentKey()
  const origin = configuration && providerOrigin(configuration)
  if (!configuration || !origin || target.origin !== origin)
    throw new TypeError('Refused a request to another address than the AI provider.')
  // a key that failed its connection test sends nothing but a new test (docs/spec/ai.md,
  // Usable configuration)
  if (mode !== 'test' && !usableConfiguration(configuration))
    throw new TypeError('Refused a request: the AI settings have not passed their test.')
  const headers: Record<string, string> = {}
  given.forEach((value, name) => {
    // a function: a key such as `a-$&-b` goes in as it is, never as a replacement pattern
    headers[name] = value.replaceAll(KEY_HELD_BY_SHELL, () => configuration.apiKey)
  })
  const response = await send(target.href, {
    ...init,
    headers,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  if (mode !== 'frame') return response
  const text = await response.text()
  if (echoes(text, configuration.apiKey))
    throw new TypeError('Refused an answer that repeats the key.')
  return new Response(text, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}
/**
 * The configuration whose key a request may carry now: a memory-only one as this window holds
 * it; a remembered one as its store holds it. A store that cannot be read, or that holds
 * another key than this window, sends nothing; this window then takes what is stored.
 */
async function currentKey(): Promise<AiConfiguration | null> {
  if (session.configuration === undefined) await vaultConfiguration()
  const held = session.configuration
  if (!held?.remember) return held ?? null
  let stored: AiConfiguration | null
  try {
    const read = await readRemembered()
    stored = read && validateConfiguration(read)
  } catch {
    // unreadable now (a locked keychain): this request goes without a key; the next reads again
    return null
  }
  if (session.configuration !== held) return null
  // the whole configuration, not only the key: another provider, address or model saved in
  // another window (with the same key) sends nothing until this window has taken it
  if (stored?.remember && sameConfiguration(stored, held)) return held
  takeStored(stored?.remember ? stored : null)
  return null
}
/** Two validated configurations hold the same settings, every field compared. */
const sameConfiguration = (a: AiConfiguration, b: AiConfiguration): boolean => {
  const fields = (c: AiConfiguration) =>
    JSON.stringify(Object.entries(validateConfiguration(c)).sort(([x], [y]) => x.localeCompare(y)))
  return fields(a) === fields(b)
}
/**
 * The key for a key-free configuration's echo check (a provider's answer must not repeat
 * it): the key this window holds for that configuration's provider; else what it carries.
 */
export function secretOf(configuration: AiConfiguration): string {
  const held = session.configuration
  if (configuration.apiKey !== KEY_HELD_BY_SHELL || !held) return configuration.apiKey
  return providerOrigin(held) === providerOrigin(configuration) ? held.apiKey : configuration.apiKey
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

/** The keychain writes in flight, one after another (writeRemembered). */
let keychainWrites: Promise<unknown> = Promise.resolve()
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
async function writeRemembered(
  configuration: AiConfiguration | null,
  /** read when the write's turn comes: false (a Forget since) writes nothing */
  wanted: () => boolean = () => true,
): Promise<void> {
  const keychain = platform.keychain
  if (!keychain) return wanted() ? platform.settings.set(STORAGE_KEY, configuration) : undefined
  // the keychain's writes run one after another, in the order they were asked for: a Forget
  // always lands after a save still in flight (the app runs each on its own thread), and a
  // save whose turn comes after a Forget writes nothing
  const write = async () => {
    if (!wanted()) return
    await (configuration
      ? keychain.set(KEYCHAIN_ENTRY, JSON.stringify(configuration))
      : keychain.delete(KEYCHAIN_ENTRY))
  }
  const done = keychainWrites.then(write, write)
  keychainWrites = done.catch(() => undefined)
  return done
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
// a window coming back to the front reads the settings again, with or without a channel
if (typeof window !== 'undefined' && !shellHost())
  window.addEventListener('focus', () => void syncWithOtherWindows())
/**
 * Stores `value` (null forgets) and moves the revision in one transaction; false when
 * `expected` is given and the stored revision moved since (another window's change won).
 * The desktop and mobile apps keep the key in the keychain and have one window.
 */
async function commitStored(
  value: AiConfiguration | null,
  expected?: number,
  wanted?: () => boolean,
): Promise<boolean> {
  if (!sharedRevision()) {
    await writeRemembered(value, wanted)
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
 * When another window says so, or this one comes to the front: a stored revision this window
 * has not seen means another window saved or forgot. A remembered key held here is dropped
 * (its requests abort, the key form empties), then the stored configuration is taken. A
 * memory-only key is this window's own and stays. `keyedFetch` reads the store anyway.
 */
async function syncWithOtherWindows(): Promise<void> {
  if (!sharedRevision()) return
  let current: number
  try {
    current = Number(await readStoredRevision()) || 0
  } catch {
    return
  }
  if (seenRevision === undefined || current === seenRevision) {
    seenRevision ??= current
    return
  }
  seenRevision = current
  if (session.configuration && !session.configuration.remember) return
  takeStored(null)
  const revision = session.revision
  let saved: AiConfiguration | null
  try {
    const read = await readRemembered()
    saved = read && validateConfiguration(read)
  } catch {
    saved = null
  }
  if (session.revision === revision && saved?.remember) takeStored(saved)
}
/** This window takes `stored` (null drops its key): requests abort, the key form empties. */
function takeStored(stored: AiConfiguration | null): void {
  nextRevision()
  session.configuration = stored
  notifyAccess()
  notifyRevoked()
  notifyChange()
}
/**
 * The one gate of a keyed request outside a conversation (a template choice, a semantic
 * export): `request` runs only with a usable configuration, and its signal aborts when the
 * settings change, in this window or another. It listens before it reads, so a change during
 * the read stops it before it starts (loading the remembered settings is no change). The
 * configuration is key-free: `keyedFetch` puts the key in. Null without a usable one.
 */
export async function withUsableConfiguration<T>(
  request: (configuration: AiConfiguration, signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  const controller = new AbortController()
  const stop = onAgentAccessChange((_access, reason) => {
    if (reason !== 'hydration') controller.abort()
  })
  try {
    const configuration = await getConfiguration()
    if (controller.signal.aborted || !usableConfiguration(configuration)) return null
    return await request(configuration!, controller.signal)
  } finally {
    stop()
  }
}
/**
 * The configuration, key-free everywhere (docs/spec/ai.md, Keys stay in the shell): a held
 * key reads `KEY_HELD_BY_SHELL`, which `keyedFetch` replaces when a request is sent, so no
 * code keeps a key across an await.
 */
export async function getConfiguration(): Promise<AiConfiguration | null> {
  const host = shellHost()
  if (host) return (await shellAi(host))?.configuration() ?? null
  const configuration = await vaultConfiguration()
  return configuration && keyFree(configuration)
}
/** The configuration this window holds, the key included; read from storage the first time. */
async function vaultConfiguration(): Promise<AiConfiguration | null> {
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
  // an editor frame never writes settings: they are saved in the shell's key tab
  if (shellHost()) throw new Error('AI settings are saved in the app, not in an editor.')
  // the form's held key (`KEY_HELD_BY_SHELL`) is the key stored now, for the same provider
  // origin only: a key never moves to another provider or endpoint, nor comes back once gone
  let apiKey = input.apiKey
  if (apiKey === KEY_HELD_BY_SHELL) {
    const started = session.revision
    const held = await currentKey()
    const origin = held && providerOrigin(held)
    if (!held || !origin || providerOrigin(input) !== origin) throw new AiConfigurationError('key')
    // a Forget (or any change) while the held key was read: this save is dropped
    if (session.revision !== started) throw new AiConfigurationError('key')
    apiKey = held.apiKey
  }
  const config = validateConfiguration({ ...input, apiKey })
  const previous = copyVault()
  const revision = nextRevision()
  // A remembered replacement is unavailable until storage acknowledges it. The
  // old provider is revoked now, never after a slow persistence operation.
  session.configuration = config.remember ? null : config
  notifyAccess()
  try {
    // the write is wanted only while nothing changed since (a Forget queued after it wins)
    const wanted = () => session.revision === revision
    if (!(await commitStored(config.remember ? config : null, options.revision, wanted))) {
      if (session.revision === revision) session.configuration = null
      // this window takes whatever the winning change stored
      seenRevision = -1
      await syncWithOtherWindows()
      return { configuration: keyFree(config), dropped: true }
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
      configuration: keyFree(config),
      warning: en.sessionNotStored,
    }
  }
  if (session.revision === revision) {
    if (config.remember) nextRevision()
    session.configuration = config
    if (config.remember) notifyAccess()
  }
  notifyChange()
  return { configuration: keyFree(config) }
}
export async function forgetConfiguration(): Promise<ForgetConfigurationResult> {
  if (shellHost()) throw new Error('AI settings are saved in the app, not in an editor.')
  nextRevision()
  // Revocation takes effect immediately, even while storage is blocked or a
  // prior settings read/write is pending. Null also suppresses future reloads.
  session.configuration = null
  notifyAccess()
  notifyRevoked()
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
    configuration: getConfiguration,
    // a frame never writes settings: it only asks the shell to send a keyed request
    fetch: async (url: string, init?: RequestInit) => {
      // read once: the check and the request see the same headers
      const headers = new Headers(init?.headers)
      if (!heldKeyIn(headers)) throw new TypeError('Refused a request that carries no held key.')
      return keyedFetch(url, { ...init, headers }, 'frame')
    },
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
