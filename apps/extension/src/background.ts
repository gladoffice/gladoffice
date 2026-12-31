// SPDX-License-Identifier: Apache-2.0
// The extension background (docs/spec/browser-bridge.md, Extension): it keeps the
// GladOffice tabs whose page announced `page_ready`, opens the native port to the relay
// while there are any, and forwards between the port (hop C, chunked) and the tabs'
// content scripts (also chunked: a runtime port carries at most 64 MiB). It answers
// `pages` itself and binds each session to the tab that welcomed it. Agent host
// messages (docs/spec/ai-acp.md) need no session: they go by the tab's pageId, and only
// as the user's local agent settings (the options page's) allow, resolved from them, and
// a tab's agent lines go pinned to the host's own MCP server and folder.
import {
  AGENT_PAGE_TYPES,
  NATIVE_HOST_NAME,
  isAgentMessageType,
  localAgentRun,
  normalizeLocalAgentSettings,
  pinAgentLine,
  REASONS,
  chunkMessage,
  createReassembler,
  message,
  parseMessage,
  replyToInvalid,
  type AgentLinePin,
  type AgentMessage,
  type AgentRun,
  type BridgeMessage,
  type OpenTab,
  type PageInfo,
  type ParseFailure,
  type Reassembler,
  type Unversioned,
} from '@gladoffice/bridge-protocol'
import {
  PAGE_PORT,
  POPUP_PORT,
  type HostState,
  type PagePortMessage,
  type Port,
  type Status,
} from './browser'

export interface BackgroundApi {
  connectNative(name: string): Port
  onConnect(listener: (port: Port) => void): void
  /** Chrome's `runtime.lastError` text, read while a port's onDisconnect runs. */
  lastError(): string | undefined
  /** The local agent settings the options page saved (anything; normalized here). */
  agentSettings(): Promise<unknown>
  onAgentSettingsChange(listener: () => void): void
  /** Opens the extension's options page. */
  openOptions(): void
  /** Development builds log what they drop. */
  log?(...args: unknown[]): void
  /** The exact origins a `page` port may come from (browser-bridge.md, Page origins). */
  pageOrigins: readonly string[]
}

const originOf = (url: string | undefined): string | undefined => {
  try {
    return url ? new URL(url).origin : undefined
  } catch {
    return undefined
  }
}

/** A native port that lived this long without closing is taken as connected. */
export const SETTLE_MS = 400
/** After the last tab goes the relay stays this long, so a reload keeps its endpoint. */
export const CLOSE_GRACE_MS = 10_000
/** Reconnect delays after the host exits while tabs are open: 1 s, 2 s, … 30 s. */
const RETRY_MIN_MS = 1000
const RETRY_MAX_MS = 30_000
/** A connection that lasted this long resets the backoff. */
const STABLE_MS = 10_000
/** How long the tabs have to answer `open_check` before the open ones are reported as incomplete. */
const OPEN_CHECK_MS = 500
/** How much longer the whole answer is waited for, as long as the connector listens. */
const OPEN_CHECK_LATE_MS = 3000
/** Focus and popup retries for a missing host are at most this frequent. */
const EVENT_RETRY_MS = 1000

interface Page {
  pageId: string
  port: Port
  title: string
  focusedAt: number
  readyAt: number
  ready: boolean
  reassembler: Reassembler
}
/** An `open_check` the tabs are answering. */
interface OpenCheck {
  /** The pages that have not answered yet. */
  waiting: Set<string>
  open: OpenTab[]
  /** The incomplete answer is out. */
  late?: true
  timer: ReturnType<typeof setTimeout>
  answer(open: OpenTab[], incomplete?: true): void
}
interface Session {
  pageId: string
  /** The page welcomed it; until then its hello is pending there. */
  bound: boolean
}

/** Which state a native port's closing leaves the host in, from the browser's words. */
function classifyClose(error: string | undefined): {
  host: HostState
  detail?: string
} {
  // Chrome: "Specified native messaging host not found."; Firefox: "No such native application …"
  if (error && /not found|no such native application/i.test(error)) return { host: 'missing' }
  if (error && /forbidden/i.test(error)) return { host: 'forbidden' }
  return { host: 'failed', ...(error ? { detail: error } : {}) }
}

export function createBackground(api: BackgroundApi) {
  const log = api.log ?? (() => {})
  const pages = new Map<string, Page>()
  const sessions = new Map<string, Session>()
  const popups = new Set<Port>()
  /** What each running agent's lines are pinned to, from the `agent_started` passed on, by page and agent. */
  const agentPins = new Map<string, AgentLinePin>()
  /** Every agent a tab asked the host to start that has not exited, by page and agent. */
  const agents = new Map<string, { pageId: string; agent: string }>()
  const agentKey = (pageId: string, agent: string) => `${pageId}\u0000${agent}`
  const forgetPins = (pageId?: string) => {
    for (const map of [agentPins, agents])
      for (const key of [...map.keys()])
        if (pageId === undefined || key.startsWith(`${pageId}\u0000`)) map.delete(key)
  }
  let host: HostState = 'idle'
  let detail: string | undefined
  let native: Port | undefined
  let nativeReassembler = createReassembler()
  let openedAt = 0
  let attempts = 0
  let lastAttempt = -Infinity
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let closeTimer: ReturnType<typeof setTimeout> | undefined
  let probe: Port | undefined
  /** Open checks by session and id. */
  const openChecks = new Map<string, OpenCheck>()
  const checkKey = (session: string | undefined, id: string) => `${session ?? ''}\u0000${id}`
  const finishCheck = (key: string) => {
    const check = openChecks.get(key)
    if (!check) return
    openChecks.delete(key)
    clearTimeout(check.timer)
    check.answer(check.open)
  }
  /** A page answered, or left: the check ends once every page has. */
  const pageAnswered = (key: string, pageId: string, open: OpenTab[]) => {
    const check = openChecks.get(key)
    if (!check?.waiting.delete(pageId)) return
    // each tab is named under the pageId of the page that answered
    for (const tab of open) check.open.push({ ...tab, pageId })
    if (!check.waiting.size) finishCheck(key)
    // another tab may never answer: what this one has open must not be lost with it
    else if (check.late && open.length) check.answer(check.open, true)
  }

  const readyPages = () => [...pages.values()].filter((page) => page.ready)
  /** Where a hello without pageId goes: the last focused tab, else the newest. */
  const defaultPage = () =>
    readyPages().reduce<Page | undefined>(
      (best, page) =>
        !best ||
        page.focusedAt > best.focusedAt ||
        (page.focusedAt === best.focusedAt && page.readyAt > best.readyAt)
          ? page
          : best,
      undefined,
    )
  const pageList = (): PageInfo[] => {
    const focused = defaultPage()
    return readyPages().map((page) => ({
      pageId: page.pageId,
      title: page.title,
      focused: page === focused,
    }))
  }

  // ---- popup ----

  const status = (): Status => ({
    host,
    ...(host === 'failed' && detail ? { detail } : {}),
    pages: pageList(),
    clients: [...sessions.values()].filter((session) => session.bound).length,
  })
  const notify = () => {
    const now = status()
    for (const popup of popups) post(popup, now)
  }
  const setHost = (next: HostState, why?: string) => {
    host = next
    detail = why
    notify()
  }

  // ---- sending ----

  /** Post to a port that may have gone away meanwhile. */
  function post(port: Port, value: unknown): boolean {
    try {
      port.postMessage(value)
      return true
    } catch (error) {
      log('post failed', error)
      return false
    }
  }
  function send(port: Port | undefined, msg: BridgeMessage, wrap: boolean) {
    if (!port) return
    let parts: BridgeMessage[]
    try {
      parts = chunkMessage(msg)
    } catch (error) {
      // larger than the protocol allows: a call or result still gets its answer
      log('message too large', error)
      if (msg.type === 'result' || msg.type === 'call') {
        const failed = message({
          type: 'result',
          id: msg.id,
          reply: {
            ok: false,
            code: 'invalid',
            message: 'The message is too large for the bridge.',
          },
          ...(msg.session ? { session: msg.session } : {}),
        })
        toNative(failed)
      }
      return
    }
    for (const part of parts) if (!post(port, wrap ? { msg: part } : part)) return
  }
  const toNative = (msg: BridgeMessage) => send(native, msg, false)
  const toPage = (page: Page, msg: BridgeMessage) => send(page.port, msg, false)
  const reply = <M extends BridgeMessage>(request: BridgeMessage, fields: Unversioned<M>) =>
    toNative(
      message<M>({
        ...fields,
        ...(request.session ? { session: request.session } : {}),
      } as Unversioned<M>),
    )

  // ---- the native port ----

  function clearTimer(timer: ReturnType<typeof setTimeout> | undefined) {
    if (timer !== undefined) clearTimeout(timer)
  }

  function openNative() {
    clearTimer(retryTimer)
    retryTimer = undefined
    clearTimer(closeTimer)
    closeTimer = undefined
    if (native) return
    lastAttempt = Date.now()
    let port: Port
    try {
      port = api.connectNative(NATIVE_HOST_NAME)
    } catch (error) {
      setHost('failed', String(error))
      return
    }
    native = port
    nativeReassembler = createReassembler()
    openedAt = Date.now()
    setHost('connecting')
    clearTimer(settleTimer)
    settleTimer = setTimeout(() => {
      if (native === port && host === 'connecting') setHost('connected')
    }, SETTLE_MS)
    port.onMessage.addListener((value) => {
      if (native !== port) return
      if (host === 'connecting') setHost('connected')
      fromNative(value)
    })
    port.onDisconnect.addListener(() => {
      if (native !== port) return
      const error = port.error?.message ?? api.lastError()
      dropNative()
      const lived = Date.now() - openedAt
      if (lived >= STABLE_MS) attempts = 0
      const closed = classifyClose(error)
      setHost(closed.host, closed.detail)
      log('native port closed', error)
      if (closed.host === 'failed' && readyPages().length > 0) {
        const delay = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** attempts)
        attempts++
        retryTimer = setTimeout(() => {
          retryTimer = undefined
          if (readyPages().length > 0) openNative()
        }, delay)
      }
    })
  }

  /** Forget the native port: the relay is gone, and with it every client. */
  function dropNative() {
    native = undefined
    clearTimer(settleTimer)
    nativeReassembler.clear()
    // the relay that ran them is gone, and a new one does not know them: the pages end them
    for (const { pageId, agent } of agents.values()) {
      const page = pages.get(pageId)
      if (page)
        toPage(page, message({ type: 'agent_exit', agent, code: null, reason: 'failed', pageId }))
    }
    forgetPins()
    // the pages end their runs
    for (const [session, { pageId }] of sessions) {
      const page = pages.get(pageId)
      if (page) toPage(page, message({ type: 'bye', session, reason: REASONS.closed }))
    }
    sessions.clear()
  }

  /**
   * The connector speaks another protocol version: close it and wait for the user to
   * update it (Try again, or a tab's focus, reaches it again); no retry timer.
   */
  function outdated() {
    const port = native
    dropNative()
    port?.disconnect()
    setHost('outdated')
  }

  function closeNative() {
    clearTimer(settleTimer)
    clearTimer(retryTimer)
    retryTimer = undefined
    const port = native
    native = undefined
    sessions.clear()
    forgetPins()
    if (port) {
      port.disconnect()
      setHost(host === 'connected' ? 'installed' : host === 'connecting' ? 'idle' : host)
    }
  }

  /** Reach the host again now, after a focus or the popup's request; not too often. */
  function retryNow() {
    if (Date.now() - lastAttempt >= EVENT_RETRY_MS) reach()
  }
  /** Open the native port for the tabs, or without any, probe whether it is installed. */
  function reach() {
    if (native) return
    if (readyPages().length > 0) openNative()
    else probeHost()
  }

  /** Without a tab, find out whether the host is installed: start it and let it go. */
  function probeHost() {
    if (native || probe) return
    let port: Port
    lastAttempt = Date.now()
    try {
      port = api.connectNative(NATIVE_HOST_NAME)
    } catch (error) {
      setHost('failed', String(error))
      return
    }
    probe = port
    setHost('connecting')
    const timer = setTimeout(() => {
      if (probe !== port) return
      probe = undefined
      port.disconnect()
      if (!native) setHost('installed')
    }, SETTLE_MS)
    port.onDisconnect.addListener(() => {
      if (probe !== port) return
      probe = undefined
      clearTimeout(timer)
      if (native) return
      const closed = classifyClose(port.error?.message ?? api.lastError())
      setHost(closed.host, closed.detail)
    })
  }

  // ---- routing ----

  function invalid(failure: ParseFailure, to: (msg: BridgeMessage) => void) {
    log('refused a message', failure)
    const answer = replyToInvalid(failure)
    if (answer) to(answer)
  }

  function fromNative(value: unknown) {
    const parsed = parseMessage(value)
    if (!parsed.ok) {
      if (parsed.reason !== 'unsupported-version') return invalid(parsed, toNative)
      invalid(parsed, toNative)
      return outdated()
    }
    const whole = nativeReassembler.push(parsed.message)
    if (!whole) return
    if (!whole.ok) return invalid(whole, toNative)
    const msg = whole.message
    if (isAgentMessageType(msg.type)) {
      // the agent host's answers go to the tab they name, never by session
      const page = msg.pageId !== undefined ? pages.get(msg.pageId) : undefined
      const fromHost = msg.type === 'agent_line' || !AGENT_PAGE_TYPES.includes(msg.type)
      if (!fromHost || !page?.ready) return log('dropped an agent message from the host', msg.type)
      if (msg.type === 'agent_started')
        agentPins.set(agentKey(page.pageId, msg.agent), { mcp: msg.mcp, cwd: msg.cwd })
      if (msg.type === 'agent_exit') {
        agentPins.delete(agentKey(page.pageId, msg.agent))
        agents.delete(agentKey(page.pageId, msg.agent))
      }
      return toPage(page, msg)
    }
    const session = msg.session ? sessions.get(msg.session) : undefined
    const target = () =>
      msg.pageId !== undefined
        ? pages.get(msg.pageId)
        : session
          ? pages.get(session.pageId)
          : defaultPage()
    const forward = (page: Page) => toPage(page, { ...msg, pageId: page.pageId })
    switch (msg.type) {
      case 'pages':
        if (msg.pages) return log('dropped a pages answer from the host')
        return reply(msg, {
          type: 'pages',
          ...(msg.id ? { id: msg.id } : {}),
          // a title names the person's file, and clients ask before the person allows them
          pages: pageList().map((page) => ({ ...page, title: '' })),
        })
      case 'hello': {
        const page = msg.pageId !== undefined ? pages.get(msg.pageId) : defaultPage()
        if (!page?.ready)
          return reply(msg, {
            type: 'denied',
            ...(msg.id ? { id: msg.id } : {}),
            reason: REASONS.noPage,
          })
        if (msg.session) sessions.set(msg.session, { pageId: page.pageId, bound: false })
        return forward(page)
      }
      case 'list_tools':
      case 'call':
      case 'cancel': {
        const page = target()
        if (page?.ready) return forward(page)
        if (msg.type === 'call')
          return reply(msg, {
            type: 'result',
            id: msg.id,
            reply: { ok: false, code: 'stale', message: 'No GladOffice page is open.' },
          })
        if (msg.type === 'list_tools')
          return reply(msg, {
            type: 'denied',
            ...(msg.id ? { id: msg.id } : {}),
            reason: REASONS.noPage,
          })
        return
      }
      case 'open_check': {
        // asked without hello: every GladOffice tab answers for its own documents
        const asked = readyPages().filter(
          (page) => msg.pageId === undefined || page.pageId === msg.pageId,
        )
        const answer = (open: OpenTab[], incomplete?: true) =>
          reply(msg, {
            type: 'open_status',
            id: msg.id,
            open,
            ...(incomplete ? { incomplete } : {}),
          })
        if (!asked.length) return answer([])
        const key = checkKey(msg.session, msg.id)
        finishCheck(key)
        const check: OpenCheck = {
          waiting: new Set(asked.map((page) => page.pageId)),
          open: [],
          timer: setTimeout(() => {
            check.late = true
            answer(check.open, true)
            check.timer = setTimeout(() => openChecks.delete(key), OPEN_CHECK_LATE_MS)
          }, OPEN_CHECK_MS),
          answer,
        }
        openChecks.set(key, check)
        for (const page of asked) forward(page)
        return
      }
      case 'bye': {
        // the connector refuses our protocol version
        if (!msg.session && msg.reason === REASONS.unsupportedVersion) return outdated()
        // a client that never said hello (`live status`, a probe) has nothing to end
        if (msg.session && !session) return
        const page = target()
        if (msg.session) sessions.delete(msg.session)
        if (page?.ready) forward(page)
        notify()
        return
      }
      default:
        return log('dropped a message from the host', msg.type)
    }
  }

  function fromPage(page: Page, value: PagePortMessage) {
    if ('state' in value) {
      const { title, focused } = value.state ?? {}
      if (typeof title === 'string') page.title = title.slice(0, 1024)
      if (focused === true) page.focusedAt = Date.now()
      if (page.ready) {
        if (focused === true) retryNow()
        notify()
      }
      return
    }
    const parsed = parseMessage(value.msg)
    if (!parsed.ok) return invalid(parsed, (msg) => toPage(page, msg))
    const whole = page.reassembler.push(parsed.message)
    if (!whole) return
    if (!whole.ok) return invalid(whole, (msg) => toPage(page, msg))
    const msg = whole.message
    if (msg.type === 'page_ready') {
      if (page.ready) return
      page.ready = true
      page.readyAt = Date.now()
      openNative()
      notify()
      return
    }
    if (!page.ready) return log('dropped a message from a page that is not ready')
    if (msg.type === 'open_status')
      return pageAnswered(checkKey(msg.session, msg.id), page.pageId, msg.open)
    if (isAgentMessageType(msg.type)) {
      if (!AGENT_PAGE_TYPES.includes(msg.type))
        return log('dropped an agent message from a page', msg.type)
      // in order, each after the settings are read
      const agentMsg = msg as AgentMessage
      agentWork = agentWork
        .then(() => fromPageAgent(page, agentMsg))
        .catch((error: unknown) => log('agent message failed', error))
      return
    }
    if (!msg.session) return log('dropped a page message without a session', msg.type)
    const session = sessions.get(msg.session)
    // a page answers only its own clients
    if (session && session.pageId !== page.pageId)
      return log('dropped a message for a session of another page')
    switch (msg.type) {
      case 'welcome':
        sessions.set(msg.session, { pageId: page.pageId, bound: true })
        toNative({ ...msg, pageId: page.pageId })
        return notify()
      case 'denied':
        if (session && !session.bound) sessions.delete(msg.session)
        return toNative(msg)
      case 'bye':
        sessions.delete(msg.session)
        toNative(msg)
        return notify()
      case 'tools':
      case 'result':
        return toNative(msg)
      default:
        return log('dropped a message from a page', msg.type)
    }
  }

  // ---- agent host messages (docs/spec/ai-acp.md, Turning local agents on) ----

  let agentWork: Promise<void> = Promise.resolve()
  const agentSettings = () =>
    api.agentSettings().then(normalizeLocalAgentSettings, () => normalizeLocalAgentSettings(null))

  /**
   * A tab's agent message, rebuilt from its known fields and stamped with the tab: a probe
   * and a start carry the programs the settings allow, never the page's own.
   */
  async function fromPageAgent(page: Page, msg: AgentMessage) {
    const pageId = page.pageId
    const live = () => pages.get(pageId) === page && page.ready
    const refuse = (agent: string) =>
      toPage(page, message({ type: 'agent_exit', agent, code: null, reason: 'refused' }))
    switch (msg.type) {
      case 'agent_options':
        return api.openOptions()
      case 'agent_probe': {
        if (msg.runs !== undefined) return log('dropped a probe with programs from a page')
        const settings = await agentSettings()
        if (!live()) return
        if (!settings.enabled)
          return toPage(
            page,
            message({ type: 'agent_found', id: msg.id, enabled: false, found: [], mcp: false }),
          )
        const runs: AgentRun[] = settings.agents.flatMap((entry) => {
          const run = localAgentRun(settings, entry)
          return run ? [{ entry, ...run }] : []
        })
        return toNative(message({ type: 'agent_probe', id: msg.id, runs, pageId }))
      }
      case 'agent_start': {
        if (msg.run !== undefined) {
          log('refused a start with a program from a page')
          return refuse(msg.agent)
        }
        const run = localAgentRun(await agentSettings(), msg.entry)
        if (!live()) return
        if (!run) return refuse(msg.agent)
        agents.set(agentKey(pageId, msg.agent), { pageId, agent: msg.agent })
        return toNative(
          message({ type: 'agent_start', agent: msg.agent, entry: msg.entry, run, pageId }),
        )
      }
      case 'agent_line': {
        // only to an agent the host started for this tab, with its MCP server and folder
        const pin = agentPins.get(agentKey(pageId, msg.agent))
        const line = pin && pinAgentLine(msg.line, pin)
        if (!line) return log('dropped an agent line')
        return toNative(message({ type: 'agent_line', agent: msg.agent, line, pageId }))
      }
      case 'agent_stop':
        return toNative(
          message({
            type: 'agent_stop',
            ...(msg.agent !== undefined ? { agent: msg.agent } : {}),
            pageId,
          }),
        )
    }
  }

  // turned off, or another agent ticked or typed: every running agent stops
  api.onAgentSettingsChange(() => {
    for (const page of readyPages()) toNative(message({ type: 'agent_stop', pageId: page.pageId }))
  })

  function pageClosed(page: Page) {
    if (pages.get(page.pageId) !== page) return
    pages.delete(page.pageId)
    page.reassembler.clear()
    forgetPins(page.pageId)
    // a closed tab has nothing open
    for (const key of [...openChecks.keys()]) pageAnswered(key, page.pageId, [])
    for (const [session, { pageId }] of sessions)
      if (pageId === page.pageId) {
        sessions.delete(session)
        toNative(message({ type: 'bye', session, reason: REASONS.pageClosed }))
      }
    // its agents end with it (a closed tab, a reload, a navigation)
    if (page.ready) toNative(message({ type: 'agent_stop', pageId: page.pageId }))
    if (native && readyPages().length === 0 && closeTimer === undefined)
      closeTimer = setTimeout(() => {
        closeTimer = undefined
        if (readyPages().length === 0) closeNative()
      }, CLOSE_GRACE_MS)
    if (readyPages().length === 0) {
      clearTimer(retryTimer)
      retryTimer = undefined
    }
    notify()
  }

  api.onConnect((port) => {
    if (port.name === POPUP_PORT) {
      popups.add(port)
      port.onDisconnect.addListener(() => popups.delete(port))
      port.onMessage.addListener((value) => {
        if ((value as { retry?: unknown } | null)?.retry === true) reach()
      })
      post(port, status())
      // opening the popup is a retry (the user may just have installed the host)
      if (host !== 'installed' || readyPages().length > 0) reach()
      return
    }
    const tabId = port.sender?.tab?.id
    if (port.name !== PAGE_PORT || tabId === undefined) return port.disconnect()
    const origin = originOf(port.sender?.url)
    if (!origin || !api.pageOrigins.includes(origin)) {
      log('refused a page from', origin)
      return port.disconnect()
    }
    const pageId = String(tabId)
    // the same tab again (a navigation the old port has not reported yet)
    const old = pages.get(pageId)
    if (old) pageClosed(old)
    const page: Page = {
      pageId,
      port,
      title: '',
      focusedAt: 0,
      readyAt: 0,
      ready: false,
      reassembler: createReassembler(),
    }
    pages.set(pageId, page)
    port.onMessage.addListener((value) => {
      if (pages.get(pageId) === page && value && typeof value === 'object')
        fromPage(page, value as PagePortMessage)
    })
    port.onDisconnect.addListener(() => pageClosed(page))
  })

  return { status }
}
