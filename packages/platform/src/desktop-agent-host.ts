// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's agent host (docs/spec/ai-acp.md, The page side): kept out of the
 * platform's main chunk, which every editor's first open loads; the shell's AI panel loads
 * it with the page bridge's chunk.
 */
import type {
  AgentHost,
  AgentHostEvent,
  AgentHostFound,
  AgentHostMcp,
  AgentHostSettings,
} from './types'
import { electron, invoke } from './desktop'

interface Numbered {
  agent?: unknown
  index: number
  message?: unknown
  end?: unknown
}

interface AgentChannel {
  /** the agent `agent_start` named: its messages from now on, and any that came before */
  bind(agent: string): void
  close(): void
}

/**
 * An agent's messages, numbered by the app as they may arrive out of order; `onMessage`
 * answers true for the agent's last. Every agent's `agent-message` event
 * (docs/spec/desktop-electron.md, Page transport), heard until the agent's last message,
 * and the app's answers to its permission questions (`agent-permission-answered`).
 */
function agentChannel(
  onMessage: (message: unknown) => boolean,
  onAnswered: (id: unknown) => void,
): AgentChannel {
  const waiting = new Map<number, unknown>()
  let next = 0
  let end: number | undefined
  let last = false
  const take = (event: Numbered): boolean => {
    if ('end' in event) end = event.index
    else waiting.set(event.index, event.message)
    while (waiting.has(next)) {
      const message = waiting.get(next)
      waiting.delete(next++)
      last = onMessage(message) || last
    }
    return next === end
  }
  let agent: string | undefined
  const early: Numbered[] = []
  const heard = (event: Numbered) => {
    if (event.agent === agent && (take(event) || last)) close()
  }
  const closeMessages = electron()!.on('agent-message', (payload) =>
    agent === undefined ? early.push(payload as Numbered) : heard(payload as Numbered),
  )
  const closeAnswers = electron()!.on('agent-permission-answered', (payload) => {
    const answer = payload as { agent?: unknown; id?: unknown }
    if (agent !== undefined && answer.agent === agent) onAnswered(answer.id)
  })
  const close = () => {
    closeMessages()
    closeAnswers()
  }
  return {
    bind(id) {
      agent = id
      early.splice(0).forEach(heard)
    },
    close,
  }
}

/**
 * The desktop app's agent host (docs/spec/ai-acp.md): its `agent_*` commands; each
 * agent's lines and its end come on a channel as the JSON of `agent_line` and
 * `agent_exit`. The app keeps the local agent settings and resolves each agent from them.
 */
export const desktopAgentHost: AgentHost = {
  asksPermissions: true,
  probe: () => invoke<AgentHostFound>('agent_probe', {}),
  settings: {
    read: () => invoke<AgentHostSettings>('agent_settings_get', {}),
    save: (settings, language) =>
      invoke<AgentHostSettings>('agent_settings_set', { settings, language }).catch(
        (error: unknown) => {
          throw new Error(error === 'cancelled' ? 'cancelled' : 'failed', { cause: error })
        },
      ),
  },
  async start(entry, onEvent) {
    // events wait until start has answered, so the caller holds the agent first
    let held: AgentHostEvent[] | undefined = []
    const deliver = (event: AgentHostEvent) => (held ? held.push(event) : onEvent(event))
    const channel = agentChannel(
      (text) => {
        const msg = JSON.parse(String(text)) as {
          type: string
          line?: string
          code?: number | null
          reason?: Extract<AgentHostEvent, { type: 'exit' }>['reason']
        }
        if (msg.type === 'agent_line' && typeof msg.line === 'string')
          deliver({ type: 'line', line: msg.line })
        else if (msg.type === 'agent_exit' && msg.reason)
          deliver({ type: 'exit', code: msg.code ?? null, reason: msg.reason })
        return msg.type === 'agent_exit'
      },
      (id) => deliver({ type: 'answered', id }),
    )
    let started: { agent: string; cwd: string; mcp: AgentHostMcp | null }
    try {
      started = await invoke('agent_start', { entry })
    } catch (error) {
      channel.close()
      const known = ['not-found', 'refused', 'offline'] as const
      const reason = known.find((name) => name === error) ?? 'failed'
      throw new Error(reason, { cause: error })
    }
    const { agent } = started
    channel.bind(agent)
    // after the caller's await has resumed
    setTimeout(() => {
      const events = held ?? []
      held = undefined
      for (const event of events) onEvent(event)
    }, 0)
    return {
      cwd: started.cwd,
      mcp: started.mcp,
      send: (line) => void invoke<void>('agent_send', { agent, line }).catch(() => undefined),
      stop: () => void invoke<void>('agent_stop', { agent }).catch(() => undefined),
    }
  },
}
