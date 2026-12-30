// SPDX-License-Identifier: Apache-2.0
// The host for bad-network tests (docs/spec/quality.md, Bad networks). It serves a web
// build as the static host does, with the headers of each site's `_headers`: the main
// site, and the template, picture and font sites on the ports the build was made for.
// A test can make chosen files trickle in, cut every open response mid-body, and refuse
// connections until the network is back. Unlike the browser's own network emulation, it
// slows and cuts the service worker's requests too, in every engine.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { extname, join, resolve, sep } from 'node:path'
import { headersForPath, parseStaticHeaders } from '../../apps/web/config/static-headers'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.gz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8',
}

export interface SiteRoot {
  /** the directory served */
  root: string
  /** the site's origin, as the build names it */
  origin: string
  /** the main site answers a path without an extension with its index.html */
  main?: boolean
}

interface Slow {
  test: (url: URL) => boolean
  /** bytes per second */
  rate: number
}

export class TestNetwork {
  private servers: Server[] = []
  /** each open connection, with the origin of the site it reached */
  private sockets = new Map<Socket, string>()
  private sending = new Map<ServerResponse, URL>()
  /** bytes sent so far of each URL, across requests */
  readonly sent = new Map<string, number>()
  /** files whose bodies trickle in */
  slow: Slow[] = []
  /** responses that send headers and then stay open without body bytes */
  stall: ((url: URL) => boolean)[] = []
  /** files not delivered until `release`, as on a slow line, however fast the machine is */
  hold: ((url: URL) => boolean)[] = []
  private held: { url: URL; send: () => void }[] = []
  /** the origins whose connections are refused at once; every site while `down` */
  private downSites = new Set<string>()
  private downFiles: ((url: URL) => boolean)[] = []
  down = false

  constructor(readonly sites: SiteRoot[]) {}

  async start(): Promise<void> {
    for (const site of this.sites) {
      const rules = existsSync(join(site.root, '_headers'))
        ? parseStaticHeaders(readFileSync(join(site.root, '_headers'), 'utf8'))
        : []
      const server = createServer((request, response) => {
        const url = new URL(request.url ?? '/', site.origin)
        if (this.downFiles.some((test) => test(url))) return void response.destroy()
        this.serve(site, rules, url, request.method === 'HEAD', response)
      })
      const origin = new URL(site.origin).origin
      server.on('connection', (socket) => {
        if (this.down || this.downSites.has(origin)) return void socket.destroy()
        this.sockets.set(socket, origin)
        socket.on('close', () => this.sockets.delete(socket))
      })
      const { hostname, port } = new URL(site.origin)
      await new Promise<void>((done) => server.listen(Number(port), hostname, done))
      this.servers.push(server)
    }
  }

  async stop(): Promise<void> {
    this.cut()
    await Promise.all(this.servers.map((server) => new Promise((done) => server.close(done))))
    this.servers = []
  }

  /** Drop the connections to `origins` (every site without), mid-body for the responses still being sent. */
  cut(origins?: string[]): void {
    const hit = (origin: string) => !origins || origins.some((o) => new URL(o).origin === origin)
    for (const [socket, origin] of this.sockets)
      if (hit(origin)) {
        socket.destroy()
        this.sockets.delete(socket)
      }
    for (const [response, url] of this.sending) if (hit(url.origin)) this.sending.delete(response)
  }

  /** The connection to `origins` (every site without) drops and stays down until `up()`. */
  goDown(origins?: string[]): void {
    if (origins) for (const origin of origins) this.downSites.add(new URL(origin).origin)
    else this.down = true
    this.cut(origins)
  }

  /** Interrupt and refuse matching files while other requests remain available. */
  goDownFiles(test: (url: URL) => boolean): void {
    this.downFiles.push(test)
    for (const [response, url] of this.sending) {
      if (!test(url)) continue
      response.destroy()
      this.sending.delete(response)
    }
  }

  up(): void {
    this.down = false
    this.downSites.clear()
    this.downFiles = []
    this.slow = []
    this.stall = []
    this.release()
  }

  /** Deliver the held files matching `test` (all without), and hold them no more. */
  release(test?: (url: URL) => boolean): void {
    this.hold = test ? this.hold.filter((one) => one !== test) : []
    const [ready, still] = [true, false].map((now) =>
      this.held.filter(({ url }) => (!test || test(url)) === now),
    )
    this.held = still!
    for (const { send } of ready!) send()
  }

  /** Whether a response matching `test` is being sent and has sent at least `bytes`. */
  sendingNow(test: (url: URL) => boolean, bytes = 1): boolean {
    return [...this.sending.values()].some(
      (url) => test(url) && (this.sent.get(url.href) ?? 0) >= bytes,
    )
  }

  /** The size of the file a site serves at `href`, or -1 when no site serves it. */
  size(href: string): number {
    const url = new URL(href)
    const site = this.sites.find((one) => new URL(one.origin).origin === url.origin)
    const base = site && new URL(site.origin).pathname
    if (!site || !url.pathname.startsWith(base!)) return -1
    const path = `/${url.pathname.slice(base!.length)}`
    return this.file(site.root, path.endsWith('/') ? `${path}index.html` : path)?.length ?? -1
  }

  private serve(
    site: SiteRoot,
    rules: ReturnType<typeof parseStaticHeaders>,
    url: URL,
    head: boolean,
    response: ServerResponse,
  ): void {
    const pathname = decodeURIComponent(url.pathname)
    let path = pathname.endsWith('/') ? `${pathname}index.html` : pathname
    let file = this.file(site.root, path)
    // the host's single-page fallback, for a path that names no file
    if (!file && site.main && !extname(path)) file = this.file(site.root, (path = '/index.html'))
    for (const [name, value] of Object.entries(headersForPath(rules, pathname)))
      response.setHeader(name, value)
    if (!file) return void response.writeHead(404).end()
    response.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream')
    response.setHeader('Content-Length', file.length)
    response.writeHead(200)
    if (head) return void response.end()
    if (this.stall.some((test) => test(url))) {
      this.sending.set(response, url)
      response.flushHeaders()
      response.on('close', () => this.sending.delete(response))
      return
    }
    if (this.hold.some((test) => test(url))) {
      this.sending.set(response, url)
      response.on('close', () => this.sending.delete(response))
      this.held.push({
        url,
        send: () => void (this.sending.delete(response) && response.end(file)),
      })
      return
    }
    const slow = this.slow.find((rule) => rule.test(url))
    if (!slow) return void response.end(file)
    // a trickle: a tenth of the rate every 100 ms, until done or cut
    this.sending.set(response, url)
    const step = Math.max(1, Math.round(slow.rate / 10))
    let offset = 0
    const timer = setInterval(() => {
      if (!this.sending.has(response) || response.destroyed) {
        clearInterval(timer)
        return
      }
      const chunk = file!.subarray(offset, offset + step)
      offset += chunk.length
      this.sent.set(url.href, (this.sent.get(url.href) ?? 0) + chunk.length)
      if (offset >= file!.length) {
        clearInterval(timer)
        this.sending.delete(response)
        response.end(chunk)
      } else response.write(chunk)
    }, 100)
    response.on('close', () => {
      clearInterval(timer)
      this.sending.delete(response)
    })
  }

  private file(root: string, pathname: string): Buffer | undefined {
    const path = resolve(root, `.${pathname}`)
    if (!path.startsWith(root + sep)) return undefined
    try {
      return statSync(path).isFile() ? readFileSync(path) : undefined
    } catch {
      return undefined
    }
  }
}
