// SPDX-License-Identifier: Apache-2.0
/**
 * An `AgentSession` on the user's own local agent (docs/spec/ai-acp.md, The session): the
 * same panel shows it. One agent process per session, started at its first Send and kept
 * for later Sends; New chat opens a new ACP session in the same process. The agent edits
 * through GladOffice's MCP server, so its edits are runs of the bridge session, undone
 * with the editor's Undo. The agent's error text and stderr never reach a snapshot.
 */
import type { AgentToolCall, ToolExecution } from '@gladoffice/agent-core'
import type {
  AgentContext,
  AgentHost,
  AgentHostEvent,
  AgentSurface,
  Reply,
} from '@gladoffice/platform'
import { acpAgent } from './acp-agents'
import {
  AcpFailure,
  createAcpClient,
  type AcpClient,
  type AcpPermissionOutcome,
  type AcpPermissionRequest,
} from './acp-client'
import type {
  AcpProblem,
  AcpProblemNote,
  AgentDisplayEntry,
  AgentSession,
  AgentSessionRunResult,
  AgentSessionSnapshot,
} from './agent-session-types'
import { getAgentAccess, getConfiguration, onAgentAccessChange } from './settings'
import type { AiConfiguration } from './types'

/** One fixed English message per problem: the session's `error`. */
const ACP_PROBLEMS: Readonly<Record<AcpProblem, string>> = Object.freeze({
  'no-host':
    'Local agents need the GladOffice browser extension and connector, or the desktop app.',
  'not-found': 'The agent’s command was not found on this computer.',
  'no-connector': 'The agent cannot reach GladOffice: the connector is not set up.',
  off: 'Local agents are off, or this agent is not ticked.',
  start: 'The agent did not start or did not answer.',
  login: 'The agent needs a login it could not do itself.',
  exited: 'The agent stopped unexpectedly.',
  refused: 'The agent refused the request.',
  protocol: 'The agent sent an answer GladOffice could not read.',
})
/** How long Stop waits for the prompt's answer before it stops the agent. */
const STOP_MS = 5000

export interface AcpSessionOptions {
  sessionId: string
  /** The agent host now: the desktop app's or the browser extension's; undefined without one. */
  host(): AgentHost | undefined
  /** The editor, for `inspect` (the dock's context); the agent itself reads through MCP. */
  surface?: AgentSurface
  /** The dock's tab, named in the first prompt of each ACP session. */
  tab?(): { id: string; title: string; kind: string } | undefined
  /** The user's standing instructions for this editor (`instructionsPrompt`); '' without any. */
  instructions?(): Promise<string>
  /** GladOffice's version, for ACP `clientInfo`. */
  version?: string
  stopMs?: number
  initializeMs?: number
}

interface Agent {
  client: AcpClient
  stop(): void
  cwd: string
  mcp: { name: string; command: string; args: string[]; env: { name: string; value: string }[] }
  /** The ACP session of the current chat; null until its first prompt, and after New chat. */
  acpSession: string | null
}
interface Run {
  id: string
  canceled: boolean
  agent?: Agent
  prompting: boolean
  /** The agent's login steps from the list, for the `login` problem. */
  login?: string
  stopTimer?: ReturnType<typeof setTimeout>
  done: Promise<AgentSessionRunResult>
}
type Tool = AgentSessionSnapshot['tools'][number]

const unsupported = <T>(message: string): Reply<T> => ({ ok: false, code: 'unsupported', message })
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
/** The text of ACP content blocks (`{ type: 'content', content: { type: 'text', text } }`). */
function contentText(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value
    .map((block) =>
      isObject(block) && isObject(block.content) && block.content.type === 'text'
        ? String(block.content.text ?? '')
        : '',
    )
    .filter(Boolean)
    .join('\n')
}

/** The first prompt's preamble: the app, the tab and how to edit it (docs/spec/ai-acp.md, Prompt). */
function acpPreamble(tab: { id: string; title: string; kind: string } | undefined): string {
  const where = tab
    ? `The user's open tab is ${JSON.stringify(tab.title)} (a ${tab.kind} document, tab id ${JSON.stringify(tab.id)}).`
    : "The user's open tab is GladOffice's active tab."
  return [
    'You are working for the user inside GladOffice, an office suite.',
    where,
    "Edit it only through the `gladoffice` MCP server's live tools: call `live_connect` first, then `live_tab_inspect` and `live_tab_execute` on that tab. Never read or write files on disk for this document.",
  ].join('\n')
}

export function createAcpSession(options: AcpSessionOptions): AgentSession {
  const listeners = new Set<(snapshot: AgentSessionSnapshot) => void>()
  const instanceId = globalThis.crypto.randomUUID()
  let sequence = 0
  let disposed = false
  let agent: Agent | null = null
  let active: Run | null = null
  let transcript: AgentDisplayEntry[] = []
  /** The permission waiting for the user. */
  let asking: {
    id: string
    resolve(outcome: AcpPermissionOutcome): void
    request: AcpPermissionRequest
  } | null = null
  let confirmSequence = 0
  let state: AgentSessionSnapshot = {
    status: 'idle',
    access: getAgentAccess(),
    context: null,
    messages: [],
    displayMessages: [],
    runs: [],
    runId: null,
    text: '',
    error: null,
    errorKind: null,
    tools: [],
    incomplete: false,
    outputLimit: false,
    stopped: false,
    phase: null,
    problem: null,
    acp: null,
    confirm: null,
  }
  // one frozen snapshot per change, shared by every listener
  let published: AgentSessionSnapshot | null = null
  const publish = (): AgentSessionSnapshot => (published ??= deepFreeze({ ...state }))
  const notify = () => {
    published = null
    const snapshot = publish()
    for (const listener of [...listeners]) {
      try {
        listener(snapshot)
      } catch {
        /* presentation cannot interrupt the run */
      }
    }
  }
  const show = (entry: AgentDisplayEntry) => {
    transcript = [...transcript, entry]
    state.displayMessages = transcript
  }

  /** Answer a waiting permission and hide it. */
  const settlePermission = (outcome: AcpPermissionOutcome = { outcome: 'cancelled' }) => {
    const pending = asking
    if (!pending) return
    asking = null
    state.confirm = null
    pending.resolve(outcome)
  }
  const pick = (request: AcpPermissionRequest, kinds: string[]): AcpPermissionOutcome => {
    for (const kind of kinds) {
      const option = request.options.find((o) => o.kind === kind)
      if (option) return { outcome: 'selected', optionId: option.optionId }
    }
    return { outcome: 'cancelled' }
  }

  const stopAgent = () => {
    const running = agent
    if (!running) return
    agent = null
    running.client.close()
    try {
      running.stop()
    } catch {
      /* the host already let it go */
    }
  }

  function onUpdate(owner: Agent, sessionId: string, update: Record<string, unknown>): void {
    const run = active
    if (!run || run.canceled || agent !== owner || owner.acpSession !== sessionId) return
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        const content = update.content
        if (isObject(content) && content.type === 'text' && typeof content.text === 'string') {
          state.text += content.text
          state.phase = null
          notify()
        }
        return
      }
      case 'agent_thought_chunk':
        // its text is never shown
        if (state.phase !== 'thinking') {
          state.phase = 'thinking'
          notify()
        }
        return
      case 'tool_call':
      case 'tool_call_update': {
        const id = typeof update.toolCallId === 'string' ? update.toolCallId : ''
        if (!id) return
        const at = state.tools.findIndex((tool) => tool.call.id === id)
        if (at < 0 && update.sessionUpdate === 'tool_call_update') return
        const old = at >= 0 ? state.tools[at] : undefined
        const name =
          typeof update.title === 'string' && update.title
            ? update.title
            : (old?.call.name ?? 'tool')
        const call: AgentToolCall = {
          id,
          name,
          input: isObject(update.rawInput) ? { ...update.rawInput } : (old?.call.input ?? {}),
        }
        let execution: ToolExecution | undefined = old?.execution
        if (update.status === 'completed' || update.status === 'failed')
          execution = {
            output: contentText(update.content) || (old?.execution?.output ?? ''),
            isError: update.status === 'failed',
            summary: name,
          }
        const tool: Tool = { call, ...(execution ? { execution } : {}) }
        state.tools =
          at < 0 ? [...state.tools, tool] : state.tools.map((t, i) => (i === at ? tool : t))
        state.phase = null
        notify()
        return
      }
      default:
      // plan, mode and command updates are ignored
    }
  }

  function onPermission(
    owner: Agent,
    request: AcpPermissionRequest,
  ): Promise<AcpPermissionOutcome> {
    const run = active
    if (!run || run.canceled || agent !== owner) return Promise.resolve({ outcome: 'cancelled' })
    settlePermission()
    return new Promise((resolve) => {
      const id = `${instanceId}:confirm:${++confirmSequence}`
      asking = { id, resolve, request }
      const title = typeof request.toolCall.title === 'string' ? request.toolCall.title : ''
      state.confirm = { id, tool: title || 'tool', notice: null }
      notify()
    })
  }

  /** Start the agent of this session, or answer the problem why it cannot. */
  async function startAgent(configuration: AiConfiguration, run: Run): Promise<Agent | AcpProblem> {
    if (agent) return agent
    const host = options.host()
    if (!host) return 'no-host'
    const entry = configuration.agent
    if (!entry) return 'off'
    let handle!: Awaited<ReturnType<AgentHost['start']>>
    /** This agent once it runs; events before that only close the client. */
    const ref: { owner?: Agent } = {}
    const client = createAcpClient({
      send: (line) => handle.send(line),
      onUpdate: (sessionId, update) => ref.owner && onUpdate(ref.owner, sessionId, update),
      onPermission: (request) =>
        ref.owner ? onPermission(ref.owner, request) : Promise.resolve({ outcome: 'cancelled' }),
      ...(options.version ? { version: options.version } : {}),
      ...(options.initializeMs ? { initializeMs: options.initializeMs } : {}),
    })
    const onEvent = (event: AgentHostEvent) => {
      if (event.type === 'line') return client.receive(event.line)
      // it ended: any waiting request fails, and the next Send starts it again
      if (ref.owner && agent === ref.owner) agent = null
      client.close()
    }
    try {
      // the host takes the agent's program from the user's settings
      handle = await host.start(entry, onEvent)
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      return reason === 'not-found' ? 'not-found' : reason === 'refused' ? 'off' : 'start'
    }
    const owner: Agent = {
      client,
      stop: () => handle.stop(),
      cwd: handle.cwd,
      mcp: handle.mcp ?? { name: '', command: '', args: [], env: [] },
      acpSession: null,
    }
    ref.owner = owner
    agent = owner
    if (!handle.mcp || disposed || run.canceled) {
      stopAgent()
      return handle.mcp ? 'start' : 'no-connector'
    }
    try {
      await client.initialize()
    } catch {
      if (agent === owner) stopAgent()
      return 'start'
    }
    return agent === owner ? owner : 'start'
  }

  const blocked = (message: string): AgentSessionRunResult => ({
    runId: '',
    accepted: false,
    outcome: 'error',
    text: '',
    changes: [],
    error: message,
  })

  function finish(
    run: Run,
    outcome: 'finished' | 'canceled' | 'error',
    problem: AcpProblem | null = null,
    incomplete = false,
  ): AgentSessionRunResult {
    clearTimeout(run.stopTimer)
    settlePermission()
    const text = state.text
    if (text) show({ role: 'assistant', text, runId: run.id })
    let note: AcpProblemNote | null = null
    if (problem) {
      const login = problem === 'login' ? run.login : undefined
      note = { problem, ...(login ? { command: login } : {}) }
      show({
        role: 'note',
        note: 'failed',
        text: '',
        runId: run.id,
        errorKind: null,
        problem: null,
        acp: note,
      })
    } else if (outcome === 'canceled')
      show({ role: 'note', note: 'stopped', text: '', runId: run.id })
    else if (outcome === 'error')
      show({
        role: 'note',
        note: 'failed',
        text: '',
        runId: run.id,
        errorKind: null,
        problem: null,
      })
    else if (!text) show({ role: 'note', note: 'final', text: '', runId: run.id, changes: [] })
    const error = problem
      ? ACP_PROBLEMS[problem]
      : outcome === 'error'
        ? (state.error ?? 'The agent request failed.')
        : null
    state = {
      ...state,
      status: disposed ? 'disposed' : 'idle',
      phase: null,
      error,
      errorKind: null,
      problem: null,
      acp: note,
      stopped: outcome === 'canceled',
      incomplete,
      outputLimit: false,
      confirm: null,
    }
    if (active === run) active = null
    notify()
    return {
      runId: run.id,
      accepted: true,
      outcome,
      text,
      changes: [],
      error,
      errorKind: null,
    }
  }
  const send: AgentSession['send'] = (input) => {
    if (disposed) return Promise.resolve(blocked('This editor session is closed.'))
    if (active) return Promise.resolve(blocked('Wait for the current editor action to finish.'))
    if (!input.text.trim()) return Promise.resolve(blocked('Enter a message before sending.'))
    const text = input.text
    let resolve!: (result: AgentSessionRunResult) => void
    const run: Run = {
      id: `${instanceId}:${++sequence}`,
      canceled: false,
      prompting: false,
      done: new Promise((complete) => (resolve = complete)),
    }
    active = run
    state = {
      ...state,
      status: 'preparing',
      runId: run.id,
      text: '',
      error: null,
      errorKind: null,
      tools: [],
      incomplete: false,
      outputLimit: false,
      stopped: false,
      phase: null,
      problem: null,
      acp: null,
      confirm: null,
    }
    show({ role: 'user', text: input.displayText ?? text, runId: run.id })
    notify()
    void (async () => {
      const end = (
        outcome: 'finished' | 'canceled' | 'error',
        problem: AcpProblem | null = null,
        incomplete = false,
      ) => resolve(finish(run, outcome, problem, incomplete))
      const configuration = await getConfiguration().catch(() => null)
      state.access = getAgentAccess()
      if (run.canceled) return end('canceled')
      if (!configuration || configuration.provider !== 'acp' || !state.access.available) {
        state.error = 'Configure an AI provider before sending.'
        return end('error')
      }
      const login = acpAgent(configuration.agent)?.login
      if (login) run.login = login.join(' → ')
      const started = await startAgent(configuration, run)
      if (run.canceled) return end('canceled')
      if (typeof started === 'string') return end('error', started)
      run.agent = started
      try {
        let prompt = text
        if (!started.acpSession) {
          started.acpSession = await started.client.newSession(started.cwd, [started.mcp])
          const standing = options.instructions ? await options.instructions().catch(() => '') : ''
          prompt = `${acpPreamble(options.tab?.())}${standing}\n\n${text}`
        }
        if (run.canceled) return end('canceled')
        state.status = 'running'
        notify()
        run.prompting = true
        const { stopReason } = await started.client.prompt(started.acpSession, prompt)
        run.prompting = false
        if (run.canceled || stopReason === 'cancelled') return end('canceled')
        if (stopReason === 'refusal') return end('error', 'refused')
        return end(
          'finished',
          null,
          stopReason === 'max_tokens' || stopReason === 'max_turn_requests',
        )
      } catch (error) {
        run.prompting = false
        if (run.canceled) return end('canceled')
        const problem: AcpProblem =
          error instanceof AcpFailure
            ? error.problem === 'exited'
              ? 'exited'
              : error.problem === 'login'
                ? 'login'
                : 'protocol'
            : 'protocol'
        // an ACP session the agent cannot answer is not used again
        if (problem !== 'exited' && agent === started) started.acpSession = null
        return end('error', problem)
      }
    })()
    return run.done
  }

  /** Stop: cancel the prompt, answer a waiting permission cancelled, then stop the agent after a while. */
  const cancelActive = () => {
    const run = active
    if (!run || run.canceled) return
    run.canceled = true
    settlePermission()
    state.status = 'stopping'
    notify()
    const running = run.agent
    if (run.prompting && running?.acpSession && agent === running) {
      running.client.cancel(running.acpSession)
      run.stopTimer = setTimeout(() => {
        if (agent === running) stopAgent()
      }, options.stopMs ?? STOP_MS)
    } else stopAgent()
  }
  const stop = async () => {
    const run = active
    cancelActive()
    if (run) await run.done
  }
  const unsubscribe = onAgentAccessChange((access) => {
    const changed = access.generation !== state.access.generation || !access.available
    state.access = { ...access }
    // another provider, agent or command, or Forget: this agent is not the configured one
    if (changed && (agent || active)) {
      cancelActive()
      stopAgent()
    }
    notify()
  })

  return {
    local: true,
    get snapshot() {
      return publish()
    },
    subscribe(listener) {
      listeners.add(listener)
      try {
        listener(publish())
      } catch {
        /* isolate UI errors */
      }
      return () => listeners.delete(listener)
    },
    async inspect(input = {}): Promise<Reply<AgentContext>> {
      if (disposed)
        return { ok: false, code: 'disposed', message: 'This editor session is closed.' }
      if (!options.surface) return unsupported('The editor has no context to show.')
      const reply = await options.surface.inspect(
        input.selectionId ? { selectionId: input.selectionId } : {},
      )
      if (reply.ok && !active && !disposed) {
        state.context = structuredClone(reply.value)
        notify()
      }
      return reply
    },
    send,
    confirm(id, allow) {
      if (disposed || asking?.id !== id) return
      const { request } = asking
      settlePermission(
        allow
          ? pick(request, ['allow_once', 'allow_always'])
          : pick(request, ['reject_once', 'reject_always']),
      )
      notify()
    },
    stop,
    deactivate: stop,
    // the agent's edits are runs of the bridge session: the editor's Undo takes them back
    undo: async () => unsupported('Use the editor’s Undo for the agent’s edits.'),
    async readAttachmentFile() {
      return { ok: false, code: 'stale', message: 'The attachment is not part of an active run.' }
    },
    async clear() {
      if (disposed || active) return false
      // the next Send opens a new ACP session in the same agent process
      if (agent) agent.acpSession = null
      transcript = []
      state = {
        ...state,
        status: 'idle',
        context: null,
        messages: [],
        displayMessages: [],
        runId: null,
        text: '',
        error: null,
        errorKind: null,
        tools: [],
        incomplete: false,
        outputLimit: false,
        stopped: false,
        phase: null,
        problem: null,
        acp: null,
      }
      notify()
      return true
    },
    async dispose() {
      if (disposed) return
      disposed = true
      unsubscribe()
      const run = active
      cancelActive()
      stopAgent()
      if (run) await run.done
      state.status = 'disposed'
      notify()
      listeners.clear()
    },
  }
}
