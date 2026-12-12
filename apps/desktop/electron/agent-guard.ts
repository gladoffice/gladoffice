// SPDX-License-Identifier: Apache-2.0
// The main process in front of the addon's AI request and local agent commands (security
// review, 2026-12-11): with no network only this computer is reached and no agent starts
// (docs/spec/desktop.md, Offline mode); an agent's first start in a run, and every
// permission it is given, is asked in the app's own dialog, never in the page, and the page
// changes no mode, model or option (docs/spec/ai-acp.md).
import { LOCAL_AGENTS } from '@gladoffice/bridge-protocol/local-agents'
import type { Confirmation } from './addon'
import type { Choice } from './dialogs'
import { words } from './words'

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
  /** a permission question in the app's dialog: the index of the button picked */
  choose: (text: Choice) => Promise<number>
  /** the dialog answered the agent's question `id`: the page stops waiting */
  answered: (agent: string, id: unknown) => void
  /** the system's language, for the dialogs */
  language: () => string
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

type Line = { id?: unknown; method?: unknown; params?: unknown; result?: { outcome?: unknown } }
type Option = { optionId: string; name?: unknown; kind?: unknown }

function parse(line: string): Line | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

// a mode or an option can skip the questions; the panel sends none of these
const SETTINGS_METHODS = ['session/set_mode', 'session/set_model', 'session/set_config_option']
const CANCELLED = { outcome: 'cancelled' }

export function guardedCommands(options: GuardOptions) {
  const { addon } = options
  const confirmed = new Set<string>()
  /** each running agent's name in the dialogs ('' for the custom agent) */
  const running = new Map<string, string>()
  /** the permission questions not answered yet, by agent and request id: their agent and id */
  const open = new Map<string, { agent: string; id: unknown }>()
  // one dialog at a time, in the order the questions came
  let asking = Promise.resolve()
  const question = (agent: string, id: unknown) => `${agent}\n${JSON.stringify(id)}`
  const answer = (agent: string, id: unknown, outcome: object) =>
    addon.agent_send(agent, JSON.stringify({ jsonrpc: '2.0', id, result: { outcome } }))
  const stopAgents = () => {
    for (const agent of running.keys()) addon.agent_stop(agent)
    running.clear()
  }

  async function ask(name: string, params: unknown): Promise<object> {
    const word = words(options.language())
    const { toolCall, options: offered } = (params ?? {}) as {
      toolCall?: { title?: unknown }
      options?: unknown
    }
    const choices = (Array.isArray(offered) ? offered : []).filter(
      (option): option is Option =>
        !!option && typeof option === 'object' && typeof option.optionId === 'string',
    )
    const buttons = choices.map((option) =>
      visible(
        typeof option.name === 'string' && option.name.trim() ? option.name : option.optionId,
      ).slice(0, 80),
    )
    // Escape and the default pick the agent's own Reject, else a Cancel of ours
    let cancelId = choices.findIndex((option) => /^reject_(once|always)$/.test(String(option.kind)))
    if (cancelId < 0) cancelId = buttons.push(word('cancel')) - 1
    const title = typeof toolCall?.title === 'string' ? visible(toolCall.title).slice(0, 1000) : ''
    const picked = await options.choose({
      title: word('permissionTitle'),
      message: `${word('permissionLead')}\n\n• ${name || word('customAgent')}: ${title}`,
      buttons,
      cancelId,
    })
    const option = choices[picked]
    return option ? { outcome: 'selected', optionId: option.optionId } : CANCELLED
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
      if (typeof id === 'string') running.set(id, agent?.name ?? '')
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
      // only the dialog answers a permission question: a script in the page could answer
      // for the user (ai-acp.md, Permissions need the user)
      // (an agent may take a line with a null method as an answer)
      if (
        message?.result?.outcome !== undefined ||
        (message && typeof message.method !== 'string' && open.has(question(agent, message.id)))
      )
        return undefined
      // the agent's open questions are answered cancelled, as ACP asks of a client that
      // cancels, and an answer the user gives later is not sent
      if (message?.method === 'session/cancel')
        for (const [key, asked] of open)
          if (asked.agent === agent) {
            open.delete(key)
            answer(agent, asked.id, CANCELLED)
          }
      return addon.agent_send(agent, line)
    },
  }
  return {
    commands,
    /** Work fully offline went on: a local agent's own traffic is outside the app */
    stopAgents,
    /** an addon event on its way to the page: a permission question is asked here */
    heard(event: string, payload: unknown) {
      const { agent, message } = (payload ?? {}) as { agent?: unknown; message?: unknown }
      // most lines are not questions: parsed only when they may be one
      if (event !== 'agent-message' || typeof agent !== 'string' || typeof message !== 'string')
        return
      // without the slash, which JSON may escape
      if (!message.includes('request_permission')) return
      const { line } = (parse(message) ?? {}) as { line?: unknown }
      const asked = typeof line === 'string' ? parse(line) : undefined
      if (asked?.method !== 'session/request_permission') return
      const { id } = asked
      const key = question(agent, id)
      if (open.has(key)) return
      open.set(key, { agent, id })
      asking = asking
        .then(async () => {
          let outcome: object = CANCELLED
          try {
            const name = running.get(agent)
            if (open.has(key) && name !== undefined) outcome = await ask(name, asked.params)
          } catch (error) {
            console.error('GladOffice: the permission dialog failed', error)
          }
          try {
            // not when it was cancelled or stopped while the user was choosing
            if (open.delete(key) && running.has(agent)) answer(agent, id, outcome)
          } finally {
            options.answered(agent, id)
          }
        })
        .catch(() => undefined)
    },
  }
}
