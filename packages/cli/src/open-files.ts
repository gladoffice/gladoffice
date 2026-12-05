// SPDX-License-Identifier: Apache-2.0
/**
 * The open-file rule (docs/spec/agent-connector.md, Open files): before the CLI writes a
 * path it asks every running GladOffice endpoint whether a tab has that file open, and
 * refuses the write when one does; a read of a file open with unsaved changes warns.
 * No endpoint running, no question.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { createConnection } from 'node:net'
import {
  createLineDecoder,
  encodeLine,
  message,
  type OpenCheckMessage,
  type OpenTab,
} from '@gladoffice/bridge-protocol'
import { listEndpoints, type Endpoint } from '@gladoffice/bridge-protocol/node'
import { liveDirectory } from './live/client'
import { CliError, EXIT, type Warning } from './result'

/** How long an endpoint may take to answer `open_check`. */
const OPEN_CHECK_TIMEOUT_MS = 1000
/** How long an endpoint that did not answer is left out of the checks. */
const UNANSWERED_DROP_MS = 5 * 60_000

/**
 * Endpoints that did not answer in this process, by `endpointKey`: when they went quiet,
 * so they are not asked again for `UNANSWERED_DROP_MS`, and whether they were warned
 * about, so the warning comes once per process (an MCP server's whole session).
 */
const quiet = new Map<string, { since: number; warned: boolean }>()
const endpointKey = (e: Endpoint) => `${e.kind}:${e.pid}:${e.startedAt}:${e.address}`

/** A tab of a running endpoint that has the path open. */
interface OpenHit extends OpenTab {
  /** The endpoint's kind (`web` or `desktop`), for `live_connect`'s `app`. */
  app: Endpoint['kind']
  pid: number
}

interface OpenAnswer {
  open: OpenHit[]
  /** Endpoints that did not answer in time; they count as not having the file open. */
  unanswered: Endpoint[]
}

/** The tab `live save` writes for: it may write the path it has open itself. */
export interface OwnTab {
  pid: number
  pageId: string
  tabId: string
}

/** What one command run gives the open-file checks (set by `runCli`). */
interface OpenScope {
  env: NodeJS.ProcessEnv
  warn(warning: Warning): void
  /** The real paths the command read (`resolveInput`), checked for unsaved changes after it ran. */
  inputs: Set<string>
}

const scope = new AsyncLocalStorage<OpenScope>()

/** Run one command with its environment and warnings for the open-file checks. */
export function withOpenScope<T>(
  env: NodeJS.ProcessEnv,
  warn: (warning: Warning) => void,
  run: () => Promise<T>,
): Promise<T> {
  const current: OpenScope = { env, warn, inputs: new Set() }
  return scope.run(current, async () => {
    const result = await run()
    await warnUnsavedInputs(current)
    return result
  })
}

/** `resolveInput` read this real path. */
export function noteInput(real: string): void {
  scope.getStore()?.inputs.add(real)
}

/** Ask one endpoint; undefined when it did not answer in time. */
function askEndpoint(endpoint: Endpoint, path: string, ms: number): Promise<OpenTab[] | undefined> {
  return new Promise((resolve) => {
    const socket = createConnection(endpoint.address)
    const id = 'open-check'
    let settled = false
    const done = (open: OpenTab[] | undefined) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(open)
    }
    const timer = setTimeout(() => done(undefined), ms)
    const decoder = createLineDecoder((result) => {
      if (result.ok && result.message.type === 'open_status' && result.message.id === id)
        done(result.message.open)
    })
    socket.on('connect', () =>
      socket.write(encodeLine(message<OpenCheckMessage>({ type: 'open_check', id, path }))),
    )
    socket.on('data', (data: Buffer) => decoder.push(data))
    // a refused connection is a stale endpoint: it has nothing open
    socket.on('error', () => done([]))
    socket.on('close', () => done(undefined))
  })
}

/** Which tabs of the running endpoints have this real path open. */
export async function askOpen(
  env: NodeJS.ProcessEnv,
  path: string,
  ms = OPEN_CHECK_TIMEOUT_MS,
): Promise<OpenAnswer> {
  const all = await listEndpoints(liveDirectory(env)).catch(() => [] as Endpoint[])
  // a stale endpoint is dropped for a while: it counts as not having the file open
  const endpoints = all.filter((e) => {
    const q = quiet.get(endpointKey(e))
    return !q || Date.now() - q.since >= UNANSWERED_DROP_MS
  })
  const answers = await Promise.all(endpoints.map((e) => askEndpoint(e, path, ms)))
  const answer: OpenAnswer = { open: [], unanswered: [] }
  answers.forEach((open, i) => {
    const endpoint = endpoints[i]!
    const key = endpointKey(endpoint)
    if (!open) {
      answer.unanswered.push(endpoint)
      quiet.set(key, { since: Date.now(), warned: quiet.get(key)?.warned ?? false })
    } else {
      quiet.delete(key)
      for (const tab of open) answer.open.push({ ...tab, app: endpoint.kind, pid: endpoint.pid })
    }
  })
  return answer
}

/** Warn about the endpoints that did not answer, each once in this process. */
function warnUnanswered(current: OpenScope | undefined, unanswered: Endpoint[]): void {
  for (const endpoint of unanswered) {
    const q = quiet.get(endpointKey(endpoint))
    if (!current || !q || q.warned) continue
    q.warned = true
    current.warn({
      code: 'open_check_unanswered',
      message: `${endpoint.label} (${endpoint.kind} ${endpoint.pid}) did not say in time whether it has the file open; it is not asked again for five minutes`,
      suggestion: 'if the file is open in GladOffice, edit it there with the live tools',
    })
  }
}

/** The environment of the command being run (its GLADOFFICE_ALLOWED_ROOTS), else the process's. */
export const scopeEnv = (): NodeJS.ProcessEnv => scope.getStore()?.env ?? process.env

/**
 * Refuse to write a real path a GladOffice tab has open (`file_open_in_app`), except
 * the tab `own` that is being saved. Called by the CLI's only writer.
 */
export async function assertNotOpen(
  real: string,
  options: { own?: OwnTab; env?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  const { own } = options
  const current = scope.getStore()
  const answer = await askOpen(options.env ?? current?.env ?? process.env, real)
  warnUnanswered(current, answer.unanswered)
  const hit = answer.open.find(
    (tab) => !own || tab.pid !== own.pid || tab.pageId !== own.pageId || tab.tabId !== own.tabId,
  )
  if (!hit) return
  throw new CliError(
    EXIT.usage,
    `${real} is open in GladOffice (${hit.title}${hit.dirty ? ', with unsaved changes' : ''}); nothing was written`,
    {
      path: real,
      app: hit.app,
      pid: hit.pid,
      pageId: hit.pageId,
      tabId: hit.tabId,
      title: hit.title,
      dirty: hit.dirty,
    },
    {
      reason: 'file_open_in_app',
      suggestion: `edit the open document instead: live_connect with app "${hit.app}" and page_id "${hit.pageId}", then live_tab_inspect and live_tab_execute on tab "${hit.tabId}" (command line: \`gladoffice live inspect ${hit.tabId}\`, then \`gladoffice live run ${hit.tabId} <tool> <json>\`), or ask the user to close the tab and try again`,
    },
  )
}

async function warnUnsavedInputs(current: OpenScope): Promise<void> {
  for (const real of current.inputs) {
    const answer = await askOpen(current.env, real)
    warnUnanswered(current, answer.unanswered)
    const dirty = answer.open.find((tab) => tab.dirty)
    if (dirty)
      current.warn({
        code: 'open_in_app_unsaved',
        message: `${real} is open in GladOffice with unsaved changes (${dirty.title}); this read the older copy on disk`,
        suggestion: `read the open document with live_tab_inspect on tab "${dirty.tabId}" (live_connect with app "${dirty.app}" and page_id "${dirty.pageId}")`,
      })
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const OPEN_FILE_WARNING_CODES = ['open_check_unanswered', 'open_in_app_unsaved'] as const
