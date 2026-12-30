// SPDX-License-Identifier: Apache-2.0
import { platform, type EditorKind } from '@gladoffice/platform'
import { editorsUsedBefore, usedEditors } from './editor-use'
import { scheduleIdle } from './idle'

export { scheduleIdle }

/**
 * The desktop app carries every editor's files on disk (docs/spec/desktop.md, Web-only
 * features): it never prefetches them, and an opening editor shows no download.
 */
const filesOnDisk = () => platform.app === 'desktop'

interface PrefetchManifest {
  editors: Partial<Record<EditorKind, string[]>>
  /** the files an editor's opening waits for (docs/spec/shell.md, Opening) */
  opening?: Partial<Record<EditorKind, string[]>>
  /** what an opened editor fetches while idle (docs/spec/shell.md, No editor before the first open) */
  likely?: Partial<Record<EditorKind, string[]>>
  /** what an open editor loads on first use, fetched first by the idle preload (same section) */
  onUse?: Partial<Record<EditorKind, string[]>>
  /** the likely files a Save and a recovery copy run */
  save?: Partial<Record<EditorKind, string[]>>
}
/** One file's fetch, shared by the prefetch and every opening tab. */
interface Download {
  /** bytes read so far; Infinity for a file the service worker already holds */
  received: number
  /** false when it failed; a later request fetches it again */
  done: Promise<boolean>
}
let manifest: Promise<PrefetchManifest> | undefined
const downloads = new Map<string, Download>()
/** told whenever bytes arrive */
const watchers = new Set<() => void>()
let painted = false
let compiler: Worker | undefined
let compiling = 0

/** Compile one engine in a worker that answers once per job and is closed when idle. */
function compileWasm(href: string): void {
  if (!compiler) {
    const worker = new Worker(new URL('./wasm-prefetch-worker.ts', import.meta.url), {
      type: 'module',
      name: 'gladoffice-wasm-prefetch',
    })
    const close = () => {
      worker.terminate()
      if (compiler === worker) [compiler, compiling] = [undefined, 0]
    }
    worker.onmessage = () => {
      if (--compiling === 0) close()
    }
    // a worker that failed to start or crashed answers nothing more
    worker.onerror = close
    compiler = worker
  }
  compiling++
  compiler.postMessage(href)
}
/**
 * Which files of an editor a prefetch asks for. `work`: what saves an edited document: all of
 * them but `RARE_CODECS`, on a metered connection the `save` list alone.
 */
type Part = 'opening' | 'likely' | 'all' | 'work'
/** encoders of rare formats (AVIF alone is 0.97 MB), which the host keeps after a release */
const RARE_CODECS = /\/(?:avif_enc|fdk_aac)-[^/]+\.wasm$/
/** the editors whose `work` files were asked for; one that failed is asked for again later */
const forWork = new Set<EditorKind>()
const WORK_RETRY_MS = 10_000
const askForWorkAgain = () => void setTimeout(() => forWork.clear(), WORK_RETRY_MS)
/** prefetches asked for before the first paint */
const queued: [EditorKind, Part][] = []
/** speculative files waiting for an idle moment, in order */
const waiting: string[] = []
/** speculative fetches in flight; an opening tab's download aborts the ones it does not need */
const speculative = new Map<string, AbortController>()
/** opening tabs still downloading: speculative fetches wait for them */
let openings = 0
let pumping = false
/** the installed app's unmetered prefetch stops when the connection turns metered */
let stopWhenMetered = false
const AT_ONCE = 4

interface ConnectionHint {
  saveData?: boolean
  type?: string
  effectiveType?: string
}

/**
 * Whether idle downloads cost the user data (docs/spec/shell.md, No editor before the
 * first open): Save-Data, a cellular or slow connection, or, without a connection
 * type (Firefox, Safari, desktop Chromium), a phone or tablet.
 */
export function isMetered(connection: ConnectionHint | undefined, coarsePointer: boolean): boolean {
  if (connection?.saveData === true || connection?.type === 'cellular') return true
  if (['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')) return true
  return connection?.type ? false : coarsePointer
}

export function meteredHere(): boolean {
  const connection = (navigator as Navigator & { connection?: ConnectionHint }).connection
  let coarse = false
  try {
    coarse = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
  } catch {
    /* no media queries: a desktop */
  }
  return isMetered(connection, coarse)
}

function getManifest(): Promise<PrefetchManifest> {
  manifest ??= fetch(new URL('editor-preload.json', document.baseURI), {
    priority: 'low',
  } as RequestInit).then((response) => {
    if (!response.ok) throw new Error('No production prefetch manifest')
    return response.json()
  })
  return manifest
}

/**
 * One kind's opening files (editor-opening/<kind>.json), read instead of the whole preload
 * list, which would cost every first open some 50 ms (quality.md, First-open time).
 */
interface OpeningList {
  files: string[]
  /** each file's size as the browser decodes it, in KiB rounded up */
  sizes: Record<string, number>
}
const openingLists = new Map<EditorKind, Promise<OpeningList>>()

function getOpeningList(kind: EditorKind): Promise<OpeningList> {
  let list = openingLists.get(kind)
  if (!list) {
    list = fetch(new URL(`editor-opening/${kind}.json`, document.baseURI))
      .then((response) => {
        if (!response.ok) throw new Error('No production opening list')
        return response.json() as Promise<OpeningList>
      })
      .catch((error: unknown) => {
        // a dropped request: the next opening of this kind asks again
        openingLists.delete(kind)
        throw error
      })
    openingLists.set(kind, list)
  }
  return list
}

/** Whether the service worker's caches already hold this build file. */
export async function held(href: string): Promise<boolean> {
  try {
    return 'caches' in globalThis && !!(await caches.match(href))
  } catch {
    return false
  }
}

/** Read a response to the end, telling `onBytes` of each chunk. */
export async function readToEnd(
  response: Response,
  onBytes?: (bytes: number) => void,
): Promise<void> {
  const reader = response.body?.getReader()
  for (;;) {
    const chunk = await reader?.read()
    if (!chunk || chunk.done) return
    onBytes?.(chunk.value.byteLength)
  }
}

/** Files fetched while no service worker controlled the page, still to pass through one. */
const uncontrolled = new Set<string>()
let watchingControl = false

/**
 * A file fetched before the service worker took control passed it by, so only the HTTP
 * cache keeps it (docs/spec/shell.md, Offline after the first visit). Fetch it once more
 * when a worker controls the page, so the worker stores it; the HTTP cache answers.
 */
export function cacheOnControl(href: string, container: ServiceWorkerContainer): void {
  uncontrolled.add(href)
  const flush = () => {
    if (!container.controller) return
    for (const file of uncontrolled) {
      uncontrolled.delete(file)
      void fetch(file, { priority: 'low' } as RequestInit)
        .then((response) => readToEnd(response))
        .catch(() => {
          /* still in the HTTP cache; the editor's own imports pass the worker later */
        })
    }
  }
  if (!watchingControl) {
    watchingControl = true
    container.addEventListener('controllerchange', flush)
  }
  // control came while the file downloaded: no change event is left to wait for
  flush()
}

/**
 * Fetch a same-origin file once per page, reading it to the end and counting its bytes.
 * A file the service worker already holds is not read again: the editor gets it there.
 */
function fetchOnce(href: string, priority: 'auto' | 'low', signal?: AbortSignal): Download {
  const known = downloads.get(href)
  if (known) return known
  const download: Download = { received: 0, done: Promise.resolve(false) }
  downloads.set(href, download)
  download.done = (async () => {
    try {
      if (await held(href)) {
        download.received = Infinity
        return true
      }
      // A plain fetch passes through the service worker, which caches the build file
      // for offline use, and fills the HTTP cache the editor's own imports then read.
      const container = (navigator as Partial<Navigator>).serviceWorker
      const controlled = !container || !!container.controller
      const response = await fetch(href, { priority, signal } as RequestInit)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      await readToEnd(response, (bytes) => {
        download.received += bytes
        watchers.forEach((watch) => watch())
      })
      // whole: its recorded size is rounded up to the KiB
      download.received = Infinity
      if (container && !controlled) cacheOnControl(href, container)
      // fetched (by an opening too): the idle preload may ask for it again later
      idleFailed.delete(href)
      return true
    } catch {
      if (downloads.get(href) === download) downloads.delete(href)
      return false
    }
  })()
  return download
}

/**
 * What the idle preload asks of the page (docs/spec/shell.md, No editor before the first
 * open → Idle preload of the main editors).
 */
interface PageState {
  /** the editor kinds of the open tabs */
  openKinds(): EditorKind[]
  /** whether the active tab's editor has not mounted yet */
  opening(): boolean
}

/** How long the user stays idle before the idle preload starts. */
const IDLE_MS = 10_000
/** Opened before any other: the artboard editor stands for Slides, Design and Website & App. */
const MAIN_EDITORS: EditorKind[] = ['docs', 'pdf', 'slides']
/** One editor, one download: Design and Website & App run in the Slides (artboard) editor. */
const editorOf = (kind: EditorKind): EditorKind => (kind === 'design' ? 'slides' : kind)
let page: PageState | undefined
let loaded = false
/** true from 10 s without user activity until the next activity or opening */
let idleNow = false
let idleTimer: ReturnType<typeof setTimeout> | undefined
/** speculative fetches of other editors' openings, which an opening drops for good */
const idleFiles = new Set<string>()
/**
 * files the idle preload could not fetch (offline, or the host refused them): how often, and
 * not before when it asks again (1 s, 2 s, 4 s…, at most 60 s); after GIVE_UP failures it
 * leaves the file until an opening fetches it or the browser comes back online
 */
const idleFailed = new Map<string, { count: number; waiting: boolean }>()
const RETRY_FIRST_MS = 1000
const RETRY_MAX_MS = 60_000
const GIVE_UP = 3
function idleFetchFailed(href: string): void {
  const failed = { count: (idleFailed.get(href)?.count ?? 0) + 1, waiting: true }
  idleFailed.set(href, failed)
  if (failed.count >= GIVE_UP) return
  setTimeout(
    () => {
      failed.waiting = false
      void pumpIdle()
    },
    Math.min(RETRY_FIRST_MS * 2 ** (failed.count - 1), RETRY_MAX_MS),
  )
}

/** whether the idle preload leaves `href` for now after failing to fetch it */
function waitsAfterFailure(href: string): boolean {
  const failed = idleFailed.get(href)
  return !!failed && (failed.count >= GIVE_UP || failed.waiting)
}

/** The user did something (typing, a click, a scroll, a drag): the 10 s start again. */
function noteActivity(): void {
  if (!page) return
  idleNow = false
  clearTimeout(idleTimer)
  idleTimer = setTimeout(checkIdle, IDLE_MS)
}

/** Count the user's typing, clicks, scrolls and drags on `target` (the shell, an editor frame) as activity. */
export function watchActivity(target: EventTarget): void {
  const options = { capture: true, passive: true }
  for (const type of ['keydown', 'pointerdown', 'wheel', 'touchstart'])
    target.addEventListener(type, noteActivity, options)
  target.addEventListener(
    'pointermove',
    (event) => {
      if ((event as PointerEvent).buttons) noteActivity()
    },
    options,
  )
}

/** Whether the page is still loading: its own load, an opening, an unmounted editor or its likely parts. */
function pageBusy(): boolean {
  return (
    !loaded ||
    openings > 0 ||
    waiting.length > 0 ||
    [...speculative.keys()].some((href) => !idleFiles.has(href)) ||
    !!page?.opening()
  )
}

function checkIdle(): void {
  if (pageBusy()) {
    idleTimer = setTimeout(checkIdle, 1000)
    return
  }
  idleNow = true
  void pumpIdle()
}

/**
 * The on-use parts of the open editors, then the opening files of the main editors and of
 * those used before, the open ones skipped.
 */
function idleTargets(preload: PrefetchManifest): string[] {
  // an open design's on-use parts are its own (a website's), its opening is Slides'
  const openKinds = new Set(page!.openKinds())
  const open = new Set([...openKinds].map(editorOf))
  const kinds = new Set([...MAIN_EDITORS, ...editorsUsedBefore().map(editorOf)])
  // worked out once while the open editors and the history stay the same: the preload asks
  // again after every file it fetched (the whole list each time cost seconds of URLs)
  const key = `${[...openKinds]} ${[...kinds]}`
  if (idleList?.preload === preload && idleList.key === key) return idleList.files
  const files = [
    ...[...openKinds].flatMap((kind) => preload.onUse?.[kind] ?? []),
    ...[...kinds]
      .filter((kind) => !open.has(kind))
      .flatMap((kind) => filesOf(preload, kind, 'opening')),
  ]
    .map((asset) => sameOrigin(asset))
    .filter((url) => url.origin === location.origin)
  idleList = { preload, key, files: [...new Set(files.map((url) => url.href))] }
  return idleList.files
}
let idleList: { preload: PrefetchManifest; key: string; files: string[] } | undefined

/** Start the next files of the idle preload, a few at a time, while the user stays idle. */
async function pumpIdle(): Promise<void> {
  if (!idleNow || meteredHere()) return
  let preload: PrefetchManifest
  try {
    preload = await getManifest()
  } catch {
    return
  }
  if (!idleNow || pageBusy()) return
  for (const href of idleTargets(preload)) {
    if (speculative.size >= AT_ONCE) return
    if (downloads.has(href) || waitsAfterFailure(href)) continue
    idleFiles.add(href)
    startSpeculative(href, (failed) => {
      idleFiles.delete(href)
      if (failed) idleFetchFailed(href)
    })
  }
}

/** The share (0 to 1) of `files` received, each counted up to its recorded size. */
export function downloadShare(
  files: string[],
  sizes: Record<string, number>,
  received: (file: string) => number,
): number {
  let total = 0
  let loaded = 0
  for (const file of files) {
    const size = (sizes[file] ?? 0) * 1024
    if (!size) continue
    total += size
    loaded += Math.min(received(file), size)
  }
  return total ? loaded / total : 1
}

const sameOrigin = (asset: string) => new URL(asset, document.baseURI)

function filesOf(preload: PrefetchManifest, kind: EditorKind, part: Part): string[] {
  const save = (meteredHere() && preload.save?.[kind]) || []
  if (part === 'likely') return (preload.likely?.[kind] ?? []).filter((f) => !save.includes(f))
  if (part === 'opening') return preload.opening?.[kind] ?? preload.editors[kind] ?? []
  if (part === 'work' && meteredHere()) return save
  const all = preload.editors[kind] ?? []
  return part === 'work' ? all.filter((file) => !RARE_CODECS.test(file)) : all
}

/**
 * Fetch waiting files a few at a time, only when the page is idle and no tab is
 * downloading its editor.
 */
function pump(): void {
  if (pumping || !waiting.length) return
  pumping = true
  scheduleIdle(() => {
    pumping = false
    if (stopWhenMetered && meteredHere()) waiting.length = 0
    while (!openings && speculative.size < AT_ONCE && waiting.length) {
      const href = waiting.shift()!
      if (downloads.has(href)) continue
      startSpeculative(href, (failed) => failed && askForWorkAgain())
    }
  })
}

/**
 * Fetch one file at low priority, abortable by an opening tab. Its slot then goes to the
 * waiting files first (pumpIdle waits for them), then to the idle preload.
 */
function startSpeculative(href: string, then?: (failed: boolean) => void): void {
  const controller = new AbortController()
  speculative.set(href, controller)
  void fetchOnce(href, 'low', controller.signal).done.then((ok) => {
    speculative.delete(href)
    // The compiler lives in a worker; no module evaluation or WASM compilation
    // happens on the home page's main thread.
    if (ok && href.endsWith('.wasm')) compileWasm(href)
    // dropped for an opening tab is not a failure: it resumes at the next idle moment
    then?.(!ok && !controller.signal.aborted)
    pump()
    void pumpIdle()
  })
}

/**
 * Fetch files of an editor at low priority while the page is idle (docs/spec/shell.md, No
 * editor before the first open): by default the lazy parts an opened editor will likely
 * need; `opening` for an editor used recently; `all` for the installed app's offline copy;
 * `work` with a document's edits. Waits for the first paint.
 */
export async function prefetchEditor(kind: EditorKind, part: Part = 'likely'): Promise<void> {
  if (filesOnDisk() || (part === 'work' && forWork.has(kind))) return
  if (!painted) {
    // asked again on every switch to a tab (Background tabs rest): queued once
    if (!queued.some(([k, p]) => k === kind && p === part)) queued.push([kind, part])
    return
  }
  if (part === 'work') forWork.add(kind)
  try {
    const preload = await getManifest()
    for (const asset of filesOf(preload, kind, part)) {
      const url = sameOrigin(asset)
      if (url.origin !== location.origin || downloads.has(url.href)) continue
      if (!waiting.includes(url.href)) waiting.push(url.href)
    }
    pump()
  } catch {
    // Speculative loading is optional; opening an editor reports errors.
    if (part !== 'work') return
    manifest = undefined
    askForWorkAgain()
  }
}

/**
 * Download the files an editor's opening waits for, through the prefetch's fetches,
 * reporting the share received as the bytes arrive. Resolves when every file is in or
 * failed (the editor then reports its own error), and at once without a preload list.
 */
export async function downloadEditor(
  kind: EditorKind,
  onProgress: (share: number) => void,
): Promise<void> {
  if (filesOnDisk()) return
  // from here on a part that does not arrive can be asked for again (config/whole-imports.ts)
  const shared = globalThis as { gladofficeArrived?: Set<string> }
  const arrived = (shared.gladofficeArrived ??= new Set())
  // Not held for the first paint like the prefetch: a tab is opening (or restored) and
  // waits for this; a hidden page would never paint.
  let opening: OpeningList
  try {
    opening = await getOpeningList(kind)
  } catch {
    return
  }
  const files = opening.files.filter((asset) => sameOrigin(asset).origin === location.origin)
  // speculative fetches give way to an opening; the files it does not need wait for the
  // next idle moment after it, the idle preload's for its next idle period
  noteActivity()
  const needed = new Set(files.map((asset) => sameOrigin(asset).href))
  for (const [href, controller] of speculative)
    if (!needed.has(href)) {
      controller.abort()
      if (!idleFiles.has(href)) waiting.unshift(href)
    }
  openings++
  const started = new Map(files.map((asset) => [asset, fetchOnce(sameOrigin(asset).href, 'auto')]))
  const report = () =>
    onProgress(downloadShare(files, opening.sizes, (file) => started.get(file)!.received))
  watchers.add(report)
  report()
  try {
    await Promise.all(
      [...started].map(async ([asset, { done }]) => {
        if (await done) arrived.add(sameOrigin(asset).href)
      }),
    )
  } finally {
    watchers.delete(report)
    openings--
    pump()
  }
  report()
}

/**
 * After the first paint, let queued prefetches run. An installed app prefetches editors
 * for offline use: every editor on an unmetered connection, the ones this browser used
 * most and last on a metered one. A browser tab (given its `state`) preloads the openings
 * of the main editors and of those used before once the page has loaded and the user has
 * been idle for 10 s, on an unmetered connection only (docs/spec/shell.md, No editor
 * before the first open). The desktop and mobile app shells (`app`) serve every file from
 * their own bundle: they prefetch nothing.
 */
export function startIdlePrefetch(installed: boolean, state?: PageState, app?: string): void {
  if (app || filesOnDisk()) return
  // Two frames put the first paint ahead of every speculative fetch, including
  // manifest and WASM requests. The shell does not import editor code eagerly.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      painted = true
      for (const [kind, part] of queued.splice(0)) void prefetchEditor(kind, part)
      if (!installed) {
        if (state) startIdlePreload(state)
        return
      }
      const metered = meteredHere()
      stopWhenMetered = !metered
      if (metered) {
        for (const kind of usedEditors()) void prefetchEditor(kind, 'all')
        return
      }
      // every editor the build lists (the kinds its feature switches enable)
      getManifest().then(
        (preload) => {
          for (const kind of Object.keys(preload.editors) as EditorKind[])
            void prefetchEditor(kind, 'all')
        },
        () => {
          /* no production prefetch manifest: nothing to keep */
        },
      )
    }),
  )
}

function startIdlePreload(state: PageState): void {
  page = state
  watchActivity(window)
  // back online, the files that failed are asked for again at the next idle moment, and so is
  // the preload list if it failed (a kept one stays)
  window.addEventListener('online', () => {
    idleFailed.clear()
    void (manifest ?? Promise.resolve())
      .catch(() => {
        manifest = undefined
      })
      .then(pumpIdle)
  })
  if (document.readyState === 'complete') loaded = true
  else window.addEventListener('load', () => (loaded = true), { once: true })
  noteActivity()
}
