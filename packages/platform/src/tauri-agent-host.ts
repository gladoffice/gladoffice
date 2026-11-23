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
import { internals, invoke } from './tauri'

/**
 * A Tauri IPC channel without `@tauri-apps/api`: the app numbers its messages, which may
 * arrive out of order, and says where they end. `arg` is the command argument.
 */
function ipcChannel(onMessage: (message: unknown) => void): { arg: string; close(): void } {
  const tauri = internals()!
  const waiting = new Map<number, unknown>()
  let next = 0
  let end: number | undefined
  const close = () => tauri.unregisterCallback?.(id)
  const id = tauri.transformCallback((value) => {
    const event = value as { index: number; message?: unknown; end?: unknown }
    if ('end' in event) end = event.index
    else waiting.set(event.index, event.message)
    while (waiting.has(next)) {
      const message = waiting.get(next)
      waiting.delete(next++)
      onMessage(message)
    }
    if (next === end) close()
  })
  return { arg: `__CHANNEL__:${id}`, close }
}

/**
 * The desktop app's agent host (docs/spec/ai-acp.md): its `agent_*` commands; each
 * agent's lines and its end come on a channel as the JSON of `agent_line` and
 * `agent_exit`. The app keeps the local agent settings and resolves each agent from them.
 */
export const tauriAgentHost: AgentHost = {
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
    const channel = ipcChannel((text) => {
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
    })
    let started: { agent: string; cwd: string; mcp: AgentHostMcp | null }
    try {
      started = await invoke('agent_start', { entry, channel: channel.arg })
    } catch (error) {
      channel.close()
      const reason = error === 'not-found' || error === 'refused' ? error : 'failed'
      throw new Error(reason, { cause: error })
    }
    const { agent } = started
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
