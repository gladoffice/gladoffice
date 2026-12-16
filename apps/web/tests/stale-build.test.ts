// SPDX-License-Identifier: Apache-2.0
// A window on an older release whose lazy chunk is gone reloads once
// (docs/spec/architecture.md, Build and hosting › A release removes the previous
// release's lazy chunks).
import { describe, expect, it, vi } from 'vitest'
import {
  claimReload,
  isStaleChunkError,
  isStalePreload,
  servesBuild,
  staleChunkHandler,
  watchFailedChunks,
} from '../src/stale-build'
import { optionalOnce } from '@gladoffice/ui/optional-load'

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  }
}

function setup(
  options: {
    dirty?: boolean
    online?: boolean
    storage?: Storage | null
    release?: () => Promise<boolean | undefined>
  } = {},
) {
  const reload = vi.fn()
  const offer = vi.fn()
  const storage = options.storage === undefined ? memoryStorage() : options.storage
  const page = (build: string) =>
    staleChunkHandler({
      build,
      storage: storage ?? undefined,
      dirty: () => options.dirty ?? false,
      online: () => options.online ?? true,
      ...(options.release ? { release: options.release } : {}),
      reload,
      offer,
    })
  return { reload, offer, storage, page }
}

describe('stale chunks', () => {
  it('a failed chunk while the host cannot be reached neither reloads nor offers a reload', async () => {
    // the browser says online, but the connection is down: not a new release
    let up = false
    const { reload, offer, storage, page } = setup({
      release: async () => (up ? true : undefined),
    })
    const handle = page('build')
    await handle()
    expect(reload).not.toHaveBeenCalled()
    expect(offer).not.toHaveBeenCalled()
    expect(storage!.getItem('gladoffice-stale-build-reload')).toBeNull()
    // once the host answers with another build, a chunk that still fails is a release
    up = true
    await handle()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a failed chunk of the build the host still serves is no new release', async () => {
    // a chunk or worker of this very build that fails to load or run in this browser: a
    // reload brings back the same failure, so neither a reload nor the notice
    let newer = false
    const { reload, offer, storage, page } = setup({ release: async () => newer })
    const handle = page('build')
    await handle()
    await handle()
    expect(reload).not.toHaveBeenCalled()
    expect(offer).not.toHaveBeenCalled()
    expect(storage!.getItem('gladoffice-stale-build-reload')).toBeNull()
    // a release later in the same page is still found
    newer = true
    await handle()
    expect(reload).toHaveBeenCalledOnce()
  })

  it("the host serves this build while its page loads this page's entry script", () => {
    const page = '<script type="module" crossorigin src="./assets/home-D8JmQE93.js"></script>'
    expect(servesBuild(page, 'https://gladoffice.com/assets/home-D8JmQE93.js')).toBe(true)
    expect(servesBuild(page, 'tauri://localhost/assets/home-D8JmQE93.js')).toBe(true)
    expect(servesBuild(page, 'https://gladoffice.com/assets/home-Xa1b2c3d.js')).toBe(false)
    // the host's not-found page or a captive portal's is no page of this build
    expect(
      servesBuild('<h1>Not found</h1>', 'https://gladoffice.com/assets/home-D8JmQE93.js'),
    ).toBe(false)
    // the dev server's page loads the source
    expect(
      servesBuild(
        '<script type="module" src="/src/main.ts"></script>',
        'http://localhost:4173/src/main.ts',
      ),
    ).toBe(true)
  })

  it('a failed chunk reloads once per build and session', () => {
    const { reload, offer, page } = setup()
    const first = page('1.0.0 (abc) /assets/index-A.js')
    first()
    // one page reports each failed chunk once, however many there are
    first()
    expect(reload).toHaveBeenCalledOnce()
    expect(offer).not.toHaveBeenCalled()
    // the reload brought back the same build: the chunk is really missing, so no loop
    page('1.0.0 (abc) /assets/index-A.js')()
    expect(reload).toHaveBeenCalledOnce()
    expect(offer).toHaveBeenCalledOnce()
    // a later release in the same tab gets its own reload
    page('1.0.1 (def) /assets/index-B.js')()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('unsaved work or a reload already used shows the notice instead', () => {
    const dirty = setup({ dirty: true })
    const handle = dirty.page('build')
    handle()
    handle()
    expect(dirty.reload).not.toHaveBeenCalled()
    // one notice, not one per failed chunk
    expect(dirty.offer).toHaveBeenCalledOnce()
    // a notice reloads by hand, so it does not use up the build's automatic reload
    expect(dirty.storage!.getItem('gladoffice-stale-build-reload')).toBeNull()
  })

  it('an edit made while the newest worker takes over shows the notice instead of reloading', async () => {
    // the page stays editable while it waits for the worker (up to 10 s)
    let dirty = false
    const reload = vi.fn()
    const offer = vi.fn()
    const handle = staleChunkHandler({
      build: 'build',
      storage: memoryStorage(),
      dirty: () => dirty,
      online: () => true,
      takeOver: async () => void (dirty = true),
      reload,
      offer,
    })
    await handle()
    expect(reload).not.toHaveBeenCalled()
    expect(offer).toHaveBeenCalledOnce()
    // with nothing edited meanwhile it reloads once the worker took over
    const clean = { reload: vi.fn(), took: false }
    await staleChunkHandler({
      build: 'build',
      storage: memoryStorage(),
      dirty: () => false,
      online: () => true,
      takeOver: async () => void (clean.took = true),
      reload: () => clean.reload(clean.took),
      offer,
    })()
    expect(clean.reload).toHaveBeenCalledWith(true)
  })

  it('offline nothing reloads and nothing is offered', () => {
    const { reload, offer, page } = setup({ online: false })
    page('build')()
    expect(reload).not.toHaveBeenCalled()
    expect(offer).not.toHaveBeenCalled()
  })

  it('storage that cannot be written never reloads', () => {
    const throwing = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    } as unknown as Storage
    expect(claimReload(throwing, 'build')).toBe(false)
    // writes that are dropped silently
    const dropping = { getItem: () => null, setItem: () => undefined } as unknown as Storage
    expect(claimReload(dropping, 'build')).toBe(false)
    expect(claimReload(undefined, 'build')).toBe(false)
    const { reload, offer, page } = setup({ storage: null })
    page('build')()
    expect(reload).not.toHaveBeenCalled()
    expect(offer).toHaveBeenCalledOnce()
  })

  it("recognises a failed chunk in each browser's words", () => {
    for (const message of [
      // Chromium, also for the host's HTML page in place of the chunk
      'Failed to fetch dynamically imported module: https://gladoffice.com/assets/bundle-CpjF6uVA.js',
      // Firefox
      'error loading dynamically imported module: https://gladoffice.com/assets/present-X.js',
      // WebKit
      'Importing a module script failed.',
      "'text/html' is not a valid JavaScript MIME type.",
      // Vite's preload of a chunk's styles
      'Unable to preload CSS for https://gladoffice.com/assets/present-X.css',
    ])
      expect(isStaleChunkError(new TypeError(message))).toBe(true)
    expect(isStaleChunkError(new Error('The file is damaged'))).toBe(false)
    expect(isStaleChunkError(undefined)).toBe(false)
  })

  it('an error a lazy module throws is not a new release', () => {
    // Vite reports every failed import() as vite:preloadError, also a lazy chunk that loaded
    // but threw while it ran: a reload brings back the same error, so the shell must not
    // offer one (it would offer it after every reload, for good)
    const preloadError = (payload: unknown) =>
      Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload })
    expect(
      isStalePreload(
        preloadError(
          new TypeError('Failed to fetch dynamically imported module: https://x/assets/a-1.js'),
        ),
      ),
    ).toBe(true)
    expect(isStalePreload(preloadError(new Error('Unable to preload CSS for /assets/a.css')))).toBe(
      true,
    )
    expect(
      isStalePreload(preloadError(new ReferenceError("Cannot access 'x' before initialization"))),
    ).toBe(false)
    expect(isStalePreload(preloadError(new TypeError('x is not a function')))).toBe(false)
    expect(isStalePreload(new Event('vite:preloadError'))).toBe(false)
  })

  it('a failed load of an optional chunk never reloads, a required chunk still does', async () => {
    const page = new EventTarget()
    const act = vi.fn()
    watchFailedChunks(page, act)
    // Vite's import(): it reports the failure, then rejects with the same error
    const viteImport = (url: string) =>
      Promise.reject(new TypeError(`Failed to fetch dynamically imported module: ${url}`)).catch(
        (error: unknown) => {
          page.dispatchEvent(
            Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: error }),
          )
          throw error
        },
      )
    const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
    // the AI mark is decorative (docs/spec/ai.md, The AI mark)
    const mark = optionalOnce(() => viteImport('https://x/assets/AiMark-1.js'))
    await expect(mark()).rejects.toThrow()
    await settled()
    expect(act).not.toHaveBeenCalled()
    await expect(viteImport('https://x/assets/present-1.js')).rejects.toThrow()
    await settled()
    expect(act).toHaveBeenCalledOnce()
  })
})
