// SPDX-License-Identifier: Apache-2.0
/**
 * The web's agent host (docs/spec/ai-acp.md, The page side): the browser extension's, over
 * hop D. The page posts `agent_*` messages to the content script, which the extension routes
 * to the connector's bridge-host, and reads the host's answers, which the startup listener
 * (page-bridge-listener.ts) hands over. Present once the content script said `ext_ready`.
 * Also the AI panel's runs by their token, for the page bridge's welcome without asking.
 * Loaded with the page bridge's chunk (page-bridge.ts re-exports it).
 */
import {
  AGENT_PANEL_CLIENT,
  message,
  pageEnvelope,
  readPageEvent,
  type AgentMessage,
  type AgentStartMessage,
  type BridgeMessage,
  type ClientInfo,
  type Unversioned,
} from '@gladoffice/bridge-protocol'
import {
  platform,
  type AgentHost,
  type AgentHostEvent,
  type AgentHostFound,
  type AgentHostMcp,
} from '@gladoffice/platform'
import { desktopAgentHost } from '@gladoffice/platform/desktop-agent-host'
import {
  extensionSaidReady,
  receiveAgentEnvelopes,
  type ListenerEvent,
} from './page-bridge-listener'

/** A probe the extension does not answer in this time counts as no host. */
export const PROBE_MS = 3000
/** An agent the host does not report started in this time counts as failed. */
const START_MS = 15_000

interface AgentHostWindow {
  location: { origin: string }
  postMessage(message: unknown, targetOrigin: string): void
}

interface Starting {
  onEvent(event: AgentHostEvent): void
  started?: boolean
  resolve(value: { cwd: string; mcp: AgentHostMcp | null }): void
  reject(error: Error): void
}

/** The agent host over hop D on `win`; `listen` receives the `to-page` agent envelopes. */
export function createExtensionAgentHost(
  win: AgentHostWindow,
  listen: (deliver: (event: ListenerEvent) => void) => void,
): AgentHost {
  const probes = new Map<string, (answer: AgentHostFound) => void>()
  const agents = new Map<string, Starting>()
  const post = (fields: Unversioned<AgentMessage>) =>
    win.postMessage(
      pageEnvelope('to-ext', message(fields as Unversioned<BridgeMessage>)),
      win.location.origin,
    )
  const newId = () => globalThis.crypto.randomUUID()

  listen((event) => {
    const read = readPageEvent(event, 'to-page', win)
    if (!read?.ok) return
    const msg = read.message
    switch (msg.type) {
      case 'agent_found': {
        const answer = probes.get(msg.id)
        probes.delete(msg.id)
        answer?.({ enabled: msg.enabled, found: msg.found, mcp: msg.mcp })
        return
      }
      case 'agent_started': {
        const agent = agents.get(msg.agent)
        if (!agent || agent.started) return
        agent.started = true
        agent.resolve({ cwd: msg.cwd, mcp: msg.mcp })
        return
      }
      case 'agent_line': {
        const agent = agents.get(msg.agent)
        if (agent?.started) agent.onEvent({ type: 'line', line: msg.line })
        return
      }
      case 'agent_exit': {
        const agent = agents.get(msg.agent)
        if (!agent) return
        agents.delete(msg.agent)
        if (agent.started) agent.onEvent({ type: 'exit', code: msg.code, reason: msg.reason })
        else
          agent.reject(
            new Error(
              msg.reason === 'not-found' || msg.reason === 'refused' ? msg.reason : 'failed',
            ),
          )
        return
      }
      default:
      // the page sends the others
    }
  })

  return {
    probe() {
      const id = newId()
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          probes.delete(id)
          reject(new Error('The browser extension did not answer.'))
        }, PROBE_MS)
        probes.set(id, (answer) => {
          clearTimeout(timer)
          resolve(answer)
        })
        post({ type: 'agent_probe', id })
      })
    },
    // the page names the agent; the extension fills its program from its settings
    async start(entry, onEvent) {
      const id = newId()
      const started = await new Promise<{ cwd: string; mcp: AgentHostMcp | null }>(
        (resolve, reject) => {
          const timer = setTimeout(() => {
            // no answer: let it go (a late agent_started finds nothing)
            agents.delete(id)
            post({ type: 'agent_stop', agent: id })
            reject(new Error('failed'))
          }, START_MS)
          agents.set(id, {
            onEvent,
            started: false,
            resolve(value) {
              clearTimeout(timer)
              resolve(value)
            },
            reject(error) {
              clearTimeout(timer)
              reject(error)
            },
          })
          post({ type: 'agent_start', agent: id, entry: entry as AgentStartMessage['entry'] })
        },
      )
      return {
        ...started,
        send: (line) => {
          if (agents.has(id)) post({ type: 'agent_line', agent: id, line })
        },
        stop: () => {
          if (agents.has(id)) post({ type: 'agent_stop', agent: id })
        },
      }
    },
    openSettings: () => post({ type: 'agent_options' }),
  }
}

let shared: AgentHost | undefined
/** This page's extension agent host, once the content script said `ext_ready`; else undefined. */
function extensionAgentHost(): AgentHost | undefined {
  if (!extensionSaidReady()) return undefined
  return (shared ??= createExtensionAgentHost(window, receiveAgentEnvelopes))
}

/**
 * The AI panel's running agents, by the run token their host put in their MCP entry
 * (`GLADOFFICE_LIVE_TOKEN`): the page bridge welcomes the panel's own MCP server without
 * asking only with one of them, and ends what it welcomed when that run ends
 * (docs/spec/ai-acp.md, The approval prompt).
 */
export interface PanelRuns {
  /** The live run token a hello is welcomed by without asking, else undefined. */
  welcomes(client: ClientInfo): string | undefined
  /** Calls `ended` with a run's token once that run ends. */
  onEnd(ended: (token: string) => void): void
}

const runTokens = new Set<string>()
const runEnded = new Set<(token: string) => void>()
export const panelRuns: PanelRuns = {
  welcomes: (client) =>
    client.name === AGENT_PANEL_CLIENT && client.token && runTokens.has(client.token)
      ? client.token
      : undefined,
  onEnd: (ended) => void runEnded.add(ended),
}

const runTokenOf = (mcp: AgentHostMcp | null) =>
  mcp?.env.find((e) => e.name === 'GLADOFFICE_LIVE_TOKEN')?.value || undefined

/** `host`, keeping the token of each agent it runs for `panelRuns`. */
function heldAgentHost(host: AgentHost): AgentHost {
  return {
    ...host,
    probe: () => host.probe(),
    async start(entry, onEvent) {
      // eslint-disable-next-line prefer-const -- an exit can read token before start resolves
      let token: string | undefined
      let over = false
      const release = () => {
        over = true
        if (token === undefined || !runTokens.delete(token)) return
        for (const ended of runEnded) ended(token)
      }
      const handle = await host.start(entry, (event) => {
        if (event.type === 'exit') release()
        onEvent(event)
      })
      token = runTokenOf(handle.mcp)
      // an agent that exited before its start resolved is no run to welcome
      if (token !== undefined && !over) runTokens.add(token)
      return {
        ...handle,
        stop() {
          release()
          handle.stop()
        },
      }
    },
  }
}

/**
 * This page's agent host: the desktop app's in its main window, the extension's in a
 * browser, none in the mobile app.
 */
export function localAgentHost(): AgentHost | undefined {
  if (platform.app === 'desktop') return desktopAgentHost
  return platform.app ? undefined : extensionAgentHost()
}

/** The AI panel's agent host (`localAgentHost`), its runs kept for `panelRuns`. */
export function panelAgentHost(host = localAgentHost()): AgentHost | undefined {
  return host && heldAgentHost(host)
}
