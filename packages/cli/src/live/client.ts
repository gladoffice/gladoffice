// SPDX-License-Identifier: Apache-2.0
/**
 * The CLI side of hop B (docs/spec/browser-bridge.md): find a running GladOffice
 * endpoint, connect to its socket and talk protocol v1 over NDJSON.
 */
import { homedir } from 'node:os'
import { createConnection, type Socket } from 'node:net'
import {
  createLineDecoder,
  encodeLine,
  message,
  type AppInfo,
  type ClientInfo,
  type BridgeMessage,
  type ByeMessage,
  type Json,
  type PageInfo,
  type Reply,
  type ToolInfo,
  type Unversioned,
} from '@gladoffice/bridge-protocol'
import {
  endpointDirectory,
  listEndpoints,
  pickEndpoint,
  removeEndpoint,
  type Endpoint,
} from '@gladoffice/bridge-protocol/node'
import { CliError, EXIT } from '../result'

/** The control versions this CLI speaks (`CONTROL_VERSION` in apps/web/src/control.ts). */
const KNOWN_CONTROL_VERSIONS: readonly number[] = [1]

/** The endpoint directory; `GLADOFFICE_HOME` moves it like the rest of the CLI's files. */
export function liveDirectory(env: NodeJS.ProcessEnv): string {
  return endpointDirectory({ env, home: env.GLADOFFICE_HOME || homedir() })
}

/** The page could not create its workspace control (it is loading or reloading). */
export const CONTROL_UNAVAILABLE = 'control-unavailable'
/** The page uses its own AI (docs/spec/ai.md, One AI at a time). */
const IN_APP_AI = 'in-app-ai'

/** No app to talk to, a declined connection or a lost one. */
export function unavailable(message: string, suggestion?: string): CliError {
  return new CliError(
    EXIT.unavailable,
    message,
    { needs: 'app' },
    {
      reason: 'live_unavailable',
      ...(suggestion ? { suggestion } : {}),
    },
  )
}

const NO_APP_HINT =
  'open GladOffice in a browser with the GladOffice extension (and run `gladoffice mcp install` once), or start the desktop app'

// The bridge has no progress reports. Allow more than the editor's 30-minute work cap.
const REQUEST_TIMEOUT_MS = 60 * 60_000
const CANCELLED: Reply = { ok: false, code: 'stale', message: 'The request was canceled.' }

type Pending = { resolve: (msg: BridgeMessage) => void; reject: (error: Error) => void }

/** One socket connection to an endpoint: one session on the page side. */
export class LiveConnection {
  private readonly pending = new Map<string, Pending>()
  private next = 0
  private ended: Error | undefined
  /** Called when the page or the endpoint ends the session. */
  onEnd: ((reason: string) => void) | undefined

  private constructor(
    readonly endpoint: Endpoint,
    private readonly socket: Socket,
  ) {
    const decoder = createLineDecoder((result) => {
      if (result.ok) this.receive(result.message)
    })
    socket.on('data', (data: Buffer) => decoder.push(data))
    socket.on('error', () => {})
    socket.on('close', () => this.end('closed'))
  }

  /** Connects to the newest endpoint, or the one `app` names (`web`, `desktop` or a pid). */
  static async open(env: NodeJS.ProcessEnv, app?: string): Promise<LiveConnection> {
    const dir = liveDirectory(env)
    let endpoints = await listEndpoints(dir)
    for (;;) {
      const endpoint = pickEndpoint(endpoints, app)
      if (!endpoint)
        throw unavailable(
          app ? `no running GladOffice app matches --app ${app}` : 'no GladOffice app is running',
          NO_APP_HINT,
        )
      try {
        return new LiveConnection(endpoint, await connect(endpoint.address))
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== 'ECONNREFUSED' && code !== 'ENOENT') throw error
        // a reused pid, or a relay that died without cleaning up
        await removeEndpoint(dir, endpoint.kind, endpoint.pid)
        endpoints = endpoints.filter((e) => e !== endpoint)
      }
    }
  }

  get closed(): boolean {
    return this.ended !== undefined
  }

  private receive(msg: BridgeMessage) {
    if (msg.type === 'bye') {
      this.end(msg.reason)
      return
    }
    const id = 'id' in msg ? msg.id : undefined
    const waiting = id ? this.pending.get(id) : undefined
    if (!waiting || !id) return
    this.pending.delete(id)
    waiting.resolve(msg)
  }

  private end(reason: string, destroy = true) {
    if (this.ended) return
    this.ended = unavailable(
      reason === 'page-closed'
        ? 'the GladOffice tab was closed or reloaded'
        : reason === 'disconnect'
          ? 'the user disconnected the outside AI in GladOffice'
          : reason === IN_APP_AI
            ? 'the user chose GladOffice’s own AI'
            : `the connection to GladOffice ended (${reason})`,
      'connect again',
    )
    for (const waiting of this.pending.values()) waiting.reject(this.ended)
    this.pending.clear()
    if (destroy) this.socket.destroy()
    this.onEnd?.(reason)
  }

  private send(msg: BridgeMessage) {
    if (this.ended) throw this.ended
    this.socket.write(encodeLine(msg))
  }

  /** Sends a request and waits for the answer with its id. */
  async request(
    fields: Unversioned,
    options: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<BridgeMessage> {
    if (this.ended) throw this.ended
    const id = `c${++this.next}`
    const answer = new Promise<BridgeMessage>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
    })
    this.send(message({ ...fields, id } as Unversioned))
    const stop = (timedOut: boolean) => {
      const waiting = this.pending.get(id)
      if (!waiting) return
      this.pending.delete(id)
      if (fields.type === 'call') this.send(message({ type: 'cancel', id }))
      if (timedOut) waiting.reject(unavailable('GladOffice did not answer in time'))
      else waiting.resolve(message({ type: 'result', id, reply: CANCELLED }))
    }
    const timer = setTimeout(() => stop(true), options.timeoutMs ?? REQUEST_TIMEOUT_MS)
    const abort = () => stop(false)
    options.signal?.addEventListener('abort', abort, { once: true })
    try {
      return await answer
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
    }
  }

  /** Asks the page for a session; the user approves `name` there. */
  async hello(client: ClientInfo, pageId?: string): Promise<{ app: AppInfo; pageId?: string }> {
    const answer = await this.request({ type: 'hello', client, ...(pageId ? { pageId } : {}) })
    if (answer.type === 'denied')
      throw unavailable(
        answer.reason === 'no-page'
          ? pageId
            ? `no GladOffice tab has the page id ${pageId}`
            : 'no GladOffice tab is open'
          : answer.reason === 'declined'
            ? 'the user declined the connection in GladOffice'
            : answer.reason === IN_APP_AI
              ? 'GladOffice is using its own AI'
              : `GladOffice refused the connection (${answer.reason})`,
        answer.reason === 'declined'
          ? 'ask the user to allow it; a declined name is asked again after the page reloads'
          : answer.reason === IN_APP_AI
            ? 'ask the user to choose Outside AI in the AI panel, then call live_connect again'
            : 'open GladOffice in the browser, or check `gladoffice live status`',
      )
    if (answer.type !== 'welcome') throw unavailable(`unexpected answer: ${answer.type}`)
    if (!KNOWN_CONTROL_VERSIONS.includes(answer.app.controlVersion)) {
      this.close('unsupported-version')
      throw unavailable(
        `GladOffice speaks control version ${answer.app.controlVersion}, which this CLI does not know`,
        'update gladoffice',
      )
    }
    return { app: answer.app, ...(answer.pageId ? { pageId: answer.pageId } : {}) }
  }

  /** The endpoint's GladOffice tabs (no hello needed). */
  async pages(timeoutMs = 5000): Promise<PageInfo[]> {
    const answer = await this.request({ type: 'pages' }, { timeoutMs })
    return answer.type === 'pages' ? (answer.pages ?? []) : []
  }

  async listTools(): Promise<{ version: number; tools: ToolInfo[] }> {
    const answer = await this.request({ type: 'list_tools' })
    if (answer.type === 'tools') return { version: answer.version, tools: answer.tools }
    if (answer.type === 'denied' && answer.reason === CONTROL_UNAVAILABLE)
      throw new CliError(
        EXIT.file,
        'the GladOffice page could not start its workspace control; it is probably still loading or reloading',
        { denied: CONTROL_UNAVAILABLE },
        {
          reason: 'live_unavailable',
          suggestion: 'wait a few seconds until the page has loaded, then connect again',
        },
      )
    throw unavailable(
      answer.type === 'denied'
        ? `GladOffice refused the tool list (${answer.reason})`
        : `unexpected answer: ${answer.type}`,
    )
  }

  /** `control.call()` on the page; an abort sends `cancel` and the call ends `stale`. */
  async call(tool: string, input: { [key: string]: Json }, signal?: AbortSignal): Promise<Reply> {
    if (signal?.aborted) return CANCELLED
    const answer = await this.request(
      { type: 'call', tool, input } as Unversioned,
      signal ? { signal } : {},
    )
    if (answer.type !== 'result') throw unavailable(`unexpected answer: ${answer.type}`)
    return answer.reply
  }

  /** Says bye and closes the socket. */
  close(reason = 'disconnect'): void {
    if (this.ended) return
    // end() flushes the bye before closing; destroying here could drop it
    this.socket.end(encodeLine(message<ByeMessage>({ type: 'bye', reason })))
    this.end(reason, false)
  }
}

function connect(address: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(address)
    socket.once('connect', () => {
      socket.removeListener('error', reject)
      resolve(socket)
    })
    socket.once('error', reject)
  })
}
