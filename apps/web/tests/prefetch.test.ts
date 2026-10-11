// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'

const base = 'https://gladoffice.test/'

function installBrowser(
  supportsPrefetch: boolean,
  editors: Record<string, string[]> = { code: ['assets/code-a.js'] },
) {
  const appended: { rel: string; href: string }[] = []
  const fetched: string[] = []
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('location', new URL(base))
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => callback())
  vi.stubGlobal('document', {
    baseURI: base,
    head: { append: (link: { rel: string; href: string }) => appended.push(link) },
    createElement: () => ({
      rel: '',
      href: '',
      crossOrigin: '',
      relList: { supports: (token: string) => token === 'prefetch' && supportsPrefetch },
      setAttribute() {},
    }),
  })
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const url = String(input)
    if (url.endsWith('editor-preload.json')) return new Response(JSON.stringify({ editors }))
    fetched.push(url)
    return new Response('')
  })
  return { appended, fetched }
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
  it('uses <link rel=prefetch> where the browser supports it', async () => {
    const browser = installBrowser(true)
    await prefetchMarkdown()
    await vi.waitFor(() =>
      expect(browser.appended.map((link) => link.href)).toEqual([`${base}assets/code-a.js`]),
    )
    expect(browser.fetched).toEqual([])
  })

  it('falls back to a same-origin fetch where rel=prefetch is unsupported (Safari)', async () => {
    const browser = installBrowser(false)
    await prefetchMarkdown()
    await vi.waitFor(() => expect(browser.fetched).toEqual([`${base}assets/code-a.js`]))
    expect(browser.appended).toEqual([])
  })

  it('closes the WASM compile worker once every compile it was given has finished', async () => {
    installBrowser(true, {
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
    expect(workers).toHaveLength(2)
    expect(workers[1]!.posted).toEqual([`${base}assets/c.wasm`])
    // a worker that crashes before answering is closed too
    workers[1]!.onerror?.()
    expect(workers[1]!.terminate).toHaveBeenCalledOnce()
  })
})
