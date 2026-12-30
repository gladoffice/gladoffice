// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import { afterEach, describe, expect, it, vi } from 'vitest'

const base = 'https://gladoffice.test/'

function installBrowser(
  editors: Record<string, string[]> = { code: ['assets/code-a.js'] },
  opening?: Record<string, string[]>,
  sizes?: Record<string, number>,
  body: (url: string) => BodyInit = () => 'abcd',
  likely?: Record<string, string[]>,
  onUse?: Record<string, string[]>,
  save?: Record<string, string[]>,
) {
  const fetched: string[] = []
  const requested: string[] = []
  const aborted: string[] = []
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', new URL(base))
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback())
  vi.stubGlobal('document', { baseURI: base })
  vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
    const url = String(input)
    requested.push(url)
    if (url.endsWith('editor-preload.json'))
      return new Response(JSON.stringify({ editors, opening, sizes, likely, onUse, save }))
    // each kind's opening list, as config/editor-preload.ts writes it
    const kind = /editor-opening\/(\w+)\.json$/.exec(url)?.[1]
    if (kind) {
      const files = opening?.[kind] ?? editors[kind] ?? []
      const own = Object.fromEntries(files.map((file) => [file, sizes?.[file]]))
      return new Response(JSON.stringify({ files, sizes: own }))
    }
    fetched.push(url)
    const signal = init?.signal
    if (!signal) return new Response(body(url))
    // as a browser does, an abort fails the body still being read
    const source = new Response(body(url)).body!.getReader()
    return new Response(
      new ReadableStream({
        start(controller) {
          signal.addEventListener('abort', () => {
            aborted.push(url)
            controller.error(new DOMException('aborted', 'AbortError'))
          })
          void (async () => {
            for (;;) {
              const chunk = await source.read()
              if (signal.aborted) return
              if (chunk.done) return controller.close()
              controller.enqueue(chunk.value)
            }
          })()
        },
      }),
    )
  })
  return { fetched, requested, aborted }
}

async function prefetchMarkdown() {
  vi.useFakeTimers()
  const { prefetchEditor, startIdlePrefetch } = await import('../src/prefetch')
  void prefetchEditor('code', 'all')
  startIdlePrefetch(false)
  // the prefetch waits for an idle moment
  await vi.advanceTimersByTimeAsync(2000)
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('editor prefetch', () => {
  it('without requestIdleCallback an idle moment is a short timer', async () => {
    installBrowser()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { scheduleIdle } = await import('../src/prefetch')
    const ran = vi.fn()
    scheduleIdle(ran)
    await vi.advanceTimersByTimeAsync(40)
    expect(ran).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20)
    expect(ran).toHaveBeenCalledOnce()
  })

  it('prefetches with a same-origin fetch it reads to the end', async () => {
    const browser = installBrowser()
    await prefetchMarkdown()
    await vi.waitFor(() => expect(browser.fetched).toEqual([`${base}assets/code-a.js`]))
  })

  it('a file the prefetch and an opening tab both ask for is fetched once', async () => {
    const browser = installBrowser(
      { code: ['assets/code-a.js', 'assets/code-b.js'] },
      { code: ['assets/code-a.js'] },
      { 'assets/code-a.js': 4, 'assets/code-b.js': 4 },
      undefined,
      { code: ['assets/code-a.js', 'assets/code-b.js'] },
    )
    // the idle prefetch waits on a timer; response bodies are read without one
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { downloadEditor, prefetchEditor, startIdlePrefetch } = await import('../src/prefetch')
    void prefetchEditor('code')
    startIdlePrefetch(false)
    const shares: number[] = []
    await downloadEditor('code', (share) => shares.push(share))
    // the rest of the editor follows at the next idle moment
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(2))
    expect([...browser.fetched].sort()).toEqual([
      `${base}assets/code-a.js`,
      `${base}assets/code-b.js`,
    ])
    // only the file the opening needs counts, up to its size
    expect(shares.at(-1)).toBe(1)
    // a second tab finds it downloaded
    await downloadEditor('code', () => {})
    expect(browser.fetched).toHaveLength(2)
  })

  it('a file the service worker already holds is counted, not fetched again', async () => {
    const browser = installBrowser({ sheets: ['assets/held.js', 'assets/new.js'] }, undefined, {
      'assets/held.js': 12,
      'assets/new.js': 4,
    })
    vi.stubGlobal('caches', {
      match: async (url: string) => (url.endsWith('held.js') ? new Response('cached') : undefined),
    })
    const { downloadEditor, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    const shares: number[] = []
    await downloadEditor('sheets', (share) => shares.push(share))
    expect(browser.fetched).toEqual([`${base}assets/new.js`])
    expect(shares.at(-1)).toBe(1)
  })

  it('an opening download reports its share as the bytes arrive', async () => {
    let push!: (bytes: number) => void
    let end!: () => void
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (bytes) => controller.enqueue(new Uint8Array(bytes))
        end = () => controller.close()
      },
    })
    // 100 KiB recorded, 99.5 KiB sent: the size is rounded up, and a whole file counts in full
    installBrowser({ sheets: ['assets/big.js'] }, undefined, { 'assets/big.js': 100 }, () => body)
    const { downloadEditor, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    const shares: number[] = []
    const download = downloadEditor('sheets', (share) => shares.push(share))
    await vi.waitFor(() => expect(shares).toEqual([0]))
    push(25 * 1024)
    await vi.waitFor(() => expect(shares.at(-1)).toBe(0.25))
    push(50 * 1024)
    await vi.waitFor(() => expect(shares.at(-1)).toBe(0.75))
    push(24.5 * 1024)
    end()
    await download
    expect(shares.at(-1)).toBe(1)
  })

  it('an opening reads its own kind’s opening list, never the whole preload list', async () => {
    const browser = installBrowser(
      { code: ['assets/code-a.js'], docs: ['assets/docs-a.js'] },
      { code: ['assets/code-a.js'], docs: ['assets/docs-a.js'] },
      { 'assets/code-a.js': 1, 'assets/docs-a.js': 1 },
    )
    const { downloadEditor } = await import('../src/prefetch')
    await downloadEditor('code', () => {})
    expect(browser.requested).toEqual([
      `${base}editor-opening/code.json`,
      `${base}assets/code-a.js`,
    ])
  })

  it('an opening list that failed to load is asked for again by the next opening', async () => {
    const browser = installBrowser({ code: ['assets/code-a.js'] }, undefined, {
      'assets/code-a.js': 1,
    })
    const working = globalThis.fetch
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
    const { downloadEditor } = await import('../src/prefetch')
    await downloadEditor('code', () => {})
    vi.stubGlobal('fetch', working)
    await downloadEditor('code', () => {})
    expect(browser.fetched).toEqual([`${base}assets/code-a.js`])
  })

  it('a file that did not arrive for an opening is not counted as there, so its import asks again', async () => {
    installBrowser({ code: ['assets/code-a.js', 'assets/code-b.js'] })
    const working = globalThis.fetch
    vi.stubGlobal('fetch', async (input: URL | string) => {
      if (String(input).endsWith('code-b.js')) throw new TypeError('Failed to fetch')
      return working(input)
    })
    vi.stubGlobal('gladofficeArrived', undefined)
    const arrived = () => (globalThis as { gladofficeArrived?: Set<string> }).gladofficeArrived
    const { downloadEditor } = await import('../src/prefetch')
    const lost = downloadEditor('code', () => {})
    // from its first moment: the tab's own code is imported while the editor's downloads
    expect(arrived()).toEqual(new Set())
    await lost
    expect(arrived()).toEqual(new Set([`${base}assets/code-a.js`]))
    vi.stubGlobal('fetch', working)
    await downloadEditor('code', () => {})
    expect(arrived()).toEqual(new Set([`${base}assets/code-a.js`, `${base}assets/code-b.js`]))
  })

  it('an opening download without a preload list resolves at once', async () => {
    installBrowser()
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    const { downloadEditor, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    const progress = vi.fn()
    await downloadEditor('code', progress)
    expect(progress).not.toHaveBeenCalled()
  })

  it('the opening download share counts each listed file up to its recorded size', async () => {
    const { downloadShare } = await import('../src/prefetch')
    // recorded in KiB, received in bytes
    const sizes = { 'a.js': 100, 'b.wasm': 300 }
    const received: Record<string, number> = { 'a.js': 50 * 1024, 'b.wasm': 0 }
    const share = () =>
      downloadShare(['a.js', 'b.wasm', 'c.js'], sizes, (file) => received[file] ?? 0)
    expect(share()).toBe(50 / 400)
    received['b.wasm'] = 150 * 1024
    expect(share()).toBe(200 / 400)
    // more bytes than recorded never pass the file's size; a file without a size counts nothing
    received['a.js'] = 999 * 1024
    received['c.js'] = 999 * 1024
    expect(share()).toBe(250 / 400)
    received['b.wasm'] = 300 * 1024
    expect(share()).toBe(1)
    // nothing to download is done
    expect(downloadShare([], sizes, () => 0)).toBe(1)
  })

  it('closes the WASM compile worker once every compile it was given has finished', async () => {
    installBrowser({
      code: ['assets/a.wasm', 'assets/b.wasm'],
      sheets: ['assets/c.wasm'],
    })
    const workers: {
      posted: string[]
      terminate: ReturnType<typeof vi.fn>
      reply(): void
      onerror: (() => void) | null
    }[] = []
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: (() => void) | null = null
        onerror: (() => void) | null = null
        posted: string[] = []
        terminate = vi.fn()
        constructor() {
          workers.push(this)
        }
        postMessage(url: string) {
          this.posted.push(url)
        }
        reply() {
          this.onmessage?.()
        }
      },
    )
    await prefetchMarkdown()
    await vi.waitFor(() => expect(workers[0]?.posted).toHaveLength(2))
    // one compile done, one still running: the worker stays
    workers[0]!.reply()
    expect(workers[0]!.terminate).not.toHaveBeenCalled()
    workers[0]!.reply()
    expect(workers[0]!.terminate).toHaveBeenCalledOnce()
    // a later prefetch starts a fresh worker
    const { prefetchEditor } = await import('../src/prefetch')
    void prefetchEditor('sheets', 'all')
    await vi.advanceTimersByTimeAsync(2000)
    // compiled once downloaded
    await vi.waitFor(() => expect(workers).toHaveLength(2))
    expect(workers[1]!.posted).toEqual([`${base}assets/c.wasm`])
    // a worker that crashes before answering is closed too
    workers[1]!.onerror?.()
    expect(workers[1]!.terminate).toHaveBeenCalledOnce()
  })

  it('a file prefetched before the service worker takes control is fetched again through it', async () => {
    const browser = installBrowser({ code: ['assets/code-a.js'] })
    const container = Object.assign(new EventTarget(), { controller: null as object | null })
    vi.stubGlobal('navigator', { serviceWorker: container })
    await prefetchMarkdown()
    await vi.waitFor(() => expect(browser.fetched).toEqual([`${base}assets/code-a.js`]))
    // the worker installs slowly and takes control only now
    container.controller = {}
    container.dispatchEvent(new Event('controllerchange'))
    await vi.waitFor(() =>
      expect(browser.fetched).toEqual([`${base}assets/code-a.js`, `${base}assets/code-a.js`]),
    )
    // the session still counts it as fetched: an opening tab does not fetch it a third time
    const { downloadEditor } = await import('../src/prefetch')
    await downloadEditor('code', () => {})
    container.dispatchEvent(new Event('controllerchange'))
    await vi.advanceTimersByTimeAsync(100)
    expect(browser.fetched).toHaveLength(2)
  })

  it('a file prefetched under the service worker is not fetched again', async () => {
    const browser = installBrowser({ code: ['assets/code-a.js'] })
    const container = Object.assign(new EventTarget(), { controller: {} as object | null })
    vi.stubGlobal('navigator', { serviceWorker: container })
    await prefetchMarkdown()
    await vi.waitFor(() => expect(browser.fetched).toEqual([`${base}assets/code-a.js`]))
    container.dispatchEvent(new Event('controllerchange'))
    await vi.advanceTimersByTimeAsync(100)
    expect(browser.fetched).toEqual([`${base}assets/code-a.js`])
  })
})

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const items = new Map(Object.entries(initial))
  return {
    get length() {
      return items.size
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  }
}

const allEditors = {
  docs: ['assets/docs.js'],
  sheets: ['assets/sheets.js'],
  slides: ['assets/slides.js'],
  pdf: ['assets/pdf.js'],
  code: ['assets/code.js'],
  music: ['assets/music.js'],
  design: ['assets/design.js'],
  audio: ['assets/audio.js'],
}

const openings = {
  docs: ['assets/docs.js'],
  sheets: ['assets/sheets.js'],
  slides: ['assets/artboard.js'],
  design: ['assets/artboard.js'],
  pdf: ['assets/pdf.js'],
  code: ['assets/code.js'],
  music: ['assets/music.js'],
}
const IDLE = 10_000

/**
 * A browser tab on an unmetered desktop connection, after its first paint: `open` and
 * `mounting` stand for the workspace's tabs.
 */
async function startTab({
  readyState = 'complete',
  connection = { type: 'wifi', effectiveType: '4g' } as object | null,
  history,
}: { readyState?: string; connection?: object | null; history?: object } = {}) {
  const win = new EventTarget()
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', { baseURI: base, readyState })
  vi.stubGlobal('navigator', connection ? { connection } : {})
  vi.stubGlobal(
    'localStorage',
    memoryStorage(history ? { 'gladoffice.shell.editorUse': JSON.stringify(history) } : {}),
  )
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const prefetch = await import('../src/prefetch')
  const tab = { window: win, prefetch, open: [] as EditorKind[], mounting: false }
  prefetch.startIdlePrefetch(false, {
    openKinds: () => tab.open,
    opening: () => tab.mounting,
  })
  return tab
}

/** Run the idle prefetch to its end: each editor waits for the next idle moment. */
async function runIdlePrefetch(installed: boolean) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { startIdlePrefetch } = await import('../src/prefetch')
  startIdlePrefetch(installed)
  for (let step = 0; step < 14; step++) await vi.advanceTimersByTimeAsync(2000)
}

describe('no editor before the first open', () => {
  it('an opened editor fetches its likely parts while idle on any connection, not its rare ones', async () => {
    const browser = installBrowser(
      { ...allEditors, sheets: ['assets/sheets.js', 'assets/print.js', 'assets/ai.js'] },
      { sheets: ['assets/sheets.js'] },
      undefined,
      undefined,
      { sheets: ['assets/print.js'] },
    )
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    vi.stubGlobal('localStorage', memoryStorage())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { prefetchEditor, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    await prefetchEditor('sheets')
    // it waits for an idle moment
    expect(browser.fetched).toEqual([])
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toEqual([`${base}assets/print.js`]))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(browser.fetched).toEqual([`${base}assets/print.js`])
  })

  it('a speculative fetch gives way to an opening tab and resumes at the next idle period', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const browser = installBrowser(openings, openings, undefined, (url) =>
      url.endsWith('docs.js')
        ? new ReadableStream({ start: (controller) => void held.then(() => controller.close()) })
        : 'abcd',
    )
    const tab = await startTab()
    await vi.advanceTimersByTimeAsync(IDLE)
    await vi.waitFor(() => expect(browser.fetched).toContain(`${base}assets/docs.js`))
    // the user opens a sheet: the docs preload stops at once
    tab.open.push('sheets')
    const opening = tab.prefetch.downloadEditor('sheets', () => {})
    await vi.waitFor(() => expect(browser.aborted).toEqual([`${base}assets/docs.js`]))
    await opening
    release()
    // and starts again after the next 10 s idle, not before
    const before = browser.fetched.length
    await vi.advanceTimersByTimeAsync(IDLE - 1000)
    expect(browser.fetched).toHaveLength(before)
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() =>
      expect(browser.fetched.filter((url) => url.endsWith('docs.js'))).toHaveLength(2),
    )
    expect(browser.fetched.filter((url) => url.endsWith('sheets.js'))).toHaveLength(1)
  })

  it("a browser tab prefetches the main editors' openings after 10 s idle, once loaded", async () => {
    const browser = installBrowser(openings, openings)
    const tab = await startTab({ readyState: 'interactive' })
    await vi.advanceTimersByTimeAsync(IDLE + 5000)
    // not before the page has loaded
    expect(browser.requested).toEqual([])
    tab.window.dispatchEvent(new Event('load'))
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(3))
    // Slides and Design share one download; no editor this browser never used
    expect([...browser.fetched].sort()).toEqual(
      ['artboard', 'docs', 'pdf'].map((name) => `${base}assets/${name}.js`),
    )
    await vi.advanceTimersByTimeAsync(30_000)
    expect(browser.fetched).toHaveLength(3)
  })

  it('the idle preload waits for the opened editor to mount and fetch its likely parts', async () => {
    const browser = installBrowser(openings, openings, undefined, undefined, {
      code: ['assets/code-print.js'],
    })
    const tab = await startTab()
    tab.open.push('code')
    tab.mounting = true
    await vi.advanceTimersByTimeAsync(IDLE + 5000)
    expect(browser.fetched).toEqual([])
    tab.mounting = false
    await tab.prefetch.prefetchEditor('code')
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(4))
    expect(browser.fetched[0]).toBe(`${base}assets/code-print.js`)
  })

  it('likely parts asked for while the idle preload fills every slot follow when a slot frees', async () => {
    // a tab opened behind asks for them when it comes to the front, perhaps mid-preload
    // (docs/spec/shell.md, Background tabs rest)
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const many = Array.from({ length: 6 }, (_, i) => `assets/docs-${i}.js`)
    const held = () =>
      new ReadableStream({
        async start(controller) {
          await gate
          controller.enqueue(new Uint8Array([1]))
          controller.close()
        },
      })
    const browser = installBrowser(
      { ...openings, docs: many },
      { ...openings, docs: many },
      undefined,
      (url) => (url.includes('code-print') ? 'abcd' : held()),
      { code: ['assets/code-print.js'] },
    )
    const tab = await startTab()
    await vi.advanceTimersByTimeAsync(IDLE + 2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(4))
    await tab.prefetch.prefetchEditor('code')
    await vi.advanceTimersByTimeAsync(2000)
    expect(browser.fetched).not.toContain(`${base}assets/code-print.js`)
    release()
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toContain(`${base}assets/code-print.js`))
    // and the idle preload goes on to its last file
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toContain(`${base}assets/docs-5.js`))
  })

  it('the idle preload runs on an unmetered connection only', async () => {
    for (const connection of [
      { saveData: true },
      { type: 'cellular', effectiveType: '4g' },
      { effectiveType: '3g' },
    ]) {
      const browser = installBrowser(openings, openings)
      await startTab({ connection })
      await vi.advanceTimersByTimeAsync(IDLE * 3)
      expect(browser.requested).toEqual([])
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.resetModules()
    }
    // a phone or tablet without a connection type counts as metered
    const browser = installBrowser(openings, openings)
    await startTab({ connection: null })
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    await vi.advanceTimersByTimeAsync(IDLE * 3)
    expect(browser.requested).toEqual([])
  })

  it('the idle preload skips the editors of open tabs', async () => {
    const browser = installBrowser(openings, openings)
    const tab = await startTab()
    // a design runs in the artboard editor, as Slides does
    tab.open.push('docs', 'design')
    await vi.advanceTimersByTimeAsync(IDLE + 2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(browser.fetched).toEqual([`${base}assets/pdf.js`])
  })

  it("the idle preload fetches an open design's own on-use parts, not Slides'", async () => {
    const browser = installBrowser(openings, openings, undefined, undefined, undefined, {
      slides: ['assets/slides-only.js'],
      design: ['assets/post-details.js'],
    })
    const tab = await startTab()
    // Website & App and Design run in the artboard editor but have parts of their own
    tab.open.push('design')
    await vi.advanceTimersByTimeAsync(IDLE + 2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(3))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(browser.fetched).toEqual(
      ['post-details', 'docs', 'pdf'].map((name) => `${base}assets/${name}.js`),
    )
  })

  it('the idle preload fetches the on-use parts of open editors first', async () => {
    const browser = installBrowser(openings, openings, undefined, undefined, undefined, {
      docs: ['assets/docs-insert.js'],
      pdf: ['assets/pdf-dialogs.js'],
    })
    const tab = await startTab()
    tab.open.push('docs')
    // not before the user has been idle for 10 s
    await vi.advanceTimersByTimeAsync(IDLE - 1000)
    expect(browser.fetched).toEqual([])
    await vi.advanceTimersByTimeAsync(3000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(3))
    await vi.advanceTimersByTimeAsync(10_000)
    // the open editor's on-use parts, then the openings of the others; never a closed
    // editor's on-use parts
    expect(browser.fetched).toEqual(
      ['docs-insert', 'pdf', 'artboard'].map((name) => `${base}assets/${name}.js`),
    )
  })

  it("an opened editor's save code is fetched while idle, on a metered connection with the first edit and nothing else", async () => {
    const files = (names: string[]) => names.map((name) => `assets/${name}.js`)
    const editors = { ...openings, code: files(['code', 'save', 'menu', 'print']) }
    for (const metered of [false, true]) {
      const lists = [{ code: files(['save', 'menu']) }, undefined, { code: files(['save']) }]
      const browser = installBrowser(editors, openings, undefined, undefined, ...lists)
      const tab = await startTab(metered ? { connection: { saveData: true } } : {})
      const fetched = async (part?: 'work') => {
        browser.fetched.length = 0
        await tab.prefetch.prefetchEditor('code', part)
        await vi.advanceTimersByTimeAsync(1000)
        return browser.fetched.map((href) => href.slice(base.length))
      }
      expect(await fetched()).toEqual(files(metered ? ['menu'] : ['save', 'menu']))
      expect(await fetched('work')).toEqual(files(metered ? ['save'] : ['code', 'print']))
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.resetModules()
    }
  })

  it('the save code that failed to load is asked for again by a later edit, once at a time, without the AVIF encoder', async () => {
    const editors = {
      ...openings,
      code: ['assets/code.js', 'assets/code-save.js', 'assets/avif_enc-Co4.wasm'],
    }
    const browser = installBrowser(editors, openings)
    const tab = await startTab()
    const working = globalThis.fetch
    const edit = async () => {
      await tab.prefetch.prefetchEditor('code', 'work')
      await vi.advanceTimersByTimeAsync(1000)
    }
    let tried = 0
    const dropped = async () => {
      tried++
      throw new TypeError('Failed to fetch')
    }
    // the list itself, then one of its files
    vi.stubGlobal('fetch', dropped)
    await edit()
    await edit()
    expect(tried).toBe(1)
    await vi.advanceTimersByTimeAsync(10_000)
    vi.stubGlobal('fetch', (input: URL | string, init?: RequestInit) =>
      String(input).endsWith('code-save.js') ? dropped() : working(input, init),
    )
    await edit()
    expect(tried).toBe(2)
    vi.stubGlobal('fetch', working)
    await vi.advanceTimersByTimeAsync(10_000)
    await edit()
    expect(browser.fetched).toContain(`${base}assets/code-save.js`)
    expect(browser.fetched.some((href) => href.includes('avif_enc'))).toBe(false)
  })

  it('the idle preload adds the editors used before', async () => {
    const browser = installBrowser(openings, openings)
    await startTab({
      history: { music: { n: 1, at: 50 }, sheets: { n: 3, at: 100 }, docs: { n: 9, at: 10 } },
    })
    await vi.advanceTimersByTimeAsync(IDLE + 2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(5))
    await vi.advanceTimersByTimeAsync(10_000)
    // the main editors first, then the others, last used first; never Code, unused
    expect(browser.fetched).toEqual(
      ['docs', 'pdf', 'artboard', 'sheets', 'music'].map((name) => `${base}assets/${name}.js`),
    )
  })

  it('the idle preload works out its files once, not again after each file', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `assets/docs-${i}.js`)
    const browser = installBrowser({ ...openings, docs: many }, { ...openings, docs: many })
    await startTab()
    const Real = URL
    let made = 0
    vi.stubGlobal(
      'URL',
      class extends Real {
        constructor(...args: ConstructorParameters<typeof URL>) {
          super(...args)
          made++
        }
      },
    )
    await vi.advanceTimersByTimeAsync(IDLE + 2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(62))
    // one URL per listed file, and a few for the requests, never the list for each file
    expect(made).toBeLessThan(62 * 4)
  })

  it('user activity restarts the 10 s and pauses the idle preload', async () => {
    const files = {
      docs: ['assets/d1.js', 'assets/d2.js', 'assets/d3.js', 'assets/d4.js', 'assets/d5.js'],
      pdf: ['assets/pdf.js'],
    }
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const browser = installBrowser(
      files,
      files,
      undefined,
      () => new ReadableStream({ start: (controller) => void held.then(() => controller.close()) }),
    )
    const tab = await startTab()
    // typing in the shell or in an editor frame keeps the user busy
    const frame = new EventTarget()
    tab.prefetch.watchActivity(frame)
    for (let second = 0; second < 30; second += 5) {
      await vi.advanceTimersByTimeAsync(5000)
      ;(second % 10 ? frame : tab.window).dispatchEvent(new Event('keydown'))
    }
    expect(browser.requested).toEqual([])
    // a pointer moving without a button is no activity; a drag is
    tab.window.dispatchEvent(Object.assign(new Event('pointermove'), { buttons: 0 }))
    await vi.advanceTimersByTimeAsync(IDLE + 1000)
    // a few at a time
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(4))
    // and no new file once the user is busy again
    tab.window.dispatchEvent(Object.assign(new Event('pointermove'), { buttons: 1 }))
    release()
    await vi.advanceTimersByTimeAsync(5000)
    expect(browser.fetched).toHaveLength(4)
    await vi.advanceTimersByTimeAsync(IDLE)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(6))
  })

  it('offline, the idle preload asks for each file at most 3 times in 60 s, then again once online', async () => {
    const browser = installBrowser(openings, openings)
    const answer = globalThis.fetch
    let offline = true
    // offline: the service worker holds no copy, so every request fails at once
    vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
      if (offline && !String(input).endsWith('editor-preload.json')) {
        browser.requested.push(String(input))
        throw new TypeError('Failed to fetch')
      }
      return answer(input, init)
    })
    const tab = await startTab()
    await vi.advanceTimersByTimeAsync(IDLE + 2000)
    const asked = () => browser.requested.filter((url) => !url.endsWith('editor-preload.json'))
    // the first failures wait 1 s and 2 s, never a loop; after 3 the file is left
    await vi.advanceTimersByTimeAsync(60_000)
    expect(asked()).toHaveLength(3 * 3)
    for (const url of new Set(asked())) expect(asked().filter((u) => u === url)).toHaveLength(3)
    // other idle periods ask no more
    tab.window.dispatchEvent(new Event('keydown'))
    await vi.advanceTimersByTimeAsync(IDLE + 60_000)
    expect(asked()).toHaveLength(9)
    // back online, the files are fetched
    offline = false
    tab.window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(3))
  })

  it('a preload list that failed offline is asked for again once online', async () => {
    const browser = installBrowser(openings, openings)
    const answer = globalThis.fetch
    let offline = true
    vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
      if (offline) throw new TypeError('Failed to fetch')
      return answer(input, init)
    })
    const tab = await startTab()
    await vi.advanceTimersByTimeAsync(IDLE + 2000)
    expect(browser.fetched).toEqual([])
    offline = false
    tab.window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(3))
  })

  it('the installed app prefetches every editor while idle on an unmetered connection', async () => {
    const browser = installBrowser(allEditors)
    vi.stubGlobal('navigator', { connection: { type: 'wifi', effectiveType: '4g' } })
    vi.stubGlobal('localStorage', memoryStorage())
    await runIdlePrefetch(true)
    // Audio too: a fresh install opens a sound file offline (audio.md, Budgets)
    expect([...browser.fetched].sort()).toEqual(
      ['audio', 'code', 'design', 'docs', 'music', 'pdf', 'sheets', 'slides'].map(
        (kind) => `${base}assets/${kind}.js`,
      ),
    )
  })

  it("the installed app's offline copy holds every editor the build lists", async () => {
    // the build lists each enabled kind (shell-registry.ts through editor-preload.json): Image,
    // Audio, SVG and the viewers open offline as the Office editors do
    const listed = {
      ...allEditors,
      image: ['assets/image.js'],
      audio: ['assets/audio.js'],
      svg: ['assets/svg.js'],
      ebook: ['assets/ebook.js'],
    }
    const browser = installBrowser(listed)
    vi.stubGlobal('navigator', { connection: { type: 'wifi', effectiveType: '4g' } })
    vi.stubGlobal('localStorage', memoryStorage())
    await runIdlePrefetch(true)
    expect([...browser.fetched].sort()).toEqual(
      Object.keys(listed)
        .sort()
        .map((kind) => `${base}assets/${kind}.js`),
    )
  })

  it('the installed app on a metered first visit prefetches nothing while idle', async () => {
    const browser = installBrowser(allEditors)
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    vi.stubGlobal('localStorage', memoryStorage())
    await runIdlePrefetch(true)
    expect(browser.requested).toEqual([])
  })

  it('the installed app on a metered connection prefetches only the editors used most and last', async () => {
    const browser = installBrowser(allEditors)
    vi.stubGlobal('navigator', { connection: { type: 'cellular', effectiveType: '4g' } })
    vi.stubGlobal(
      'localStorage',
      memoryStorage({
        'gladoffice.shell.editorUse': JSON.stringify({
          docs: { n: 5, at: 100 },
          design: { n: 1, at: 900 },
          code: { n: 2, at: 300 },
        }),
      }),
    )
    await runIdlePrefetch(true)
    expect([...browser.fetched].sort()).toEqual([
      `${base}assets/design.js`,
      `${base}assets/docs.js`,
    ])
  })

  it('editor use counted under picture counts for image', async () => {
    // the Image editor's kind id was picture (shell.md, Stored data from older versions)
    const storage = memoryStorage({
      'gladoffice.shell.editorUse': JSON.stringify({
        picture: { n: 4, at: 500 },
        image: { n: 1, at: 200 },
        docs: { n: 3, at: 100 },
      }),
    })
    vi.stubGlobal('localStorage', storage)
    const use = await import('../src/editor-use')
    expect(use.editorsUsedBefore()).toEqual(['image', 'docs'])
    expect(use.usedEditors()).toEqual(['image'])
    use.recordEditorUse('docs', 900)
    expect(JSON.parse(storage.getItem('gladoffice.shell.editorUse')!)).toEqual({
      image: { n: 5, at: 500 },
      docs: { n: 4, at: 900 },
    })
  })

  it('Save-Data, cellular and slow connections count as metered', async () => {
    const { isMetered } = await import('../src/prefetch')
    for (const coarse of [false, true]) {
      expect(isMetered({ type: 'wifi', effectiveType: '4g', saveData: false }, coarse)).toBe(false)
      expect(isMetered({ type: 'ethernet' }, coarse)).toBe(false)
      expect(isMetered({ type: 'wifi', saveData: true }, coarse)).toBe(true)
      expect(isMetered({ type: 'cellular', effectiveType: '4g' }, coarse)).toBe(true)
      expect(isMetered({ type: 'wifi', effectiveType: '3g' }, coarse)).toBe(true)
      expect(isMetered({ effectiveType: '2g' }, coarse)).toBe(true)
      expect(isMetered({ effectiveType: 'slow-2g' }, coarse)).toBe(true)
    }
  })

  it('without a connection type a coarse pointer counts as metered, a desktop as unmetered', async () => {
    const { isMetered } = await import('../src/prefetch')
    // Firefox and Safari: no navigator.connection
    expect(isMetered(undefined, false)).toBe(false)
    expect(isMetered(undefined, true)).toBe(true)
    // desktop Chromium: a connection without a type
    expect(isMetered({ effectiveType: '4g', saveData: false }, false)).toBe(false)
    expect(isMetered({ effectiveType: '4g', saveData: false }, true)).toBe(true)
  })

  it('reads the pointer from matchMedia when the connection gives no type', async () => {
    const browser = installBrowser(allEditors)
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    vi.stubGlobal('localStorage', memoryStorage())
    await runIdlePrefetch(true)
    expect(browser.requested).toEqual([])
  })

  it('the app shells prefetch nothing', async () => {
    for (const [app, installed] of [
      ['desktop', true],
      ['desktop', false],
      ['mobile', false],
    ] as const) {
      const browser = installBrowser(openings, openings, undefined, undefined, {
        code: ['assets/code-print.js'],
      })
      vi.stubGlobal('window', new EventTarget())
      vi.stubGlobal('document', { baseURI: base, readyState: 'complete' })
      vi.stubGlobal('navigator', { connection: { type: 'wifi', effectiveType: '4g' } })
      vi.stubGlobal('localStorage', memoryStorage())
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { prefetchEditor, startIdlePrefetch } = await import('../src/prefetch')
      startIdlePrefetch(installed, { openKinds: () => [], opening: () => false }, app)
      void prefetchEditor('code')
      await vi.advanceTimersByTimeAsync(IDLE * 3)
      expect(browser.requested).toEqual([])
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.resetModules()
    }
  })

  it('lists every editor used before, last used first', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    const { editorsUsedBefore, recordEditorUse } = await import('../src/editor-use')
    expect(editorsUsedBefore()).toEqual([])
    recordEditorUse('sheets', 10)
    recordEditorUse('music', 30)
    recordEditorUse('code', 20)
    expect(editorsUsedBefore()).toEqual(['music', 'code', 'sheets'])
  })

  it('records editor use locally and survives blocked storage', async () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const { recordEditorUse, usedEditors } = await import('../src/editor-use')
    expect(usedEditors()).toEqual([])
    recordEditorUse('sheets', 10)
    recordEditorUse('sheets', 20)
    recordEditorUse('music', 30)
    expect(JSON.parse(storage.getItem('gladoffice.shell.editorUse')!)).toEqual({
      sheets: { n: 2, at: 20 },
      music: { n: 1, at: 30 },
    })
    // most used first, then the last used
    expect(usedEditors()).toEqual(['sheets', 'music'])
    recordEditorUse('sheets', 40)
    expect(usedEditors()).toEqual(['sheets'])
    // a damaged record is no history
    storage.setItem('gladoffice.shell.editorUse', '{nope')
    expect(usedEditors()).toEqual([])
    recordEditorUse('docs', 50)
    expect(usedEditors()).toEqual(['docs'])
    // storage that throws records nothing and reads as no history
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.stubGlobal('localStorage', {
      getItem: blocked,
      setItem: blocked,
    } as unknown as Storage)
    expect(() => recordEditorUse('docs')).not.toThrow()
    expect(usedEditors()).toEqual([])
  })
})
