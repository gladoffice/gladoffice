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

function onThisComputer(url: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
  } catch {
    return false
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
  const commands = {
    fetch_send(request: { url: string }, body: Uint8Array) {
      if (options.noNetwork() && !onThisComputer(request.url)) throw new Error('offline')
      return addon.fetch_send(request, body)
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
