// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'

const base = 'https://gladoffice.test/'

function installBrowser(
  editors: Record<string, string[]> = { code: ['assets/code-a.js'] },
  opening?: Record<string, string[]>,
  sizes?: Record<string, number>,
  body: (url: string) => BodyInit = () => 'abcd',
  likely?: Record<string, string[]>,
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
      return new Response(JSON.stringify({ editors, opening, sizes, likely }))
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
    installBrowser({ sheets: ['assets/big.js'] }, undefined, { 'assets/big.js': 100 }, () => body)
    const { downloadEditor, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    const shares: number[] = []
    const download = downloadEditor('sheets', (share) => shares.push(share))
    await vi.waitFor(() => expect(shares).toEqual([0]))
    push(25)
    await vi.waitFor(() => expect(shares.at(-1)).toBe(0.25))
    push(50)
    await vi.waitFor(() => expect(shares.at(-1)).toBe(0.75))
    push(25)
    end()
    await download
    expect(shares.at(-1)).toBe(1)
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
    const sizes = { 'a.js': 100, 'b.wasm': 300 }
    const received: Record<string, number> = { 'a.js': 50, 'b.wasm': 0 }
    const share = () =>
      downloadShare(['a.js', 'b.wasm', 'c.js'], sizes, (file) => received[file] ?? 0)
    expect(share()).toBe(50 / 400)
    received['b.wasm'] = 150
    expect(share()).toBe(200 / 400)
    // more bytes than recorded never pass the file's size; a file without a size counts nothing
    received['a.js'] = 999
    received['c.js'] = 999
    expect(share()).toBe(250 / 400)
    received['b.wasm'] = 300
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
}

/** Run the idle prefetch to its end: each editor waits for the next idle moment. */
async function runIdlePrefetch(installed: boolean) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { startIdlePrefetch } = await import('../src/prefetch')
  startIdlePrefetch(installed)
  for (let step = 0; step < 14; step++) await vi.advanceTimersByTimeAsync(2000)
}

describe('no editor before the first open', () => {
  it('a browser tab prefetches no editor while idle, even on an unmetered connection', async () => {
    const browser = installBrowser(allEditors)
    vi.stubGlobal('navigator', { connection: { type: 'wifi', effectiveType: '4g' } })
    vi.stubGlobal(
      'localStorage',
      memoryStorage({
        'gladoffice-editor-use': JSON.stringify({ docs: { n: 5, at: 100 } }),
      }),
    )
    await runIdlePrefetch(false)
    // not even the preload list
    expect(browser.requested).toEqual([])
  })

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

  it('Home prefetches the opening files of the last one or two recent editors while idle', async () => {
    const browser = installBrowser(
      {
        docs: ['assets/docs.js', 'assets/docs-pdf.js'],
        sheets: ['assets/sheets.js'],
        pdf: ['assets/pdf.js'],
      },
      { docs: ['assets/docs.js'], sheets: ['assets/sheets.js'], pdf: ['assets/pdf.js'] },
    )
    vi.stubGlobal('navigator', { connection: { type: 'cellular', effectiveType: '4g' } })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { prefetchRecent, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    prefetchRecent(['docs', 'docs', 'sheets', 'pdf'])
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toHaveLength(2))
    expect(browser.fetched).toEqual([`${base}assets/docs.js`, `${base}assets/sheets.js`])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(browser.fetched).toHaveLength(2)
  })

  it('Home prefetches nothing for recent editors with Save-Data on, or without recent files', async () => {
    const browser = installBrowser(allEditors)
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { prefetchRecent, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    prefetchRecent(['docs'])
    vi.stubGlobal('navigator', {})
    prefetchRecent([])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(browser.requested).toEqual([])
  })

  it('a speculative fetch gives way to an opening tab and resumes after it', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const browser = installBrowser(
      { docs: ['assets/docs.js'], sheets: ['assets/sheets.js'] },
      { docs: ['assets/docs.js'], sheets: ['assets/sheets.js'] },
      { 'assets/docs.js': 4, 'assets/sheets.js': 4 },
      (url) =>
        url.endsWith('docs.js')
          ? new ReadableStream({ start: (controller) => void held.then(() => controller.close()) })
          : 'abcd',
    )
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { downloadEditor, prefetchRecent, startIdlePrefetch } = await import('../src/prefetch')
    startIdlePrefetch(false)
    prefetchRecent(['docs'])
    await vi.advanceTimersByTimeAsync(2000)
    await vi.waitFor(() => expect(browser.fetched).toEqual([`${base}assets/docs.js`]))
    // the user opens a sheet: the docs prefetch stops at once
    const opening = downloadEditor('sheets', () => {})
    await vi.waitFor(() => expect(browser.aborted).toEqual([`${base}assets/docs.js`]))
    await opening
    release()
    // and starts again at the next idle moment
    await vi.advanceTimersByTimeAsync(2000)
    expect(browser.fetched).toEqual([
      `${base}assets/docs.js`,
      `${base}assets/sheets.js`,
      `${base}assets/docs.js`,
    ])
  })

  it('the installed app prefetches every editor while idle on an unmetered connection', async () => {
    const browser = installBrowser(allEditors)
    vi.stubGlobal('navigator', { connection: { type: 'wifi', effectiveType: '4g' } })
    vi.stubGlobal('localStorage', memoryStorage())
    await runIdlePrefetch(true)
    expect([...browser.fetched].sort()).toEqual(
      ['code', 'design', 'docs', 'music', 'pdf', 'sheets', 'slides'].map(
        (kind) => `${base}assets/${kind}.js`,
      ),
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
        'gladoffice-editor-use': JSON.stringify({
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

  it('records editor use locally and survives blocked storage', async () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const { recordEditorUse, usedEditors } = await import('../src/editor-use')
    expect(usedEditors()).toEqual([])
    recordEditorUse('sheets', 10)
    recordEditorUse('sheets', 20)
    recordEditorUse('music', 30)
    expect(JSON.parse(storage.getItem('gladoffice-editor-use')!)).toEqual({
      sheets: { n: 2, at: 20 },
      music: { n: 1, at: 30 },
    })
    // most used first, then the last used
    expect(usedEditors()).toEqual(['sheets', 'music'])
    recordEditorUse('sheets', 40)
    expect(usedEditors()).toEqual(['sheets'])
    // a damaged record is no history
    storage.setItem('gladoffice-editor-use', '{nope')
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
