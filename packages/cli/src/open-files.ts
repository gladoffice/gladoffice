// SPDX-License-Identifier: Apache-2.0
/**
 * The open-file rule (docs/spec/agent-connector.md, Open files): before the CLI writes a
 * path it asks every running GladOffice endpoint whether a tab has that file open, and
 * refuses the write when one does; a read of a file open with unsaved changes warns.
 * No endpoint running, no question.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, readdirSync } from 'node:fs'
import { createConnection } from 'node:net'
import { basename, dirname, extname, join } from 'node:path'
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
/**
 * How much longer a late answer is listened for: a browser's whole answer before a write, or any
 * endpoint's only to warn when it has the file open.
 */
const LATE_MS = 3000
/** How long an endpoint that did not answer is left out of the checks. */
const UNANSWERED_DROP_MS = 5 * 60_000

/**
 * When each endpoint that did not answer in this process went quiet, by `endpointKey`,
 * so it is not asked again for `UNANSWERED_DROP_MS`; a late answer takes it off.
 */
const quiet = new Map<string, number>()
const endpointKey = (e: Endpoint) => `${e.kind}:${e.pid}:${e.startedAt}:${e.address}`

/** A tab of a running endpoint that has the path open. */
interface OpenHit extends OpenTab {
  /** The endpoint's kind (`web` or `desktop`), for `live_connect`'s `app`. */
  app: Endpoint['kind']
  pid: number
}

interface OpenAnswer {
  open: OpenHit[]
  /** Endpoints that did not answer in time, counted as not having the file open, and their late answers. */
  unanswered: { endpoint: Endpoint; late: Promise<OpenTab[] | undefined> }[]
  /** Browsers with a tab that never answered. */
  silentTab: Endpoint[]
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
  pending: Promise<void>[]
  /** The browsers whose silent tab this command waited for and warned about, once for all its files. */
  silentTabs: Set<string>
}

const scope = new AsyncLocalStorage<OpenScope>()

/**
 * Run one command with its environment and warnings for the open-file checks. Only an
 * MCP server waits for late answers at the end: it asks a silent endpoint once in five
 * minutes, while every standalone run would pay the wait again. `silentTabs` is given where one
 * command has several scopes.
 */
export function withOpenScope<T>(
  ctx: { env: NodeJS.ProcessEnv; warn: (warning: Warning) => void; mcp?: boolean },
  run: () => Promise<T>,
  silentTabs = new Set<string>(),
): Promise<T> {
  const current: OpenScope = {
    env: ctx.env,
    warn: ctx.warn,
    inputs: new Set(),
    pending: [],
    silentTabs,
  }
  return scope.run(current, async () => {
    const result = await run()
    await warnUnsavedInputs(current)
    if (ctx.mcp) await Promise.all(current.pending)
    return result
  })
}

/** `resolveInput` read this real path. */
export function noteInput(real: string): void {
  scope.getStore()?.inputs.add(real)
}

/**
 * Ask one endpoint: its answer (a connection closed or refused without one: nothing open),
 * or, when it did not answer in `ms`, `late`, its answer within LATE_MS more (undefined
 * when none comes). `whole`: an answer some tab is still missing from waits for the whole one
 * as long (`silentTab` when it does not come); without it the first answer is taken.
 */
function askEndpoint(
  endpoint: Endpoint,
  path: string,
  whole: boolean,
): Promise<{ open: OpenTab[]; silentTab: boolean } | { late: Promise<OpenTab[] | undefined> }> {
  return new Promise((resolve) => {
    const socket = createConnection(endpoint.address)
    const id = 'open-check'
    let phase: 'asking' | 'late' | 'done' = 'asking'
    let partial: OpenTab[] | undefined
    let late: (open: OpenTab[] | undefined) => void = () => undefined
    const done = (last: OpenTab[] | undefined) => {
      if (phase === 'done') return
      const was = phase
      const open = last ?? partial
      phase = 'done'
      clearTimeout(timer)
      socket.destroy()
      if (was === 'asking') resolve({ open: open ?? [], silentTab: !last && !!partial })
      else late(open)
    }
    let timer = setTimeout(() => {
      phase = 'late'
      resolve({ late: new Promise((r) => (late = r)) })
      timer = setTimeout(() => done(undefined), LATE_MS)
    }, OPEN_CHECK_TIMEOUT_MS)
    const decoder = createLineDecoder((result) => {
      if (!result.ok || result.message.type !== 'open_status' || result.message.id !== id) return
      const { open, incomplete } = result.message
      if (!incomplete || !whole) return done(open)
      const first = !partial
      partial = open
      if (!first) return
      clearTimeout(timer)
      timer = setTimeout(() => done(undefined), LATE_MS)
    })
    socket.on('connect', () =>
      socket.write(encodeLine(message<OpenCheckMessage>({ type: 'open_check', id, path }))),
    )
    socket.on('data', (data: Buffer) => decoder.push(data))
    // a refused or closed connection is a stale endpoint: it has nothing open
    socket.on('error', () => done(undefined))
    socket.on('close', () => done(undefined))
  })
}

/** Which tabs of the running endpoints have this real path open; `whole` as in `askEndpoint`. */
export async function askOpen(
  env: NodeJS.ProcessEnv,
  path: string,
  whole: (endpoint: Endpoint) => boolean = () => false,
): Promise<OpenAnswer> {
  const all = await listEndpoints(liveDirectory(env)).catch(() => [] as Endpoint[])
  // a stale endpoint is dropped for a while: it counts as not having the file open
  const endpoints = all.filter((e) => {
    const since = quiet.get(endpointKey(e))
    return since === undefined || Date.now() - since >= UNANSWERED_DROP_MS
  })
  const answers = await Promise.all(endpoints.map((e) => askEndpoint(e, path, whole(e))))
  const answer: OpenAnswer = { open: [], unanswered: [], silentTab: [] }
  answers.forEach((reply, i) => {
    const endpoint = endpoints[i]!
    const key = endpointKey(endpoint)
    if ('late' in reply) {
      answer.unanswered.push({ endpoint, late: reply.late })
      quiet.set(key, Date.now())
      // a slow app is alive: it may open the file later, so it is asked again
      void reply.late.then((open) => {
        if (open) quiet.delete(key)
      })
    } else {
      quiet.delete(key)
      if (reply.silentTab) answer.silentTab.push(endpoint)
      for (const tab of reply.open)
        answer.open.push({ ...tab, app: endpoint.kind, pid: endpoint.pid })
    }
  })
  return answer
}

/**
 * Warn about an endpoint that answered too late that it has the file open; one that never
 * answers has nothing open.
 */
function warnUnanswered(current: OpenScope | undefined, unanswered: OpenAnswer['unanswered']) {
  if (!current) return
  for (const { endpoint, late } of unanswered)
    current.pending.push(
      late.then((open) => {
        if (!open?.length) return
        current.warn({
          code: 'open_check_unanswered',
          message: `${endpoint.label} (${endpoint.kind} ${endpoint.pid}) answered too late that it has the file open (${open[0]!.title}), after the command went on`,
          suggestion: `check the open document with live_tab_inspect on tab "${open[0]!.tabId}" (live_connect with app "${endpoint.kind}" and page_id "${open[0]!.pageId}")`,
        })
      }),
    )
}

/** The write goes on: refusing would let one frozen background tab stop every write. */
function warnSilentTabs(current: OpenScope | undefined, endpoints: Endpoint[]) {
  for (const endpoint of endpoints) {
    current?.silentTabs.add(endpointKey(endpoint))
    current?.warn({
      code: 'open_check_unanswered',
      message: `a GladOffice tab in ${endpoint.label} (${endpoint.kind} ${endpoint.pid}) did not answer whether the file is open there; it was written all the same`,
      suggestion:
        'ask the user whether the file is open in GladOffice: what is open there is the older version, and saving it would replace this change',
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
  const answer = await askOpen(
    options.env ?? current?.env ?? process.env,
    real,
    (endpoint) => !current?.silentTabs.has(endpointKey(endpoint)),
  )
  warnUnanswered(current, answer.unanswered)
  const hit = answer.open.find(
    (tab) => !own || tab.pid !== own.pid || tab.pageId !== own.pageId || tab.tabId !== own.tabId,
  )
  if (!hit) return warnSilentTabs(current, answer.silentTab)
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
      suggestion: `edit the open document instead: live_connect with app "${hit.app}" and page_id "${hit.pageId}", then live_tab_inspect and live_tab_execute on tab "${hit.tabId}" (command line: \`gladoffice live inspect ${hit.tabId}\`, then \`gladoffice live run ${hit.tabId} <tool> <json> --look <the look it printed>\`), or ask the user to close the tab and try again`,
    },
  )
}

/**
 * The names Office's lock file for `name` may have. Word puts ~$ in place of a long name's
 * first letters (two of 8 or more, one of 7), so two files can share one.
 */
function officeLocks(name: string): string[] {
  const letters = name.length - extname(name).length
  return [`~$${name}`, `~$${name.slice(letters > 7 ? 2 : letters === 7 ? 1 : 0)}`]
}

/**
 * Warn when an Office program's lock file lies beside the written file `real`: the program
 * still shows the older version, and its next save may replace this one. Only a warning, as a
 * crash leaves the lock file behind.
 */
export function warnOfficeLock(real: string): void {
  const name = basename(real)
  const lock = [...officeLocks(name), `.~lock.${name}#`].find((file) =>
    existsSync(join(dirname(real), file)),
  )
  if (!lock) return
  const others = readdirSync(dirname(real)).filter(
    (file) => file !== name && !file.startsWith('~$') && officeLocks(file).includes(lock),
  )
  const program = lock.startsWith('~$') ? 'Microsoft Office' : 'LibreOffice'
  scope.getStore()?.warn({
    code: 'open_in_office',
    message: `${[name, ...others].join(' or ')} seems to be open in ${program} (${lock} lies beside it): what is open there is the older version, and saving it would replace this change`,
    suggestion:
      'ask the user to close the file there without saving and to open it again; if it is not open, the lock file is a leftover',
  })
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

/** A warning of the running command, from a module that has no context of it. */
export const warnRunning = (warning: Warning): void => scope.getStore()?.warn(warning)

/** The change being written ends the file's digital signature (docs/spec/conversions.md, 11, A signed file). */
export function warnSignatureRemoved(path: string): void {
  warnRunning({
    code: 'signature_removed',
    message: `${path} is written without its digital signature, which the change ended`,
  })
}

/** The workbook being written held a longer text, a CSV's field (docs/spec/conversions.md). */
export function warnCellTextCut(path: string): void {
  scope.getStore()?.warn({
    code: 'cell_text_cut',
    message: `${path}: a cell's text is cut at 32,767 characters, the most Excel holds in one`,
  })
}

/** The package folder was read around what a save left unfinished (docs/spec/gladdoc.md). */
export function warnSaveCutOff(path: string): void {
  warnRunning({
    code: 'save_cut_off',
    message: `${path}: the last save into this folder was cut off, so some pages or sheets may be missing or from before it; check the content, then save again (a missing one the save replaces or removes is kept in the folder as unsaved-…)`,
  })
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const OPEN_FILE_WARNING_CODES = [
  'cell_text_cut',
  'open_check_unanswered',
  'open_in_app_unsaved',
  'open_in_office',
  'save_cut_off',
  'signature_removed',
] as const
