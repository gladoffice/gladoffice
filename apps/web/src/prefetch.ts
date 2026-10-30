// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import { usedEditors } from './editor-use'

interface PrefetchManifest {
  editors: Partial<Record<EditorKind, string[]>>
  /** the files an editor's opening waits for (docs/spec/shell.md, Opening) */
  opening?: Partial<Record<EditorKind, string[]>>
  /** each listed file's size as the browser decodes it */
  sizes?: Record<string, number>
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
const queued = new Set<EditorKind>()

function scheduleIdle(callback: () => void, timeout = 6000): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout })
  else globalThis.setTimeout(callback, 1500)
}

interface ConnectionHint {
  saveData?: boolean
  type?: string
  effectiveType?: string
}

/**
 * Whether idle downloads cost the user data (docs/spec/shell.md, Idle prefetch spares
 * metered data): Save-Data, a cellular or slow connection, or, without a connection
 * type (Firefox, Safari, desktop Chromium), a phone or tablet.
 */
export function isMetered(connection: ConnectionHint | undefined, coarsePointer: boolean): boolean {
  if (connection?.saveData === true || connection?.type === 'cellular') return true
  if (['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')) return true
  return connection?.type ? false : coarsePointer
}

function meteredHere(): boolean {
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

/** Whether the service worker's caches already hold this build file. */
async function held(href: string): Promise<boolean> {
  try {
    return 'caches' in globalThis && !!(await caches.match(href))
  } catch {
    return false
  }
}

/** Read a response to the end, telling `onBytes` of each chunk. */
async function readToEnd(response: Response, onBytes?: (bytes: number) => void): Promise<void> {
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
function cacheOnControl(href: string, container: ServiceWorkerContainer): void {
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
function fetchOnce(href: string, priority: 'auto' | 'low'): Download {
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
      const response = await fetch(href, { priority } as RequestInit)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      await readToEnd(response, (bytes) => {
        download.received += bytes
        watchers.forEach((watch) => watch())
      })
      if (container && !controlled) cacheOnControl(href, container)
      return true
    } catch {
      if (downloads.get(href) === download) downloads.delete(href)
      return false
    }
  })()
  return download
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
    const size = sizes[file]
    if (!size) continue
    total += size
    loaded += Math.min(received(file), size)
  }
  return total ? loaded / total : 1
}

const sameOrigin = (asset: string) => new URL(asset, document.baseURI)

export async function prefetchEditor(kind: EditorKind, intent = false): Promise<void> {
  if (!painted) {
    queued.add(kind)
    return
  }
  try {
    const preload = await getManifest()
    // what the editor opens with comes first; its parts for later use stay at low priority
    const opening = new Set(preload.opening?.[kind] ?? preload.editors[kind])
    for (const asset of preload.editors[kind] ?? []) {
      const url = sameOrigin(asset)
      if (url.origin !== location.origin || downloads.has(url.href)) continue
      const { done } = fetchOnce(url.href, intent && opening.has(asset) ? 'auto' : 'low')
      // The compiler lives in a worker; no module evaluation or WASM compilation
      // happens on the home page's main thread.
      if (asset.endsWith('.wasm')) void done.then((ok) => ok && compileWasm(url.href))
    }
  } catch {
    /* Speculative loading is optional; opening an editor reports errors. */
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
  // Not held for the first paint like the prefetch: a tab is opening (or restored) and
  // waits for this; a hidden page would never paint.
  let preload: PrefetchManifest
  try {
    preload = await getManifest()
  } catch {
    return
  }
  const files = (preload.opening?.[kind] ?? preload.editors[kind] ?? []).filter(
    (asset) => sameOrigin(asset).origin === location.origin,
  )
  const started = new Map(files.map((asset) => [asset, fetchOnce(sameOrigin(asset).href, 'auto')]))
  const report = () =>
    onProgress(downloadShare(files, preload.sizes ?? {}, (file) => started.get(file)!.received))
  watchers.add(report)
  report()
  try {
    await Promise.all([...started.values()].map((download) => download.done))
  } finally {
    watchers.delete(report)
  }
  report()
}

export function startIdlePrefetch(): void {
  // Two frames put the first paint ahead of every speculative fetch, including
  // manifest and WASM requests. The shell does not import editor code eagerly.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      painted = true
      queued.forEach((kind) => void prefetchEditor(kind, true))
      queued.clear()
      // A metered connection prefetches only the editors this browser used, and
      // nothing on a first visit; hover, focus and opening still prefetch.
      const metered = meteredHere()
      const kinds: EditorKind[] = metered
        ? usedEditors()
        : ['docs', 'sheets', 'slides', 'pdf', 'code', 'music']
      let cursor = 0
      const next = () => {
        // a connection that turns metered (a phone leaving Wi-Fi) stops the rest
        if (cursor >= kinds.length || (!metered && meteredHere())) return
        void prefetchEditor(kinds[cursor++]!).then(() => scheduleIdle(next))
      }
      scheduleIdle(next)
    }),
  )
}
