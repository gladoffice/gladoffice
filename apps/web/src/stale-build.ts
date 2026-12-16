// SPDX-License-Identifier: Apache-2.0
/**
 * A window opened before a release asks for lazy chunks the release removed
 * (docs/spec/architecture.md, Build and hosting › A release removes the previous
 * release's lazy chunks): reload once to pick up the new release, or offer a reload
 * when that could lose work or was already tried.
 */

/** The event an editor frame's report becomes in the shell window. */
export const STALE_BUILD_EVENT = 'gladoffice-stale-build'

const KEY = 'gladoffice-stale-build-reload'

type SessionStore = Pick<Storage, 'getItem' | 'setItem'>

/** Whether an error is a failed load of a build script or style, in any browser's words. */
export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return /dynamically imported module|Importing a module script failed|not a valid JavaScript MIME type|Unable to preload CSS/i.test(
    message,
  )
}

/**
 * Whether Vite's `vite:preloadError` is a build file that failed to load. Vite sends it for
 * every failed `import()`, also for a lazy module that loaded and then threw while it ran:
 * that is a fault in this build, which a reload brings back, never a new release.
 */
export function isStalePreload(event: Event): boolean {
  const error = (event as Event & { payload?: unknown }).payload
  return isStaleChunkError(error) && !isOptionalFailure(error)
}

/**
 * A decorative part's failed load (the AI mark, `@gladoffice/ui/optional-load`) is no new
 * release: the part is left out until the next page load. Its loader marks the error with
 * this key (read here by name, so the shell's first load carries none of that module).
 */
function isOptionalFailure(error: unknown): boolean {
  return !!error && typeof error === 'object' && Symbol.for('gladoffice.optional-load') in error
}

/**
 * Calls `act` for each `vite:preloadError` that is a build file that failed to load. Vite
 * sends the event before the importer sees the error, so the check waits a task: by then an
 * optional loader has marked its error.
 */
export function watchFailedChunks(target: EventTarget, act: () => void): void {
  target.addEventListener('vite:preloadError', (event) => {
    setTimeout(() => {
      if (isStalePreload(event)) act()
    })
  })
}

/**
 * Takes the one automatic reload `build` gets in this tab's session. False when it was
 * taken already (the reload brought back the same build) or the storage cannot keep the
 * claim, so a chunk that is really missing never reloads in a loop.
 */
export function claimReload(storage: SessionStore | undefined, build: string): boolean {
  try {
    if (!storage || storage.getItem(KEY) === build) return false
    storage.setItem(KEY, build)
    return storage.getItem(KEY) === build
  } catch {
    return false
  }
}

/** The tab's session storage, or nothing where the browser refuses it. */
export function sessionStore(): SessionStore | undefined {
  try {
    return window.sessionStorage
  } catch {
    return undefined
  }
}

interface StaleChunkOptions {
  /** this page's build: its version and its entry script's URL */
  build: string
  storage: SessionStore | undefined
  /** whether any open file has unsaved changes */
  dirty(): boolean
  online(): boolean
  /**
   * Whether the host serves another build than this page's; undefined when it did not
   * answer. A browser that says it is online can still have lost its connection: then a
   * failed chunk is a network failure, not a release. With this build still served, the
   * failure is the editor's own, which a reload would only bring back.
   */
  release?(): Promise<boolean | undefined>
  /** let the newest service worker take over before the automatic reload */
  takeOver?(): Promise<void>
  reload(): void
  /** show the notice with Reload */
  offer(): void
}

/**
 * What the shell does on a failed chunk; it acts once per page, however many fail. Offline,
 * with the host out of reach or still serving this build it does nothing: the editor shows
 * its own error, and a later failure, once the host serves another build, is handled then.
 */
export function staleChunkHandler(options: StaleChunkOptions): () => void | Promise<void> {
  let handled = false
  const act = (): void | Promise<void> => {
    if (options.dirty() || !claimReload(options.storage, options.build)) return options.offer()
    if (!options.takeOver) return options.reload()
    // The page stays editable while the worker takes over: an edit made meanwhile is never
    // reloaded away, the notice asks instead.
    return options
      .takeOver()
      .catch(() => undefined)
      .then(() => (options.dirty() ? options.offer() : options.reload()))
  }
  return () => {
    // Offline the chunk is simply not cached; a reload would not bring it.
    if (handled || !options.online()) return
    handled = true
    if (!options.release) return act()
    return options.release().then(
      (newer) => (newer ? act() : void (handled = false)),
      () => void (handled = false),
    )
  }
}

/** Whether the host's app page `html` still loads `entry`, this page's entry script. */
export function servesBuild(html: string, entry: string): boolean {
  const { pathname } = new URL(entry)
  return html.includes(pathname.slice(pathname.lastIndexOf('/')))
}
