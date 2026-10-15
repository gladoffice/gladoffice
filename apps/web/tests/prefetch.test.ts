// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'

const base = 'https://gladoffice.test/'

function installBrowser(
  editors: Record<string, string[]> = { code: ['assets/code-a.js'] },
  opening?: Record<string, string[]>,
  sizes?: Record<string, number>,
  body: (url: string) => BodyInit = () => 'abcd',
) {
  const fetched: string[] = []
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', new URL(base))
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback())
  vi.stubGlobal('document', { baseURI: base })
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const url = String(input)
    if (url.endsWith('editor-preload.json'))
      return new Response(JSON.stringify({ editors, opening, sizes }))
    fetched.push(url)
    return new Response(body(url))
  })
  return { fetched }
}

async function prefetchMarkdown() {
  vi.useFakeTimers()
  const { prefetchEditor, startIdlePrefetch } = await import('../src/prefetch')
  void prefetchEditor('code', true)
  startIdlePrefetch()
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
    )
    // the idle prefetch waits on a timer; response bodies are read without one
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { downloadEditor, prefetchEditor, startIdlePrefetch } = await import('../src/prefetch')
    void prefetchEditor('code', true)
    startIdlePrefetch()
    const shares: number[] = []
    await downloadEditor('code', (share) => shares.push(share))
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
    startIdlePrefetch()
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
    startIdlePrefetch()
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
    startIdlePrefetch()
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
    await prefetchEditor('sheets', true)
    // compiled once downloaded
    await vi.waitFor(() => expect(workers).toHaveLength(2))
    expect(workers[1]!.posted).toEqual([`${base}assets/c.wasm`])
    // a worker that crashes before answering is closed too
    workers[1]!.onerror?.()
    expect(workers[1]!.terminate).toHaveBeenCalledOnce()
  })
})
