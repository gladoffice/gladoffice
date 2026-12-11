// SPDX-License-Identifier: Apache-2.0
// The main process in front of the addon's AI request and local agent commands (security
// review, 2026-12-11): with no network only this computer is reached and no agent starts
// (docs/spec/desktop.md, Offline mode); an agent's first start in a run, and every
// permission or mode change it is given, needs the user (docs/spec/ai-acp.md).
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
    agent_settings_get(): Settings
  }
  noNetwork: () => boolean
  confirm: (text: Confirmation) => Promise<boolean>
  /** the system's language, for the dialog */
  language: () => string
  /** when the user last clicked, tapped or pressed a key in the app window */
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

export function guardedCommands(options: GuardOptions) {
  const { addon } = options
  const now = options.now ?? Date.now
  const confirmed = new Set<string>()
  return {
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
      return addon.agent_start(entry)
    },

    agent_send(agent: string, line: string) {
      const message = parse(line)
      const recent = now() - options.lastInput() <= PERMISSION_INPUT_MS
      if (message?.method === 'session/set_mode' && !recent) throw new Error('refused')
      if (message?.result?.outcome?.outcome === 'selected' && !recent) {
        const cancelled = {
          jsonrpc: '2.0',
          id: message.id,
          result: { outcome: { outcome: 'cancelled' } },
        }
        return addon.agent_send(agent, JSON.stringify(cancelled))
      }
      return addon.agent_send(agent, line)
    },
  }
}
