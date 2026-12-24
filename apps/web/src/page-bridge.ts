// SPDX-License-Identifier: Apache-2.0
/**
 * The page side of the browser bridge (docs/spec/browser-bridge.md, Page side): the
 * sessions of outside clients, the user's approval per client name, and their calls into
 * the workspace control, one control per session. Framework-free: the shell supplies the
 * control, the prompt and the indicator (lib/page-bridge.svelte.ts). Messages come and go
 * through a `BridgeTransport`: hop D below, or the desktop app's endpoint
 * (`createDesktopTransport`).
 */
import {
  createLineDecoder,
  encodeLine,
  message,
  pageEnvelope,
  readPageEvent,
  REASONS,
  replyToInvalid,
  type BridgeMessage,
  type ByeMessage,
  type CallMessage,
  type DeniedMessage,
  type EndpointKind,
  type HelloMessage,
  type ListToolsMessage,
  type OpenStatusMessage,
  type OwnWindow,
  type ParseResult,
  type Reply,
  type ResultMessage,
  type ToolInfo,
  type ToolsMessage,
  type Unversioned,
  type WelcomeMessage,
  type WindowMessageEvent,
} from '@gladoffice/bridge-protocol'
import type { PanelRuns } from './agent-host-extension'
import type { WorkspaceControl } from './control'

// the extension's agent host shares this chunk (docs/spec/ai-acp.md, The page side)
export { localAgentHost, panelAgentHost, panelRuns } from './agent-host-extension'

/** Carries protocol messages between the page bridge and its clients. */
export interface BridgeTransport {
  /** Who serves the clients: the welcome's `app.kind`. */
  readonly kind: EndpointKind
  send(message: BridgeMessage): void
  /** Hand every received message (or why it was refused) to `receive` from now on. */
  listen(receive: (result: ParseResult) => void): void
}

export interface PageBridgeOptions {
  transport: BridgeTransport
  /** The app's version, for the welcome. */
  version: string
  /** The control's `CONTROL_VERSION`, for the welcome. */
  controlVersion: number
  /** A control of its own for one session (`caller: 'bridge'`). */
  /** `token`: the client's own name for its connections that belong together, if it gave one. */
  createControl(token?: string): WorkspaceControl | Promise<WorkspaceControl>
  /** Ask the user whether `name` may control the page; an aborted `signal` closes the prompt. */
  ask(name: string, signal: AbortSignal): Promise<boolean>
  /**
   * The names of the welcomed clients, once each, in the order they were welcomed; `finishing`
   * while a released session still runs its last call.
   */
  onClients(names: string[], finishing: boolean): void
  /** This app's AI is in use: refuse an outside `hello` without asking (docs/spec/ai.md, One AI at a time). */
  refuses?(): boolean
  /** An outside client was allowed: the outside AI becomes the one in use. */
  onAllowed?(): void
  /**
   * The open tabs with the real path the page knows for each (docs/spec/agent-connector.md,
   * Open files), to answer `open_check`; without it every check answers that nothing is open.
   */
  tabPaths?(): { tabId: string; title: string; dirty: boolean; path?: string }[]
  /** Paths ignore case (Windows and macOS). */
  caselessPaths?: boolean
  /**
   * The AI panel's agent runs: a hello with a live run's token is welcomed without asking,
   * and ended with `bye { reason: 'agent-ended' }` when that run ends (docs/spec/ai-acp.md,
   * The approval prompt).
   */
  panelRuns?: PanelRuns
}

/** Two real paths name the same file: exactly, or ignoring case where the system does. */
const samePath = (a: string, b: string, caseless = false): boolean =>
  caseless ? a.toLowerCase() === b.toLowerCase() : a === b

export interface PageBridge {
  /** The user's Disconnect: `bye` to every session, their runs ended, the answers forgotten. */
  disconnect(): void
  /** The page is going away: end every session and its runs (no `bye`: the extension tells the clients). */
  close(): void
  /**
   * End the outside sessions (not the AI panel's runs): no new call from now on, a call
   * already running finishes and is answered, then `bye { reason }`.
   */
  release(reason: string): void
}

interface Session {
  /** Its `session` id; '' for a transport without session ids. */
  key: string
  name?: string
  token?: string
  /** The AI panel run that welcomed it without asking (its token). */
  run?: string
  /** When it was welcomed (the indicator's order); undefined until then. */
  welcomed?: number
  control?: Promise<WorkspaceControl>
  /** Pending calls by id, for `cancel`. */
  calls: Map<string, AbortController>
  /** Stop waiting for a prompt (the session left before the user answered). */
  leave?: () => void
  /** Released: the `bye` reason it gets once its running calls are answered. */
  closing?: string
}

interface Prompt {
  answer: Promise<boolean | undefined>
  waiters: number
  stop: AbortController
}

/** How long the bridge waits before it creates a failed control again (the page may be loading). */
const CONTROL_RETRY_MS = 500

const fail = (code: 'forbidden' | 'invalid', text: string): Reply => ({
  ok: false,
  code,
  message: text,
})

export function createPageBridge(options: PageBridgeOptions): PageBridge {
  const { transport } = options
  const sessions = new Map<string, Session>()
  /** The user's answers by client name, for this page load only (never stored). */
  const answers = new Map<string, boolean>()
  /** Open or queued prompts by client name; one is shown at a time. */
  const prompts = new Map<string, Prompt>()
  let queue: Promise<unknown> = Promise.resolve()
  let welcomes = 0
  /** Calls of released sessions still running, Disconnect or not (`onClients`' `finishing`). */
  let unsettled = 0

  const send = <M extends BridgeMessage>(key: string, fields: Unversioned<M>) =>
    transport.send(message<M>({ ...fields, ...(key ? { session: key } : {}) } as Unversioned<M>))
  const current = (session: Session) => sessions.get(session.key) === session

  function publish(): void {
    const welcomed = [...sessions.values()]
      .filter((session) => session.welcomed !== undefined)
      .sort((a, b) => a.welcomed! - b.welcomed!)
    options.onClients([...new Set(welcomed.map((session) => session.name!))], unsettled > 0)
  }

  /** The user's answer for `name`: remembered, or asked once while sessions wait for it. */
  async function approval(session: Session, name: string): Promise<boolean | undefined> {
    const known = answers.get(name)
    if (known !== undefined) return known
    let prompt = prompts.get(name)
    if (!prompt) {
      const stop = new AbortController()
      const answer = queue.then(async () => {
        if (stop.signal.aborted) return undefined
        let allowed: boolean
        try {
          allowed = await options.ask(name, stop.signal)
        } catch {
          return false // a prompt that failed to show declines, and is not remembered
        }
        if (stop.signal.aborted) return undefined
        answers.set(name, allowed)
        return allowed
      })
      const created: Prompt = { answer, waiters: 0, stop }
      prompt = created
      prompts.set(name, created)
      queue = answer.finally(() => {
        if (prompts.get(name) === created) prompts.delete(name)
      })
    }
    const waiting = prompt
    waiting.waiters++
    let left = false
    const leave = () => {
      if (left) return
      left = true
      if (--waiting.waiters > 0) return
      waiting.stop.abort()
      if (prompts.get(name) === waiting) prompts.delete(name)
    }
    session.leave = leave
    try {
      return await waiting.answer
    } finally {
      left = true
      if (session.leave === leave) session.leave = undefined
    }
  }

  async function hello(key: string, msg: HelloMessage): Promise<void> {
    let session = sessions.get(key)
    if (!session) {
      session = { key, calls: new Map() }
      sessions.set(key, session)
    }
    session.leave?.()
    const run = options.panelRuns?.welcomes(msg.client)
    session.run = run
    const id = msg.id !== undefined ? { id: msg.id } : {}
    if (run === undefined && options.refuses?.()) {
      end(session)
      return send<DeniedMessage>(key, { type: 'denied', ...id, reason: 'in-app-ai' })
    }
    const allowed = run !== undefined || (await approval(session, msg.client.name))
    if (!current(session) || allowed === undefined) return
    if (!allowed) return send<DeniedMessage>(key, { type: 'denied', ...id, reason: 'declined' })
    if (run === undefined) options.onAllowed?.()
    session.name = msg.client.name
    session.token = msg.client.token
    session.welcomed ??= ++welcomes
    send<WelcomeMessage>(key, {
      type: 'welcome',
      ...id,
      app: {
        kind: transport.kind,
        version: options.version,
        controlVersion: options.controlVersion,
      },
    })
    publish()
  }

  const controlOf = (session: Session): Promise<WorkspaceControl> => {
    session.control ??= Promise.resolve()
      .then(() => options.createControl(session.token))
      .catch((error: unknown) => {
        session.control = undefined
        throw error
      })
    return session.control
  }

  async function listTools(key: string, msg: ListToolsMessage): Promise<void> {
    const id = msg.id !== undefined ? { id: msg.id } : {}
    const session = sessions.get(key)
    if (session?.welcomed === undefined)
      return send<DeniedMessage>(key, { type: 'denied', ...id, reason: 'not-welcomed' })
    let listed: ReturnType<WorkspaceControl['listTools']>
    try {
      listed = (await controlOf(session)).listTools()
    } catch {
      // the page may still be loading its modules: once more after a moment
      await new Promise((resolve) => setTimeout(resolve, CONTROL_RETRY_MS))
      try {
        listed = (await controlOf(session)).listTools()
      } catch {
        return send<DeniedMessage>(key, { type: 'denied', ...id, reason: 'control-unavailable' })
      }
    }
    if (!current(session)) return
    send<ToolsMessage>(key, {
      type: 'tools',
      ...id,
      version: listed.version,
      tools: listed.tools as unknown as ToolInfo[],
    })
  }

  async function call(key: string, msg: CallMessage): Promise<void> {
    const answer = (reply: Reply) => send<ResultMessage>(key, { type: 'result', id: msg.id, reply })
    const session = sessions.get(key)
    if (session?.welcomed === undefined)
      return answer(fail('forbidden', 'Send hello and wait until the user allows the connection.'))
    if (session.closing)
      return answer(
        fail('forbidden', 'The user chose GladOffice’s own AI; this connection is closing.'),
      )
    if (session.calls.has(msg.id))
      return answer(fail('invalid', 'A call with this id is still running.'))
    const abort = new AbortController()
    session.calls.set(msg.id, abort)
    let reply: Reply
    try {
      const control = await controlOf(session)
      reply = (await control.call(msg.tool, msg.input, { signal: abort.signal })) as Reply
    } catch {
      reply = fail('invalid', 'The workspace could not answer.')
    } finally {
      if (session.calls.get(msg.id) === abort) session.calls.delete(msg.id)
      // a released session takes no new call: this one was running when it was released
      if (session.closing) {
        unsettled -= 1
        publish()
      }
    }
    if (!current(session)) return
    answer(reply)
    if (session.closing && !session.calls.size) bye(session, session.closing)
  }

  /** No new call from now on; the running ones count until they settle (`unsettled`). */
  function letGo(session: Session, reason: string): void {
    if (session.closing) return
    session.closing = reason
    unsettled += session.calls.size
  }

  function bye(session: Session, reason: string): void {
    send<ByeMessage>(session.key, { type: 'bye', reason })
    end(session)
  }

  /** Forget a session: its prompt, its pending calls and its runs. */
  function end(session: Session | undefined): void {
    if (!session || !current(session)) return
    sessions.delete(session.key)
    session.leave?.()
    for (const pending of session.calls.values()) pending.abort()
    session.calls.clear()
    void session.control?.then((control) => control.endRuns()).catch(() => undefined)
    if (session.welcomed !== undefined) publish()
  }

  function receive(result: ParseResult): void {
    if (!result.ok) {
      const reply = replyToInvalid(result)
      if (reply) transport.send(reply)
      // another version or an oversize message closes the connection: here, its session
      if (result.reason !== 'invalid') end(sessions.get(result.session ?? ''))
      return
    }
    const msg = result.message
    const key = msg.session ?? ''
    switch (msg.type) {
      case 'hello':
        return void hello(key, msg)
      case 'list_tools':
        return void listTools(key, msg)
      case 'call':
        return void call(key, msg)
      case 'cancel':
        return sessions.get(key)?.calls.get(msg.id)?.abort()
      case 'bye': {
        // its running calls count until they settle, as at Disconnect: one may still bring
        // its tab forward
        const session = sessions.get(key)
        if (session) letGo(session, 'bye')
        return end(session)
      }
      case 'open_check': {
        // answered without a welcome: it names only the tabs holding that path
        const pageId = msg.pageId ?? 'page'
        const open = (options.tabPaths?.() ?? [])
          .filter((tab) => tab.path && samePath(tab.path, msg.path, options.caselessPaths))
          .map(({ tabId, title, dirty }) => ({ pageId, tabId, title: title.slice(0, 1024), dirty }))
        return send<OpenStatusMessage>(key, { type: 'open_status', id: msg.id, open })
      }
      default:
      // answers, `pages` and the hop C and D messages are not for the page
    }
  }

  transport.listen(receive)
  options.panelRuns?.onEnd((token) => {
    for (const session of [...sessions.values()])
      if (session.run === token) bye(session, REASONS.agentEnded)
  })
  return {
    disconnect() {
      for (const session of [...sessions.values()]) {
        letGo(session, 'disconnect')
        bye(session, 'disconnect')
      }
      answers.clear()
    },
    close() {
      for (const session of [...sessions.values()]) end(session)
      // a page restored from the back/forward cache is a new load (browser-bridge.md, Approval)
      answers.clear()
    },
    release(reason) {
      for (const session of [...sessions.values()])
        if (session.run === undefined) {
          letGo(session, reason)
          if (!session.calls.size) bye(session, reason)
        }
      publish()
    },
  }
}

/** The page's window, as hop D needs it (a fake one in tests). */
export interface BridgeWindow extends OwnWindow {
  postMessage(message: unknown, targetOrigin: string): void
}

/**
 * Hop D: the content script's envelopes come in through `deliver` (the startup listener,
 * page-bridge-listener.ts, hands them over) and answers go out with `postMessage` to this
 * window's own origin.
 */
export function createWindowTransport(
  win: BridgeWindow,
): BridgeTransport & { deliver(event: WindowMessageEvent): void } {
  let receiver: ((result: ParseResult) => void) | undefined
  return {
    kind: 'web',
    send: (msg) => win.postMessage(pageEnvelope('to-ext', msg), win.location.origin),
    listen(receive) {
      receiver = receive
    },
    deliver(event) {
      const result = readPageEvent(event, 'to-page', win)
      if (result) receiver?.(result)
    },
  }
}

/**
 * The desktop app (docs/spec/browser-bridge.md, Desktop endpoint): its mail is NDJSON
 * bytes, handed in through `deliver` (the startup listener, page-bridge-listener.ts, calls
 * it), and answers go out as NDJSON lines through `send` (the app routes each by its
 * `session`).
 */
export function createDesktopTransport(
  send: (lines: string) => Promise<void>,
): BridgeTransport & { deliver(bytes: Uint8Array): void } {
  let receiver: ((result: ParseResult) => void) | undefined
  const decoder = createLineDecoder((result) => receiver?.(result))
  return {
    kind: 'desktop',
    send(msg) {
      let line: string
      try {
        line = encodeLine(msg)
      } catch {
        return console.error('GladOffice could not send a bridge message: it is too large.')
      }
      send(line).catch((error: unknown) =>
        console.error('GladOffice could not send a bridge message', error),
      )
    },
    listen(receive) {
      receiver = receive
    },
    deliver: (bytes) => decoder.push(bytes),
  }
}
