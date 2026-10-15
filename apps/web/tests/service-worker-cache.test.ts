// SPDX-License-Identifier: Apache-2.0
// The generated service worker (config/service-worker.ts), run against in-memory caches:
// a window still on the previous release loads that release's lazy chunks from the
// cache the new worker kept for it (docs/spec/architecture.md, Service worker); templates
// stay in their unversioned cache (docs/spec/architecture.md, Templates).
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { serviceWorkerSource } from '../config/service-worker'

const SCOPE = 'https://gladoffice.test/'

class MemoryCache {
  entries = new Map<string, Response>()
  async match(request: Request | string) {
    const url = typeof request === 'string' ? request : request.url
    return this.entries.get(url)?.clone()
  }
  async put(request: Request | string, response: Response) {
    this.entries.set(typeof request === 'string' ? request : request.url, response)
  }
  async addAll(urls: string[]) {
    for (const url of urls) this.entries.set(url, new Response(`shell ${url}`))
  }
}

/** a worker of `version` with `caches` already holding what earlier releases stored */
function worker(
  version: string,
  assets: string[],
  stores: Map<string, MemoryCache>,
  templates = '',
) {
  const listeners = new Map<string, (event: unknown) => void>()
  const network = vi.fn(async (request: Request | string) => {
    const url = typeof request === 'string' ? request : request.url
    const response = new Response(`network ${url}`, { status: url.includes('gone') ? 404 : 200 })
    // what a browser reports for a same-origin response
    Object.defineProperty(response, 'type', { value: 'basic' })
    return response
  })
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new MemoryCache())
      return stores.get(name)!
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (request: Request) => {
      for (const store of stores.values()) {
        const hit = await store.match(request)
        if (hit) return hit
      }
      return undefined
    },
  }
  const self = {
    registration: { scope: SCOPE },
    clients: { claim: async () => {}, matchAll: async () => [] },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: () => {},
  }
  runInNewContext(serviceWorkerSource(version, ['index.html'], assets, templates), {
    self,
    caches,
    fetch: network,
    URL,
    Request,
    Response,
  })
  /**
   * what the worker answers for a GET of `path`, or undefined if it lets it through;
   * `settle` also waits for the work it keeps going after answering (cache writes)
   */
  const get = async (path: string, settle = true) => {
    let answer: Promise<Response> | undefined
    let after: Promise<unknown> = Promise.resolve()
    listeners.get('fetch')!({
      request: new Request(new URL(path, SCOPE).href),
      respondWith: (response: Promise<Response>) => (answer = response),
      waitUntil: (work: Promise<unknown>) => (after = work),
    })
    const text = answer && (await (await answer).text())
    if (settle) await after
    return text
  }
  const activate = async () => {
    let done: Promise<unknown> = Promise.resolve()
    listeners.get('activate')!({ waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
  }
  return { get, activate, network }
}

describe('service worker across a release', () => {
  it("serves an older window its release's lazy chunks from the kept cache", async () => {
    const stores = new Map<string, MemoryCache>()
    const old = new MemoryCache()
    await old.put(`${SCOPE}assets/sheets-OLD1.js`, new Response('old sheets chunk'))
    stores.set('gladoffice-assets-v1', old)
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores)
    await next.activate()
    expect(stores.has('gladoffice-assets-v1')).toBe(true)
    // the old window asks for its own chunk: it comes from the kept cache, offline too
    expect(await next.get('assets/sheets-OLD1.js')).toBe('old sheets chunk')
    expect(next.network).not.toHaveBeenCalled()
  })

  it('never stores a chunk of another release, and leaves documents and queries alone', async () => {
    const stores = new Map<string, MemoryCache>()
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores)
    await next.activate()
    // a chunk no cache holds goes to the network and is not kept
    expect(await next.get('assets/other-OLD1.js')).toBe(`network ${SCOPE}assets/other-OLD1.js`)
    expect([...stores.values()].some((s) => s.entries.has(`${SCOPE}assets/other-OLD1.js`))).toBe(
      false,
    )
    // nothing outside the build's assets folder, and no query, is answered from a cache
    expect(await next.get('report.docx')).toBeUndefined()
    expect(await next.get('assets/sheets-OLD1.js?x=1')).toBeUndefined()
  })

  it('keeps same-origin templates in the template cache and serves them offline', async () => {
    const stores = new Map<string, MemoryCache>()
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores, 'templates/')
    await next.activate()
    const url = `${SCOPE}templates/poster-x.json`
    expect(await next.get('templates/poster-x.json')).toBe(`network ${url}`)
    expect(stores.get('gladoffice-templates')?.entries.has(url)).toBe(true)
    expect(stores.get('gladoffice-assets-v2')?.entries.has(url)).toBeFalsy()
    // offline: the cached copy answers
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await next.get('templates/poster-x.json')).toBe(`network ${url}`)
    // a missing template is never kept
    next.network.mockResolvedValue(new Response('', { status: 404 }))
    await next.get('templates/gone.json')
    expect(stores.get('gladoffice-templates')?.entries.has(`${SCOPE}templates/gone.json`)).toBe(
      false,
    )
  })

  it('answers a build file before its cached copy is stored', async () => {
    const stores = new Map<string, MemoryCache>()
    // a cache write that never ends must not hold the answer back
    const stored: string[] = []
    const slow = new MemoryCache()
    slow.put = async (request: Request | string) => {
      stored.push(typeof request === 'string' ? request : request.url)
      await new Promise(() => {})
    }
    stores.set('gladoffice-assets-v2', slow)
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores)
    // a same-origin network answer, which the worker keeps
    next.network.mockImplementationOnce(async () =>
      Object.defineProperty(new Response('network chunk'), 'type', { value: 'basic' }),
    )
    expect(await next.get('assets/sheets-NEW2.js', false)).toBe('network chunk')
    expect(stored).toEqual([`${SCOPE}assets/sheets-NEW2.js`])
  })
})
