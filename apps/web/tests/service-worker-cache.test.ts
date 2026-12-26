// SPDX-License-Identifier: Apache-2.0
// The generated service worker (config/service-worker.ts), run against in-memory caches:
// a window still on the previous release loads that release's lazy chunks from the
// cache the new worker kept for it (docs/spec/architecture.md, Service worker); templates
// and fonts stay in their unversioned caches (docs/spec/architecture.md, Templates and
// Fonts site).
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url))
  }
  async delete(request: Request | string) {
    return this.entries.delete(typeof request === 'string' ? request : request.url)
  }
}

let chromium = true
afterEach(() => {
  chromium = true
})

/** a worker of `version` with `caches` already holding what earlier releases stored */
function worker(
  version: string,
  assets: string[],
  stores: Map<string, MemoryCache>,
  templates = '',
  fonts: string | string[] = '',
  pictures: string[] = [],
  script = 'sw.js',
  onUse: Parameters<typeof serviceWorkerSource>[6] = { converter: [], ocr: '' },
  shell = ['index.html'],
  library = '',
) {
  const listeners = new Map<string, (event: unknown) => void>()
  const network = vi.fn(async (request: Request | string, _init?: RequestInit) => {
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
  /** what the worker posts to its windows */
  const messages: unknown[] = []
  const self = {
    registration: { scope: SCOPE },
    location: { href: new URL(script, SCOPE).href },
    clients: {
      claim: async () => {},
      matchAll: async () => [{ postMessage: (message: unknown) => messages.push(message) }],
    },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: vi.fn(),
  }
  runInNewContext(
    serviceWorkerSource(
      version,
      shell,
      assets,
      templates,
      typeof fonts === 'string' ? [fonts].filter(Boolean) : fonts,
      pictures,
      onUse,
      library,
    ),
    {
      self,
      caches,
      fetch: network,
      URL,
      Headers,
      Request,
      Response,
      navigator: { userAgentData: chromium ? {} : undefined },
    },
  )
  /**
   * what the worker answers for a GET of `path`, or undefined if it lets it through;
   * `settle` also waits for the work it keeps going after answering (cache writes)
   */
  const respond = async (path: string, settle = true, signal?: AbortSignal) => {
    let answer: Promise<Response> | undefined
    let after: Promise<unknown> = Promise.resolve()
    const request = new Request(new URL(path, SCOPE).href)
    // the page's own signal: Node's Request follows one only weakly
    if (signal) Object.defineProperty(request, 'signal', { value: signal })
    listeners.get('fetch')!({
      request,
      respondWith: (response: Promise<Response>) => (answer = response),
      waitUntil: (work: Promise<unknown>) => (after = work),
    })
    // a failed answer (a cancelled request) still waits for the work kept going after it
    const response =
      answer &&
      (await answer.catch(async (error: unknown) => {
        if (settle) await after
        throw error
      }))
    if (settle) await after
    return response
  }
  /** the answer to a page navigation to `path` (a Request cannot be made in navigate mode) */
  const navigate = async (path: string) => {
    let answer: Promise<Response> | undefined
    const url = new URL(path, SCOPE).href
    listeners.get('fetch')!({
      request: { url, method: 'GET', mode: 'navigate', headers: new Headers() },
      respondWith: (response: Promise<Response>) => (answer = response),
      waitUntil: () => {},
    })
    return answer && (await answer)
  }
  const get = async (path: string, settle = true) => (await respond(path, settle))?.text()
  const activate = async () => {
    let done: Promise<unknown> = Promise.resolve()
    listeners.get('activate')!({ waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
  }
  const install = async () => {
    let done: Promise<unknown> = Promise.resolve()
    listeners.get('install')!({ waitUntil: (p: Promise<unknown>) => (done = p) })
    await done
  }
  return { get, respond, navigate, activate, install, network, self, messages }
}

/** a response whose connection drops after its first bytes */
function cutResponse(type: 'basic' | 'cors'): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('the first half'))
      controller.error(new TypeError('network error'))
    },
  })
  return Object.defineProperty(new Response(body), 'type', { value: type })
}

/** a cache that reads the whole body before it stores it, as a browser's does */
function readingCache(): MemoryCache {
  const cache = new MemoryCache()
  cache.put = async (request: Request | string, response: Response) => {
    const bytes = await response.arrayBuffer()
    cache.entries.set(typeof request === 'string' ? request : request.url, new Response(bytes))
  }
  return cache
}

describe('service worker across a release', () => {
  it('redirects /new links to the shell, offline too', async () => {
    const next = worker('v2', [], new Map())
    await next.install()
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    const redirected = async (path: string) => {
      const response = await next.navigate(path)
      expect(response?.status, path).toBe(302)
      return response!.headers.get('Location')
    }
    expect(await redirected('new/doc')).toBe(`${SCOPE}#/new/doc`)
    expect(await redirected('New/XLSX')).toBe(`${SCOPE}#/new/XLSX`)
    expect(await redirected('new')).toBe(SCOPE)
    // a deep link's query goes with it (docs/spec/shell.md, Deep links)
    expect(await redirected('new?template=poster-a&lang=fr')).toBe(
      `${SCOPE}?template=poster-a&lang=fr`,
    )
    expect(await redirected('new/doc?lang=de')).toBe(`${SCOPE}?lang=de#/new/doc`)
    // the shell page itself is still answered from the cache
    expect(await (await next.navigate(''))?.text()).toBe(`shell ${SCOPE}index.html`)
    // other pages and other requests are left alone
    expect(await next.navigate('newsletter')).toBeUndefined()
    expect(await next.get('new/doc')).toBeUndefined()
  })

  it('redirects /convert and /viewers to their hash routes offline, never /convert/ files', async () => {
    // docs/spec/shell.md, Batch convert page
    const next = worker('v2', [], new Map())
    await next.install()
    // the converter's files and other paths are no redirect
    for (const path of ['convert/', 'convert/manifest.json', 'viewers/x'])
      expect((await next.navigate(path))?.status, path).not.toBe(302)
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    for (const [path, location] of [
      ['convert?to=pdf', `${SCOPE}?to=pdf#/convert`],
      ['viewers?lang=fr', `${SCOPE}?lang=fr#/viewers`],
    ]) {
      const response = await next.navigate(path!)
      expect(response?.status, path).toBe(302)
      expect(response!.headers.get('Location')).toBe(location)
    }
  })

  it('leaves the style site, the Help site and the docs to the network', async () => {
    // even a style-site file the build listed (it never should) is not answered
    const next = worker('v2', ['styles/index.html', 'styles/_astro/site.css'], new Map())
    await next.install()
    for (const path of [
      'styles',
      'styles/',
      'styles/index.html',
      'zh/styles/woodcut',
      'styles/_astro/site.css',
      'styles/?era=1920s',
      'help',
      'help/apps/pdf',
      'de/help/formats/docx',
      'docs',
      'docs/cli',
      'zh-TW/docs/mcp',
    ]) {
      expect(await next.navigate(path), path).toBeUndefined()
      expect(await next.respond(path), path).toBeUndefined()
    }
    expect(next.network).not.toHaveBeenCalled()
  })

  it("serves the shell for the app's address with a query, offline too", async () => {
    const next = worker('v2', [], new Map())
    await next.install()
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await (await next.navigate('?template=poster-a&lang=fr'))?.text()).toBe(
      `shell ${SCOPE}index.html`,
    )
    // other addresses with a query are still left to the network
    expect(await next.navigate('about?lang=fr')).toBeUndefined()
    expect(await next.get('?lang=fr')).toBeUndefined()
  })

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

  it('leaves motion clips to the network and keeps posters in the template cache', async () => {
    const stores = new Map<string, MemoryCache>()
    const next = worker('v2', [], stores, 'https://tmpl0.gladoffice.test/')
    await next.activate()
    expect(await next.respond('https://tmpl0.gladoffice.test/motion/video-a.mp4')).toBeUndefined()
    const poster = 'https://tmpl0.gladoffice.test/motion/video-a.webp'
    expect(await next.get(poster)).toBe(`network ${poster}`)
    expect(stores.get('gladoffice-templates')?.entries.has(poster)).toBe(true)
  })

  it('keeps picture-site pictures in the template cache and serves them offline', async () => {
    const stores = new Map<string, MemoryCache>()
    const sites = ['https://img0.gladoffice.test/', 'https://img1.gladoffice.test/']
    const next = worker('v2', [], stores, 'https://tmpl0.gladoffice.test/', 'fonts/', sites)
    await next.activate()
    next.network.mockImplementation(async (request: Request | string) => {
      const url = typeof request === 'string' ? request : request.url
      return Object.defineProperty(new Response(`network ${url}`), 'type', { value: 'cors' })
    })
    const sea = `${sites[0]}sea.webp`
    const dune = `${sites[1]}img1-dune.webp`
    expect(await next.get(sea)).toBe(`network ${sea}`)
    expect(await next.get(dune)).toBe(`network ${dune}`)
    const templateCache = stores.get('gladoffice-templates')
    expect(templateCache?.entries.has(sea)).toBe(true)
    expect(templateCache?.entries.has(dune)).toBe(true)
    // offline, and in a later release: the cached copy answers
    const later = worker('v3', [], stores, 'https://tmpl0.gladoffice.test/', 'fonts/', sites)
    await later.activate()
    later.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await later.get(sea)).toBe(`network ${sea}`)
    // never an opaque answer, nor a failed one
    const fresh = new Map<string, MemoryCache>()
    const other = worker('v2', [], fresh, '', '', sites)
    other.network.mockImplementation(async () =>
      Object.defineProperty(new Response(''), 'type', { value: 'opaque' }),
    )
    await other.get(sea)
    other.network.mockImplementation(async () =>
      Object.defineProperty(new Response('', { status: 404 }), 'type', { value: 'cors' }),
    )
    await other.get(`${sites[0]}gone.webp`)
    expect(fresh.get('gladoffice-templates')?.entries.size ?? 0).toBe(0)
    // another origin is left alone
    expect(await other.get('https://elsewhere.test/sea.webp')).toBeUndefined()
  })

  it("fetches each template, picture and font URL afresh, with no credentials and none of the page's headers", async () => {
    const tmpl = 'https://tmpl0.gladoffice.test/'
    const img = 'https://img0.gladoffice.test/'
    const font = 'https://font0.gladoffice.test/'
    const next = worker('v2', [], new Map(), tmpl, font, [img])
    await next.activate()
    next.network.mockImplementation(async (request: Request | string) => {
      const url = typeof request === 'string' ? request : request.url
      return Object.defineProperty(new Response(`network ${url}`), 'type', { value: 'cors' })
    })
    const urls = [`${tmpl}poster-x.json`, `${img}sea.webp`, `${font}inter/faces.json`]
    for (const url of urls) await next.get(url)
    // the URL string, never the page's Request: a request with the page's headers would need
    // a CORS preflight, which the static file hosts do not answer
    expect(next.network.mock.calls.map(([request]) => request)).toEqual(urls)
    for (const call of next.network.mock.calls as unknown as [string, RequestInit][])
      expect(call[1]).toMatchObject({ mode: 'cors', credentials: 'omit' })
  })

  it('keeps font-site fonts in the font cache and serves them offline', async () => {
    const stores = new Map<string, MemoryCache>()
    const site = 'https://font0.gladoffice.test/'
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores, 'templates/', site)
    await next.activate()
    // a cross-origin answer read with CORS, as the font site sends it
    next.network.mockImplementation(async (request: Request | string) => {
      const url = typeof request === 'string' ? request : request.url
      return Object.defineProperty(new Response(`network ${url}`), 'type', { value: 'cors' })
    })
    const slice = `${site}inter/0123456789abcdef.woff2`
    const faces = `${site}inter/faces.json`
    expect(await next.get(slice)).toBe(`network ${slice}`)
    expect(await next.get(faces)).toBe(`network ${faces}`)
    const fontCache = stores.get('gladoffice-fonts')
    expect(fontCache?.entries.has(slice)).toBe(true)
    expect(fontCache?.entries.has(faces)).toBe(true)
    expect(stores.get('gladoffice-templates')?.entries.has(slice)).toBeFalsy()
    // a WOFF2 file never changes: the cached copy answers without a request
    next.network.mockClear()
    expect(await next.get(slice)).toBe(`network ${slice}`)
    expect(next.network).not.toHaveBeenCalled()
    // the face list comes from the network first, and from the cache offline
    await next.get(faces)
    expect(next.network).toHaveBeenCalledTimes(1)
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await next.get(faces)).toBe(`network ${faces}`)
    // a new release keeps the font cache
    const later = worker('v3', ['assets/sheets-NEW3.js'], stores, 'templates/', site)
    await later.activate()
    later.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await later.get(slice)).toBe(`network ${slice}`)
  })

  it('never keeps an opaque font response', async () => {
    const stores = new Map<string, MemoryCache>()
    const site = 'https://font0.gladoffice.test/'
    const next = worker('v2', [], stores, '', site)
    next.network.mockImplementation(async () =>
      Object.defineProperty(new Response(''), 'type', { value: 'opaque' }),
    )
    await next.get(`${site}inter/0123456789abcdef.woff2`)
    expect(stores.get('gladoffice-fonts')?.entries.size ?? 0).toBe(0)
    // nor a failed one
    next.network.mockImplementation(async () =>
      Object.defineProperty(new Response('', { status: 404 }), 'type', { value: 'cors' }),
    )
    await next.get(`${site}inter/gone.woff2`)
    expect(stores.get('gladoffice-fonts')?.entries.size ?? 0).toBe(0)
  })

  it('keeps every font site in the font cache', async () => {
    // docs/spec/architecture.md, Fonts site: a family on font1 is cached like one on font0
    const stores = new Map<string, MemoryCache>()
    const sites = ['https://font0.gladoffice.test/', 'https://font1.gladoffice.test/']
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores, 'templates/', sites)
    await next.activate()
    next.network.mockImplementation(async (request: Request | string) => {
      const url = typeof request === 'string' ? request : request.url
      return Object.defineProperty(new Response(`network ${url}`), 'type', { value: 'cors' })
    })
    const slice = `${sites[1]}font1-wenkai/0123456789abcdef.woff2`
    expect(await next.get(slice)).toBe(`network ${slice}`)
    expect(stores.get('gladoffice-fonts')?.entries.has(slice)).toBe(true)
  })

  it("keeps the build's own fonts folder in the font cache", async () => {
    const stores = new Map<string, MemoryCache>()
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores, 'templates/', 'fonts/')
    const url = `${SCOPE}fonts/inter/0123456789abcdef.woff2`
    expect(await next.get('fonts/inter/0123456789abcdef.woff2')).toBe(`network ${url}`)
    expect(stores.get('gladoffice-fonts')?.entries.has(url)).toBe(true)
    expect(stores.get('gladoffice-assets-v2')?.entries.has(url)).toBeFalsy()
  })

  it('a response cut mid-body is not stored and raises no cache warning', async () => {
    const stores = new Map<string, MemoryCache>()
    const assets = readingCache()
    const fonts = readingCache()
    stores.set('gladoffice-assets-v2', assets)
    stores.set('gladoffice-fonts', fonts)
    const site = 'https://font0.gladoffice.test/'
    const next = worker('v2', ['assets/sheets-NEW2.js'], stores, '', site)
    for (const [path, type] of [
      ['assets/sheets-NEW2.js', 'basic'],
      [`${site}inter/0123456789abcdef.woff2`, 'cors'],
    ] as const) {
      next.network.mockImplementationOnce(async () => cutResponse(type))
      const answer = await next.respond(path)
      // the page sees the cut too
      await expect(answer!.text()).rejects.toThrow()
    }
    expect(assets.entries.size).toBe(0)
    expect(fonts.entries.size).toBe(0)
    expect(next.messages).toEqual([])
    // Firefox rejects the write with a bare XPCOM error, not a DOMException
    assets.put = async (_request: Request | string, response: Response) => {
      await response.arrayBuffer().catch(() => undefined)
      throw { name: 'NS_ERROR_NET_PARTIAL_TRANSFER', message: '' }
    }
    next.network.mockImplementationOnce(async () => cutResponse('basic'))
    await expect((await next.respond('assets/sheets-NEW2.js'))!.text()).rejects.toThrow()
    expect(assets.entries.size).toBe(0)
    expect(next.messages).toEqual([])
    // a cache that is full still says so
    assets.put = async () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    }
    await next.get('assets/sheets-NEW2.js')
    expect(next.messages).toEqual([{ type: 'OFFLINE_CACHE_UNAVAILABLE' }])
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

  it("a sites-only worker keeps the sites' files and leaves the app's own alone", async () => {
    const stores = new Map<string, MemoryCache>()
    const templates = 'https://tmpl0.gladoffice.test/'
    const fonts = 'https://font0.gladoffice.test/'
    const pictures = ['https://img0.gladoffice.test/']
    const assets = ['assets/sheets-NEW2.js']
    const app = worker('v2', assets, stores, templates, fonts, pictures, 'sw.js?sites')
    // nothing precached, and it takes over at once: no "Update ready" in the app
    await app.install()
    expect(stores.size).toBe(0)
    expect(app.self.skipWaiting).toHaveBeenCalled()
    await app.activate()
    app.network.mockImplementation(async (request: Request | string) => {
      const url = typeof request === 'string' ? request : request.url
      return Object.defineProperty(new Response(`network ${url}`), 'type', { value: 'cors' })
    })
    // the app's own files are left to the app
    expect(await app.get('index.html')).toBeUndefined()
    expect(await app.get('assets/sheets-NEW2.js')).toBeUndefined()
    expect(stores.has('gladoffice-assets-v2')).toBe(false)
    // the sites' files are kept and answer offline
    const template = `${templates}poster-x.json`
    const picture = `${pictures[0]}sea.webp`
    const slice = `${fonts}inter/0123456789abcdef.woff2`
    for (const url of [template, picture, slice]) expect(await app.get(url)).toBe(`network ${url}`)
    app.network.mockRejectedValue(new TypeError('Failed to fetch'))
    for (const url of [template, picture, slice]) expect(await app.get(url)).toBe(`network ${url}`)
    expect(stores.get('gladoffice-templates')?.entries.has(template)).toBe(true)
    expect(stores.get('gladoffice-fonts')?.entries.has(slice)).toBe(true)
    // the browser's worker still precaches and answers the build's files
    const browser = worker('v2', assets, new Map(), templates, fonts, pictures)
    await browser.install()
    expect(browser.self.skipWaiting).not.toHaveBeenCalled()
    expect(await browser.get('assets/sheets-NEW2.js')).toBeDefined()
  })

  it("answers 404 for the host's fallback page in place of a missing chunk, and stores nothing", async () => {
    const stores = new Map<string, MemoryCache>()
    const next = worker('v2', ['index.html', 'assets/present-NEW2.js', 'assets/app.css'], stores)
    await next.activate()
    // the host answers every missing path with its index.html
    next.network.mockImplementation(async () =>
      Object.defineProperty(
        new Response('<!doctype html>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
        'type',
        { value: 'basic' },
      ),
    )
    // a chunk of this release, and one of an older release that no cache holds
    expect((await next.respond('assets/present-NEW2.js'))?.status).toBe(404)
    expect((await next.respond('assets/bundle-OLD1.js'))?.status).toBe(404)
    expect((await next.respond('assets/app.css'))?.status).toBe(404)
    const stored = [...stores.values()].flatMap((store) => [...store.entries.keys()])
    expect(stored.filter((url) => url.includes('/assets/'))).toEqual([])
    // an HTML file itself is still HTML
    expect(await next.get('index.html')).toBe('<!doctype html>')
  })

  it('asks the host again past a 404 the browser kept for a hashed file, of either release', async () => {
    const stores = new Map<string, MemoryCache>()
    const next = worker('v2', ['assets/present-NEW2.js'], stores)
    await next.activate()
    // the browser's cache holds a 404 from before the file came back
    next.network.mockImplementation(async (_request, init?: RequestInit) =>
      Object.defineProperty(
        init?.cache === 'reload' ? new Response('back') : new Response(null, { status: 404 }),
        'type',
        { value: 'basic' },
      ),
    )
    expect(await next.get('assets/present-NEW2.js')).toBe('back')
    expect(await next.get('assets/codec-OLD1.js')).toBe('back')
    expect(next.network).toHaveBeenCalledTimes(4)
    const stored = [...stores.values()].flatMap((store) => [...store.entries.keys()])
    expect(stored.filter((url) => url.includes('/assets/'))).toEqual([
      `${SCOPE}assets/present-NEW2.js`,
    ])
  })
  describe('heavy files on use (docs/spec/architecture.md, Heavy files on use)', () => {
    const writer = 'convert/writer.0123456789ab/'
    const ocr = 'pdf/tessdata/abcdef012345/'
    const cutout = 'cutout/0a1b2c3d4e5f/'
    const ort = 'ort/1a2b3c4d5e6f/'
    const tts = 'tts/2a3b4c5d6e7f/'
    const heavy = (folders: { cutout?: string; ort?: string; tts?: string } = {}) =>
      (['cutout', 'ort', 'tts'] as const).map((path) => ({
        path,
        folder: folders[path] ?? { cutout, ort, tts }[path],
      }))
    const release = (
      version: string,
      stores: Map<string, MemoryCache>,
      onUse: Parameters<typeof serviceWorkerSource>[6] = {
        converter: [writer],
        ocr,
        heavy: heavy(),
      },
    ) =>
      worker(version, ['assets/sheets-NEW2.js'], stores, 'templates/', 'fonts/', [], 'sw.js', onUse)

    it("keeps the converter's pieces on first use and serves them offline without a request", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      expect(stores.has('gladoffice-convert')).toBe(false)
      const piece = `${SCOPE}${writer}wasm.0.aaaaaaaaaaaa.gz`
      expect(await next.get(piece)).toBe(`network ${piece}`)
      expect(stores.get('gladoffice-convert')?.entries.has(piece)).toBe(true)
      expect(stores.get('gladoffice-assets-v2')?.entries.has(piece)).toBeFalsy()
      next.network.mockClear()
      expect(await next.get(piece)).toBe(`network ${piece}`)
      expect(next.network).not.toHaveBeenCalled()
      // a new release keeps it, offline too
      const later = release('v3', stores)
      await later.activate()
      later.network.mockRejectedValue(new TypeError('Failed to fetch'))
      expect(await later.get(piece)).toBe(`network ${piece}`)
    })

    it("serves the converter's other files from the network first and from the cache offline", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      for (const path of [
        'convert/manifest.json',
        `${writer}runner.html`,
        `${writer}runner.js`,
        `${writer}parts.json`,
      ])
        expect(await next.get(path)).toBe(`network ${SCOPE}${path}`)
      next.network.mockClear()
      await next.get(`${writer}runner.js`)
      expect(next.network).toHaveBeenCalledTimes(1)
      next.network.mockRejectedValue(new TypeError('Failed to fetch'))
      expect(await next.get('convert/manifest.json')).toBe(`network ${SCOPE}convert/manifest.json`)
      expect(await next.get(`${writer}parts.json`)).toBe(`network ${SCOPE}${writer}parts.json`)
      // a file never fetched is not there offline
      await expect(next.get(`${writer}soffice.js`)).rejects.toThrow('Failed to fetch')
    })

    it("leaves the Help site's conversion pages and paths beside the converter to the network", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      // the bare /convert is the app's Batch convert page now (shell.md, Batch convert page)
      for (const path of [
        'help/conversions',
        'convert/docx-to-pdf',
        'convert/7z-to-zip',
        'de/convert/a-to-b',
      ]) {
        expect(await next.navigate(path), path).toBeUndefined()
        expect(await next.respond(path), path).toBeUndefined()
      }
      expect(next.network).not.toHaveBeenCalled()
      expect(stores.has('gladoffice-convert')).toBe(false)
      // the converter's own files are still kept
      expect(await next.get(`${writer}runner.html`)).toBe(`network ${SCOPE}${writer}runner.html`)
      expect(stores.get('gladoffice-convert')?.entries.size).toBe(1)
    })

    it("keeps OCR language files across releases and drops another release's OCR folder and converter modules", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      const eng = `${SCOPE}${ocr}eng.traineddata.gz`
      expect(await next.get(`${ocr}eng.traineddata.gz`)).toBe(`network ${eng}`)
      await next.get(`${writer}wasm.0.aaaaaaaaaaaa.gz`)
      next.network.mockImplementationOnce(async () =>
        Object.defineProperty(new Response(JSON.stringify({ modules: { writer } })), 'type', {
          value: 'basic',
        }),
      )
      await next.get('convert/manifest.json')
      expect(stores.get('gladoffice-ocr')?.entries.has(eng)).toBe(true)
      next.network.mockClear()
      expect(await next.get(`${ocr}eng.traineddata.gz`)).toBe(`network ${eng}`)
      expect(next.network).not.toHaveBeenCalled()
      // the same files in a new release stay
      await release('v3', stores).activate()
      expect(stores.get('gladoffice-ocr')?.entries.has(eng)).toBe(true)
      expect(stores.get('gladoffice-convert')?.entries.size).toBe(2)
      // a new converter package and new OCR data: the old files go, and so does the
      // module list naming them, so offline the converter is not offered without its files
      await release('v4', stores, {
        converter: ['convert/writer.ba9876543210/'],
        ocr: 'pdf/tessdata/fedcba987654/',
      }).activate()
      expect(stores.get('gladoffice-ocr')?.entries.size).toBe(0)
      expect(stores.get('gladoffice-convert')?.entries.size).toBe(0)
    })

    it("keeps Remove Background's files across releases and drops another release's folder", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      const model = `${SCOPE}${cutout}u2netp_fp16.onnx`
      expect(await next.get(`${cutout}u2netp_fp16.onnx`)).toBe(`network ${model}`)
      expect(stores.get('gladoffice-cutout')?.entries.has(model)).toBe(true)
      // stored once: offline it answers without a request
      next.network.mockClear()
      expect(await next.get(`${cutout}u2netp_fp16.onnx`)).toBe(`network ${model}`)
      expect(next.network).not.toHaveBeenCalled()
      // the same files in a new release stay; a new folder drops the old one
      await release('v3', stores).activate()
      expect(stores.get('gladoffice-cutout')?.entries.has(model)).toBe(true)
      await release('v4', stores, {
        converter: [writer],
        ocr,
        heavy: heavy({ cutout: 'cutout/ffffffffffff/' }),
      }).activate()
      expect(stores.get('gladoffice-cutout')?.entries.size).toBe(0)
    })

    it("keeps speech files across releases and drops another release's folder", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      const model = `${SCOPE}${tts}model.onnx.0.gz`
      const runtime = `${SCOPE}${ort}ort.wasm.min.mjs`
      expect(await next.get(`${tts}model.onnx.0.gz`)).toBe(`network ${model}`)
      expect(await next.get(`${ort}ort.wasm.min.mjs`)).toBe(`network ${runtime}`)
      expect(stores.get('gladoffice-tts')?.entries.has(model)).toBe(true)
      // the one runtime has a cache of its own, shared with Remove Background
      expect(stores.get('gladoffice-ort')?.entries.has(runtime)).toBe(true)
      next.network.mockClear()
      expect(await next.get(`${tts}model.onnx.0.gz`)).toBe(`network ${model}`)
      expect(next.network).not.toHaveBeenCalled()
      await release('v3', stores).activate()
      expect(stores.get('gladoffice-tts')?.entries.has(model)).toBe(true)
      // a new speech folder drops the old one; the runtime stays while it is the same
      await release('v4', stores, {
        converter: [writer],
        ocr,
        heavy: heavy({ tts: 'tts/ffffffffffff/' }),
      }).activate()
      expect(stores.get('gladoffice-tts')?.entries.size).toBe(0)
      expect(stores.get('gladoffice-ort')?.entries.has(runtime)).toBe(true)
      // a build that ships no speech files keeps none
      await next.get(`tts/ffffffffffff/model.onnx.0.gz`)
      await release('v5', stores, {
        converter: [writer],
        ocr,
        heavy: heavy({ tts: '' }),
      }).activate()
      expect(stores.get('gladoffice-tts')?.entries.size).toBe(0)
    })

    it('stores nothing of a speech file whose request the page cancelled', async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      stores.set('gladoffice-tts', readingCache())
      // the host sends half the piece, then the rest once the test lets it
      let rest = () => {}
      next.network.mockImplementationOnce(async (_request, init?: RequestInit) => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('the first half'))
            init?.signal?.addEventListener('abort', () => controller.error(init.signal!.reason))
            rest = () => {
              if (init?.signal?.aborted) return
              controller.enqueue(new TextEncoder().encode(' and the rest'))
              controller.close()
            }
          },
        })
        return Object.defineProperty(new Response(body), 'type', { value: 'basic' })
      })
      const cancel = new AbortController()
      const piece = `${SCOPE}${tts}model.onnx.0.gz`
      const answer = next.respond(piece, true, cancel.signal)
      await vi.waitFor(() => expect(next.network).toHaveBeenCalledOnce())
      // Cancel: the page's request is aborted, and the worker's own request with it
      cancel.abort(new DOMException('Cancelled', 'AbortError'))
      rest()
      await answer.catch(() => undefined)
      expect(stores.get('gladoffice-tts')?.entries.size).toBe(0)
      expect(next.messages).toEqual([])
    })

    it('a cancelled download drops a piece whose cache write was still pending', async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      // a cache that commits each write only when the test lets it
      const cache = new MemoryCache()
      let commit = () => {}
      const committed = new Promise<void>((resolve) => (commit = resolve))
      cache.put = async (request: Request | string, response: Response) => {
        const bytes = await response.arrayBuffer()
        await committed
        cache.entries.set(typeof request === 'string' ? request : request.url, new Response(bytes))
      }
      stores.set('gladoffice-tts', cache)
      // the first piece arrives whole; the second hangs until Cancel aborts it
      next.network.mockImplementationOnce(async (request) =>
        Object.defineProperty(new Response(`network ${String(request)}`), 'type', {
          value: 'basic',
        }),
      )
      next.network.mockImplementationOnce(
        (_request, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) =>
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
          ),
      )
      const cancel = new AbortController()
      // each answer below waits for the worker's work after it (its cache write) too
      const first = next.respond(`${tts}model.onnx.0.gz`, true, cancel.signal)
      await vi.waitFor(() => expect(next.network).toHaveBeenCalledOnce())
      // the cancelled piece fails: handled at once, before the waits below
      const second = next
        .respond(`${tts}model.onnx.1.gz`, true, cancel.signal)
        .catch(() => undefined)
      await vi.waitFor(() => expect(next.network).toHaveBeenCalledTimes(2))
      cancel.abort(new DOMException('Cancelled', 'AbortError'))
      // the page forgets what is stored of the folder (nothing yet), then the first write lands
      await new Promise((resolve) => setTimeout(resolve, 0))
      commit()
      expect(await (await first)?.text()).toBe(`network ${SCOPE}${tts}model.onnx.0.gz`)
      await second
      expect(cache.entries.size).toBe(0)
      // Retry is a download of its own: what it stores stays
      await next.get(`${tts}model.onnx.0.gz`)
      expect(cache.entries.size).toBe(1)
    })

    it("answers the converter's other files from the cache when the host answers with an error", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      await next.get('convert/manifest.json')
      next.network.mockImplementation(async () => new Response('down', { status: 503 }))
      expect(await next.get('convert/manifest.json')).toBe(`network ${SCOPE}convert/manifest.json`)
      // nothing cached: the host's own answer
      expect((await next.respond(`${writer}runner.js`))?.status).toBe(503)
    })

    it("never caches the host's fallback page in place of the converter frame", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      const html = (body: string) => async () =>
        Object.defineProperty(
          new Response(body, { headers: { 'Content-Type': 'text/html' } }),
          'type',
          { value: 'basic' },
        )
      const frame =
        '<!doctype html><title>GladOffice converter</title><script src="runner.js"></script>'
      next.network.mockImplementation(html(frame))
      expect(await next.get(`${writer}runner.html`)).toBe(frame)
      // the module is gone from the host: its fallback page answers with 200
      next.network.mockImplementation(html('<!doctype html><title>GladOffice</title>'))
      expect(await next.get(`${writer}runner.html`)).toBe(frame)
      expect(
        await stores
          .get('gladoffice-convert')!
          .match(`${SCOPE}${writer}runner.html`)
          ?.then((r) => r?.text()),
      ).toBe(frame)
      const other = 'convert/calc.0123456789ab/'
      expect((await next.respond(`${other}runner.html`))?.status).toBe(404)
    })

    it("never caches the host's fallback page in place of a converter piece", async () => {
      const stores = new Map<string, MemoryCache>()
      const next = release('v2', stores)
      await next.activate()
      next.network.mockImplementation(async () =>
        Object.defineProperty(
          new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }),
          'type',
          { value: 'basic' },
        ),
      )
      expect((await next.respond(`${writer}wasm.0.aaaaaaaaaaaa.gz`))?.status).toBe(404)
      expect((await next.respond(`${ocr}eng.traineddata.gz`))?.status).toBe(404)
      expect(stores.get('gladoffice-convert')?.entries.size ?? 0).toBe(0)
      expect(stores.get('gladoffice-ocr')?.entries.size ?? 0).toBe(0)
    })
  })
})

/** `response` as the browser reports one that went through a redirect */
const redirected = (response: Response) =>
  Object.defineProperty(response, 'redirected', { value: true })

/**
 * A cache that keeps whether each stored response went through a redirect, as a browser's
 * does; `addAll` follows the host's redirect for every page, as Cloudflare's html_handling
 * sends /index.html to / and /editor.html to /editor.
 */
function redirectingCache(): MemoryCache {
  const cache = new MemoryCache()
  const through = new Set<string>()
  const urlOf = (request: Request | string) => (typeof request === 'string' ? request : request.url)
  cache.addAll = async (urls: string[]) => {
    for (const url of urls) {
      cache.entries.set(url, new Response(`shell ${url}`))
      if (url.endsWith('.html')) through.add(url)
    }
  }
  cache.put = async (request: Request | string, response: Response) => {
    if (response.redirected) through.add(urlOf(request))
    else through.delete(urlOf(request))
    cache.entries.set(urlOf(request), response)
  }
  cache.match = async (request: Request | string) => {
    const hit = cache.entries.get(urlOf(request))?.clone()
    return hit && through.has(urlOf(request)) ? redirected(hit) : hit
  }
  return cache
}

describe('releases and the host (docs/spec/architecture.md, Service worker)', () => {
  it("stores the shell pages without the host's redirect, so a page load can use them", async () => {
    // a navigation refuses a response that went through a redirect
    const stores = new Map([['gladoffice-shell-v2', redirectingCache()]])
    const next = worker('v2', [], stores, '', '', [], 'sw.js', undefined, [
      'index.html',
      'editor.html',
    ])
    await next.install()
    for (const [path, page] of [
      ['', 'index.html'],
      ['editor.html', 'editor.html'],
    ]) {
      const answer = await next.navigate(path!)
      expect(answer?.redirected, path).toBe(false)
      expect(await answer?.text()).toBe(`shell ${SCOPE}${page}`)
    }
  })

  it("answers and keeps the converter frame without the host's redirect", async () => {
    const stores = new Map<string, MemoryCache>()
    const frame = `${SCOPE}convert/writer.0123456789ab/runner.html`
    const next = worker('v2', [], stores, '', '', [], 'sw.js', {
      converter: ['convert/writer.0123456789ab/'],
      ocr: '',
    })
    await next.activate()
    next.network.mockImplementation(async () =>
      redirected(
        Object.defineProperty(
          new Response('<script src="runner.js"></script>', {
            headers: { 'Content-Type': 'text/html' },
          }),
          'type',
          { value: 'basic' },
        ),
      ),
    )
    const answer = await next.respond(frame)
    expect(answer?.redirected).toBe(false)
    expect(await answer?.text()).toBe('<script src="runner.js"></script>')
    expect(stores.get('gladoffice-convert')?.entries.get(frame)?.redirected).toBe(false)
  })

  it('a failed install leaves no cache of its release behind', async () => {
    const stores = new Map<string, MemoryCache>()
    const shell = new MemoryCache()
    shell.addAll = async () => {
      throw new TypeError('Failed to fetch')
    }
    stores.set('gladoffice-shell-v2', shell)
    const next = worker('v2', [], stores)
    await expect(next.install()).rejects.toThrow()
    expect(stores.has('gladoffice-shell-v2')).toBe(false)
  })

  it('activation keeps the release that was active, not one whose install failed or was superseded', async () => {
    const stores = new Map<string, MemoryCache>()
    const first = worker('v1', [], stores)
    await first.install()
    await first.activate()
    await stores
      .get('gladoffice-shell-v1')!
      .put(`${SCOPE}assets/sheets-OLD1.js`, new Response('old sheets chunk'))
    // v2 installed after v1 and never took over: newer caches, but no window runs it
    stores.set('gladoffice-shell-v2', new MemoryCache())
    stores.set('gladoffice-assets-v2', new MemoryCache())
    const next = worker('v3', [], stores)
    await next.install()
    await next.activate()
    expect(stores.has('gladoffice-shell-v1')).toBe(true)
    expect(stores.has('gladoffice-shell-v2')).toBe(false)
    expect(stores.has('gladoffice-assets-v2')).toBe(false)
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await next.get('assets/sheets-OLD1.js')).toBe('old sheets chunk')
    // the release after keeps v3 and lets v1 go
    await worker('v4', [], stores).activate()
    expect(stores.has('gladoffice-shell-v3')).toBe(true)
    expect(stores.has('gladoffice-shell-v1')).toBe(false)
  })

  it('serves a chunk this release shares with the previous one from the kept cache, offline too', async () => {
    // the page counts it as held (prefetch.ts held), so it is never fetched for this release
    const stores = new Map<string, MemoryCache>()
    const old = new MemoryCache()
    await old.put(`${SCOPE}assets/shared-AAAA.js`, new Response('kept chunk'))
    stores.set('gladoffice-assets-v1', old)
    const next = worker('v2', ['assets/shared-AAAA.js'], stores)
    await next.activate()
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await next.get('assets/shared-AAAA.js')).toBe('kept chunk')
    // copied into this release's cache, so it outlives the previous release
    expect(stores.get('gladoffice-assets-v2')?.entries.has(`${SCOPE}assets/shared-AAAA.js`)).toBe(
      true,
    )
  })

  it("an activation copies the shared files of a release it drops into this release's cache", async () => {
    // v1 stored the chunk; v2 shares it but its page counted it as held and never asked
    const stores = new Map<string, MemoryCache>()
    const v1 = new MemoryCache()
    await v1.put(`${SCOPE}assets/shared-AAAA.js`, new Response('kept chunk'))
    await v1.put(`${SCOPE}assets/gone-BBBB.js`, new Response('v1 only'))
    await v1.put(`${SCOPE}index.html`, new Response('v1 shell'))
    await v1.put(`${SCOPE}assets/index-CCCC.js`, new Response('shell chunk'))
    stores.set('gladoffice-assets-v1', v1)
    const assets = ['assets/shared-AAAA.js', 'assets/index-CCCC.js', 'index.html']
    await worker('v2', assets, stores).activate()
    // v3's install precached its shell chunk
    const shell = new MemoryCache()
    await shell.put(`${SCOPE}assets/index-CCCC.js`, new Response('shell chunk'))
    stores.set('gladoffice-shell-v3', shell)
    const v3 = worker('v3', assets, stores)
    await v3.activate()
    expect(stores.has('gladoffice-assets-v1')).toBe(false)
    const own = stores.get('gladoffice-assets-v3')!
    expect(own.entries.has(`${SCOPE}assets/shared-AAAA.js`)).toBe(true)
    // only the build's hashed files this release uses: never another release's shell page
    expect(own.entries.has(`${SCOPE}assets/gone-BBBB.js`)).toBe(false)
    expect(own.entries.has(`${SCOPE}index.html`)).toBe(false)
    // one this release's shell cache holds already is not stored twice
    expect(own.entries.has(`${SCOPE}assets/index-CCCC.js`)).toBe(false)
    v3.network.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await v3.get('assets/shared-AAAA.js')).toBe('kept chunk')
  })

  it('every cached answer is whole, and one that cannot be read is asked of the network', async () => {
    const [tmpl, font] = ['https://tmpl0.gladoffice.test/', 'https://font0.gladoffice.test/']
    const onUse = {
      converter: ['convert/writer.aa/'],
      ocr: 'pdf/tessdata/aa/',
      heavy: [{ path: 'cutout', folder: 'cutout/aa/' }],
    }
    const assets = ['assets/index-NEW2.js', 'assets/docs-NEW2.js', 'assets/shared-AAAA.js']
    /** the answer to `path` when only `store` holds it, and how often its bytes were read */
    const ask = async (store: string, path: string, page: boolean, cut: boolean) => {
      const cache = new MemoryCache()
      const held = new URL(path.split('?')[0] || 'index.html', SCOPE).href
      const read = vi.fn()
      cache.match = async (request) => {
        const url = typeof request === 'string' ? request : request.url
        if (url !== held) return MemoryCache.prototype.match.call(cache, request)
        const type = held.startsWith(SCOPE) ? 'basic' : 'cors'
        const kept = cut
          ? cutResponse(type)
          : new Response('kept', { status: 203, headers: { 'Content-Type': 'text/x-kept' } })
        Object.defineProperty(kept, 'type', { value: type })
        return Object.assign(kept, { blob: () => (read(), Response.prototype.blob.call(kept)) })
      }
      await cache.put(`${SCOPE}assets/index-OLD1.js`, new Response('old shell'))
      const stores = new Map([[`gladoffice-${store}`, cache]])
      const next = worker('v2', assets, stores, tmpl, font, [], 'sw.js', onUse)
      if (!cut) next.network.mockRejectedValue(new TypeError('Failed to fetch'))
      const answer = await (page ? next.navigate(path) : next.respond(path))
      return { answer: answer!, read }
    }
    for (const [store, path, page = false] of [
      ['shell-v2', '', true],
      ['shell-v2', 'editor.html', true],
      ['shell-v1', 'editor.html?shell=%2Fassets%2Findex-OLD1.js', true],
      ['shell-v2', 'assets/index-NEW2.js'],
      ['assets-v2', 'assets/docs-NEW2.js'],
      // the previous release's own file, and one both releases share
      ['assets-v1', 'assets/docs-OLD1.js'],
      ['assets-v1', 'assets/shared-AAAA.js'],
      ['templates', `${tmpl}template/a.json`],
      ['fonts', `${font}a/1.woff2`],
      ['fonts', `${font}a/font.css`],
      ['convert', 'convert/writer.aa/wasm.0.gz'],
      ['ocr', 'pdf/tessdata/aa/eng.gz'],
      ['cutout', 'cutout/aa/model.onnx'],
    ] as [string, string, boolean?][]) {
      const { answer, read } = await ask(store, path, page, false)
      expect(read, path).toHaveBeenCalledOnce()
      expect(await answer.text(), path).toBe('kept')
      expect(answer.status, path).toBe(203)
      expect(answer.headers.get('Content-Type'), path).toBe('text/x-kept')
      // so that an <img> of another site's picture passes the page's embedder policy
      expect(answer.headers.get('Cross-Origin-Resource-Policy'), path).toBe(
        path.startsWith('https:') ? 'cross-origin' : null,
      )
      const lost = await ask(store, path, page, true)
      expect(await lost.answer.text(), `${path}, unreadable`).toMatch(/^network /)
    }
  })

  it('a cached answer without a body, or an opaque one, or outside Chromium, passes as it is', async () => {
    for (const [kept, inChromium] of [
      [new Response(null, { status: 204 }), true],
      [Response.error(), true],
      [new Response('kept'), false],
    ] as const) {
      chromium = inChromium
      const store = new MemoryCache()
      const next = worker('v2', ['assets/a.js'], new Map([['gladoffice-assets-v2', store]]))
      store.match = async () => kept
      expect(await next.respond('assets/a.js')).toBe(kept)
    }
  })

  it('a window of the previous release opens the editor of its own release', async () => {
    const stores = new Map<string, MemoryCache>()
    const old = new MemoryCache()
    await old.put(`${SCOPE}assets/index-OLD1.js`, new Response('old shell'))
    await old.put(`${SCOPE}editor.html`, new Response('old editor'))
    stores.set('gladoffice-shell-v1', old)
    const next = worker('v2', [], stores, '', '', [], 'sw.js', undefined, [
      'index.html',
      'editor.html',
      'assets/index-NEW2.js',
    ])
    await next.install()
    await next.activate()
    next.network.mockRejectedValue(new TypeError('Failed to fetch'))
    const editor = async (path: string) => (await next.navigate(path))?.text()
    expect(await editor('editor.html?shell=%2Fassets%2Findex-OLD1.js')).toBe('old editor')
    expect(await editor('editor.html?shell=%2Fassets%2Findex-NEW2.js')).toBe(
      `shell ${SCOPE}editor.html`,
    )
    // a shell no cache knows, or none named: this release's editor
    expect(await editor('editor.html?shell=%2Fassets%2Findex-GONE.js')).toBe(
      `shell ${SCOPE}editor.html`,
    )
    expect(await editor('editor.html')).toBe(`shell ${SCOPE}editor.html`)
  })

  it("drops another release's picture index from the template cache", async () => {
    const site = 'https://tmpl0.gladoffice.test/'
    const stores = new Map<string, MemoryCache>()
    const templates = new MemoryCache()
    for (const file of [
      'library/index.json',
      'library/1111/index.json',
      'library/2222/index.json',
      'template/a1.json',
    ])
      await templates.put(`${site}${file}`, new Response(file))
    stores.set('gladoffice-templates', templates)
    const next = worker(
      'v2',
      [],
      stores,
      site,
      '',
      [],
      'sw.js',
      undefined,
      undefined,
      'library/2222/',
    )
    await next.activate()
    // the unversioned head stays: it names the folder a page reads
    expect([...templates.entries.keys()].sort()).toEqual([
      `${site}library/2222/index.json`,
      `${site}library/index.json`,
      `${site}template/a1.json`,
    ])
  })
})
