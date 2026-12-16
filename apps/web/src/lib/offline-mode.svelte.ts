// SPDX-License-Identifier: Apache-2.0
// The web app's offline choice (docs/spec/shell.md, Install): light keeps the shell and
// the editors; full also downloads the converter, every OCR language and Remove
// Background into their on-use caches, while idle, at low priority, resumable. Loaded
// with the Install dialog, or at start by the installed app with full stored.
import {
  fullDownload,
  needsMeteredConfirm,
  readOfflineMode,
  writeOfflineMode,
  type OfflineMode,
  type OfflinePlan,
} from '../install-offer'
import { localPrefs } from '@gladoffice/platform/local-pref'
import { cacheOnControl, held, meteredHere, readToEnd, scheduleIdle } from '../prefetch'

export const offline = $state<{
  mode: OfflineMode
  /**
   * idle: nothing to do; metered: full waits for a confirmation; downloading; done: the
   * plan is held; failed: the plan or a file could not be fetched
   */
  status: 'idle' | 'metered' | 'downloading' | 'done' | 'failed'
  received: number
  total: number
  /** the build's plan, once read; undefined while unknown or unavailable */
  plan: OfflinePlan | undefined
}>({ mode: readOfflineMode(localPrefs), status: 'idle', received: 0, total: 0, plan: undefined })

let planRequest: Promise<OfflinePlan | undefined> | undefined
/** The build's offline plan; undefined where it cannot be read (offline, the dev server). */
export function loadPlan(): Promise<OfflinePlan | undefined> {
  planRequest ??= fetch(new URL('offline-plan.json', document.baseURI), { cache: 'no-cache' })
    .then((response) => (response.ok ? (response.json() as Promise<OfflinePlan>) : undefined))
    .catch(() => undefined)
    .then((plan) => {
      if (!plan) planRequest = undefined
      offline.plan = plan
      return plan
    })
  return planRequest
}

/** the running download's stop switch */
let running: AbortController | undefined
/** the reader confirmed a download on a metered connection in this page */
let confirmed = false
const AT_ONCE = 2

/**
 * Download what the plan still lacks, a few files at a time, each started when the page
 * is idle. A file the caches hold already is skipped and counted, so it resumes.
 */
async function download(): Promise<void> {
  if (running) return
  const controller = new AbortController()
  running = controller
  const stopped = () => controller.signal.aborted
  try {
    const plan = await loadPlan()
    if (stopped()) return
    if (!plan) {
      offline.status = 'failed'
      return
    }
    const href = (path: string) => new URL(path, document.baseURI).href
    const holding = new Set<string>()
    for (const { path } of plan.files) if (await held(href(path))) holding.add(path)
    if (stopped()) return
    const next = fullDownload(plan, (path) => holding.has(path))
    offline.total = next.total
    offline.received = next.done
    if (!next.files.length) {
      offline.status = 'done'
      return
    }
    offline.status = 'downloading'
    const queue = [...next.files]
    let failed = false
    let paused = false
    const container = (navigator as Partial<Navigator>).serviceWorker
    const fetchOne = async ({ path, bytes }: OfflinePlan['files'][number]) => {
      await new Promise<void>((resolve) => scheduleIdle(resolve, 2000))
      if (stopped()) return
      // counted up to the plan's size: a host may unpack a .gz file on the way
      let counted = 0
      const controlled = !container || !!container.controller
      try {
        const response = await fetch(href(path), {
          priority: 'low',
          signal: controller.signal,
        } as RequestInit)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        await readToEnd(response, (chunk) => {
          const add = Math.min(chunk, bytes - counted)
          counted += add
          offline.received += add
        })
        offline.received += bytes - counted
        // fetched past the worker: fetch it again once a worker controls the page
        if (container && !controlled) cacheOnControl(href(path), container)
      } catch {
        offline.received -= counted
        if (!stopped()) failed = true
      }
    }
    const worker = async () => {
      while (queue.length && !stopped() && !failed) {
        // an unconfirmed download stops when the connection turns metered
        if (needsMeteredConfirm({ metered: meteredHere(), confirmed })) {
          paused = true
          controller.abort()
          return
        }
        await fetchOne(queue.shift()!)
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, worker))
    // The worker answers before its cache write lands, a full Cache Storage loses the write
    // without failing the answer, and with no worker in control nothing is stored at all:
    // done only once the caches hold every file of the plan, a later Download fetching what
    // is missing. A write still landing gets a second look.
    const missing = async () => {
      for (const { path } of plan.files) if (!(await held(href(path)))) return true
      return false
    }
    if (!failed && !paused && !stopped() && (await missing())) {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      failed = await missing()
    }
    if (paused) offline.status = 'metered'
    else if (!stopped()) offline.status = failed ? 'failed' : 'done'
  } finally {
    if (running === controller) running = undefined
  }
}

/** Start or resume the full download; on a metered connection only once confirmed. */
export function startFullDownload({ confirm = false } = {}): void {
  if (confirm) confirmed = true
  if (offline.mode !== 'full') return
  if (needsMeteredConfirm({ metered: meteredHere(), confirmed })) {
    offline.status = 'metered'
    return
  }
  void download()
}

/**
 * Store the choice. Full starts its download (or asks first on a metered connection)
 * unless `start` is false: a choice made before installing through the browser's own
 * steps waits for the installed app.
 */
export function chooseOfflineMode(mode: OfflineMode, { confirm = false, start = true } = {}): void {
  offline.mode = mode
  writeOfflineMode(localPrefs, mode)
  if (mode === 'light') stopFullDownload()
  else if (start) startFullDownload({ confirm })
}

/** Not now: the choice stays; the download waits for an unmetered start or a later Download. */
export function notNow(): void {
  if (offline.status === 'metered') offline.status = 'idle'
}

function stopFullDownload(): void {
  running?.abort()
  running = undefined
  offline.status = 'idle'
}

/** Cancel: stop the download and go back to light; the files kept so far stay. */
export function cancelFullDownload(): void {
  chooseOfflineMode('light')
}
