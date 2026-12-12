// SPDX-License-Identifier: Apache-2.0
// The main process in front of the addon's AI request and local agent commands (security
// review, 2026-12-11): with no network only this computer is reached and no agent starts
// (docs/spec/desktop.md, Offline mode); an agent's first start in a run, and every
// permission it is given, needs the user, and the page changes no mode, model or option
// (docs/spec/ai-acp.md).
import { LOCAL_AGENTS } from '@gladoffice/bridge-protocol/local-agents'
import type { Confirmation } from './addon'
import { words } from './words'

export const PERMISSION_INPUT_MS = 2000

interface Settings {
  enabled: boolean
  agents: string[]
  custom: string
}

interface GuardOptions {
  addon: {
    fetch_send(request: unknown, body: Uint8Array): unknown
    fetch_cancel(id: string): unknown
    agent_start(entry: string): Promise<unknown>
    agent_send(agent: string, line: string): unknown
    agent_stop(agent: string): unknown
    agent_settings_get(): Settings
  }
  noNetwork: () => boolean
  confirm: (text: Confirmation) => Promise<boolean>
  /** the system's language, for the dialog */
  language: () => string
  /** when the user last gave input in the app window that `answersPermission` takes */
  lastInput: () => number
  now?: () => number
}

/** a request's limit while it waits for the user, as the addon's open ones (fetch.rs, MAX_OPEN) */
const MAX_WAITING = 32

/**
 * The URL's origin when its host is this computer as the URL parser normalised it, and
 * whether Work fully offline lets it through: only the hosts that cannot leave the computer.
 */
function onThisComputer(url: string): { origin: string; offline: boolean } | undefined {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  const host = parsed.hostname.replace(/\.$/, '')
  const local =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    /^(127\.\d+\.\d+\.\d+|0\.0\.0\.0)$/.test(host) ||
    /^\[(::1?|::ffff:(7f[0-9a-f]{2}:[0-9a-f]{1,4}|0:0))\]$/.test(host)
  if (!local) return undefined
  return {
    origin: parsed.origin,
    offline: ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname),
  }
}

// a command line cannot draw extra lines or reorder the dialog (agent_confirm.rs, visible)
const visible = (line: string) =>
  line.replace(
    /[\p{Cc}\u{61c}\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/gu,
    (c) => `\\u{${c.codePointAt(0)!.toString(16).padStart(4, '0')}}`,
  )

/** the agent's name and command line while the settings let it start, as local_agents.rs `run` */
function allowed(settings: Settings, entry: string): { name?: string; line: string } | undefined {
  if (!settings.enabled || !settings.agents.includes(entry)) return undefined
  if (entry === 'custom') return settings.custom.trim() ? { line: settings.custom } : undefined
  const agent = LOCAL_AGENTS.find((known) => known.id === entry)
  return agent && { name: agent.name, line: [agent.command, ...agent.args].join(' ') }
}

type Line = { id?: unknown; method?: unknown; result?: { outcome?: { outcome?: unknown } } }

function parse(line: string): Line | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Input that may answer a permission question: a click or tap, or Enter or Space on the
 * focused Allow. Typing in a document (any other key) must not open the window.
 */
export function answersPermission(input: { type: string; key?: string }): boolean {
  if (/^(mouseDown|gestureTap|touchStart)$/.test(input.type)) return true
  return /^(rawKeyDown|keyDown)$/.test(input.type) && (input.key === 'Enter' || input.key === ' ')
}

// a mode or an option can skip the questions; the panel sends none of these
const SETTINGS_METHODS = ['session/set_mode', 'session/set_model', 'session/set_config_option']

export function guardedCommands(options: GuardOptions) {
  const { addon } = options
  const now = options.now ?? Date.now
  const confirmed = new Set<string>()
  const running = new Set<string>()
  /** when each unanswered permission question (agent and request id) reached the page */
  const asked = new Map<string, number>()
  /** the input that granted the last permission: one click grants one question */
  let spent = 0
  const question = (agent: string, id: unknown) => `${agent}\n${JSON.stringify(id)}`
  const stopAgents = () => {
    for (const agent of running) addon.agent_stop(agent)
    running.clear()
    asked.clear()
  }
  /** origins on this computer the user allowed in this run (desktop-network.md) */
  const allowedLocal = new Set<string>()
  let asking: { origin: string; answer: Promise<boolean> } | undefined
  /** requests waiting for the user's answer, and whether the page cancelled each since */
  const waiting = new Map<string, boolean>()
  /** the input the last Cancel came after: a page cannot ask again without the user */
  let refusedAfter: number | undefined
  const allowLocal = async (origin: string): Promise<boolean> => {
    // a page cannot queue questions: a second origin while one is open is refused
    if (asking) return asking.origin === origin && asking.answer
    if (refusedAfter !== undefined && options.lastInput() <= refusedAfter) return false
    const word = words(options.language())
    const answer = options.confirm({
      title: word('localTitle'),
      message: `${word('localLead')}\n\n${visible(origin)}\n\n${word('localWarning')}`,
      allow: word('allow'),
      cancel: word('cancel'),
    })
    asking = { origin, answer }
    try {
      if (await answer) allowedLocal.add(origin)
      else refusedAfter = options.lastInput()
      return allowedLocal.has(origin)
    } finally {
      asking = undefined
    }
  }
  const commands = {
    async fetch_send(request: { id: string; url: string }, body: Uint8Array) {
      const local = onThisComputer(request.url)
      if (options.noNetwork() && !local?.offline) throw new Error('offline')
      if (local && !allowedLocal.has(local.origin)) {
        if (waiting.has(request.id) || waiting.size >= MAX_WAITING) throw new Error('refused')
        waiting.set(request.id, false)
        const allowed = await allowLocal(local.origin).catch(() => false)
        const cancelled = waiting.get(request.id)
        waiting.delete(request.id)
        if (cancelled) throw new Error('cancelled')
        if (!allowed) throw new Error('refused')
      }
      return addon.fetch_send(request, body)
    },

    fetch_cancel(id: string) {
      if (waiting.has(id)) waiting.set(id, true)
      else return addon.fetch_cancel(id)
    },

    async agent_start(entry: string) {
      if (options.noNetwork()) throw new Error('offline')
      const agent = allowed(addon.agent_settings_get(), entry)
      const key = `${entry}\n${agent?.line}`
      if (agent && !confirmed.has(key)) {
        const word = words(options.language())
        const row = `• ${agent.name ?? word('customAgent')}: ${visible(agent.line)}`
        const text = {
          title: word('title'),
          message: `${word('lead')}\n\n${row}\n\n${word('warning')}`,
          allow: word('allow'),
          cancel: word('cancel'),
        }
        if (!(await options.confirm(text))) throw new Error('cancelled')
        confirmed.add(key)
      }
      const started = await addon.agent_start(entry)
      const id = (started as { agent?: unknown } | null)?.agent
      if (typeof id === 'string') running.add(id)
      // the switch went on while it was starting
      if (options.noNetwork()) {
        stopAgents()
        throw new Error('offline')
      }
      return started
    },

    agent_send(agent: string, line: string) {
      const message = parse(line)
      if (SETTINGS_METHODS.includes(message?.method as string)) throw new Error('refused')
      if (message?.result?.outcome?.outcome !== 'selected') return addon.agent_send(agent, line)
      // each question is answered once, by an input that came after it and granted nothing
      // else; the page still says which question that input was for (TODO.md, Alpha)
      const key = question(agent, message.id)
      const since = asked.get(key)
      asked.delete(key)
      const input = options.lastInput()
      const answered =
        since !== undefined &&
        input > since &&
        input > spent &&
        now() - input <= PERMISSION_INPUT_MS
      if (answered) {
        spent = input
        return addon.agent_send(agent, line)
      }
      const cancelled = {
        jsonrpc: '2.0',
        id: message.id,
        result: { outcome: { outcome: 'cancelled' } },
      }
      return addon.agent_send(agent, JSON.stringify(cancelled))
    },
  }
  return {
    commands,
    /** Work fully offline went on: a local agent's own traffic is outside the app */
    stopAgents,
    /** the page reloads: its requests still waiting for the user are never sent */
    pageLoading() {
      for (const id of waiting.keys()) waiting.set(id, true)
    },
    /** an addon event on its way to the page, where a permission question shows */
    heard(event: string, payload: unknown) {
      const { agent, message } = (payload ?? {}) as { agent?: unknown; message?: unknown }
      // most lines are not questions: parsed only when they may be one
      if (event !== 'agent-message' || typeof agent !== 'string' || typeof message !== 'string')
        return
      if (!message.includes('session/request_permission')) return
      const { line } = (parse(message) ?? {}) as { line?: unknown }
      const asking = typeof line === 'string' ? parse(line) : undefined
      if (asking?.method === 'session/request_permission')
        asked.set(question(agent, asking.id), now())
    },
  }
}
