// SPDX-License-Identifier: Apache-2.0
// The code layer (docs/spec/code-layer.md): Insert › Code in Design runs the starter in a
// frame of the content origin's `code` page; the Code popover's script, Play and Time drive
// it through the seek contract; the frame has an opaque origin and reaches nothing.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import type { AddressInfo, Server } from 'node:net'
import { resolve } from 'node:path'
import type { Duplex } from 'node:stream'
import {
  expect,
  test,
  type BrowserContext,
  type Frame,
  type Page,
  type Worker,
} from '@playwright/test'
import { createDocument } from '@gladoffice/artboard/utils/factory'
import type { CodeElement } from '../../packages/artboard/src/types'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'
import { dropFile, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'

test.setTimeout(180_000)
// the recorder's HTTPS and WSS side has a self-signed certificate made for this test only
test.use({ ignoreHTTPSErrors: true })

let closeProbe: (() => void) | undefined
test.afterEach(() => {
  closeProbe?.()
  closeProbe = undefined
})

const tls = (name: string) => readFileSync(resolve(repoRoot, 'e2e/web/fixtures/tls', name))

/** what the recorder answers, so a way out that gets through says so in the page too */
const ANSWERS: Record<string, [type: string, body: string]> = {
  '/worker.js': ['text/javascript', "postMessage('ran')"],
  '/script.js': ['text/javascript', ''],
  '/module.js': ['text/javascript', ''],
  '/events': ['text/event-stream', ':\n\n'],
}

/** a refusal the browser reported: neither a way through nor a probe that never heard back */
const refused = expect.not.stringMatching(/^(reached|silent)$/)

/**
 * a local HTTP and HTTPS server that records every connection, request and WebSocket handshake
 * that reaches it: the address every way out tries, so a hole shows as a record whatever the
 * browser tells the page (a route sees no WebSocket handshake). A TCP connection is recorded
 * before TLS, so a hole shows even where a browser would not take the certificate.
 */
async function recorder(context: BrowserContext) {
  const seen: string[] = []
  const sockets = new Set<Duplex>()
  const servers: Server[] = []
  const urls: string[] = []
  for (const scheme of ['http', 'https'] as const) {
    const answer = (request: IncomingMessage, response: ServerResponse) => {
      seen.push(`${scheme} ${request.method} ${request.url}`)
      const path = new URL(request.url ?? '/', 'http://x').pathname
      const [type, body] = ANSWERS[path] ?? ['text/plain', '']
      response.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': type })
      if (type === 'text/event-stream') response.write(body)
      else response.end(body)
    }
    const server =
      scheme === 'http'
        ? createServer(answer)
        : createSecureServer(
            { key: tls('test-only-key.pem'), cert: tls('test-only-cert.pem') },
            answer,
          )
    server.on('connection', (socket: Duplex) => {
      seen.push(`${scheme} connection`)
      sockets.add(socket)
      socket.on('error', () => {})
    })
    // a real handshake, so a socket that gets through opens in the page
    server.on('upgrade', (request: IncomingMessage, socket: Duplex) => {
      seen.push(`${scheme} upgrade ${request.url}`)
      const accept = createHash('sha1')
        .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64')
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
      )
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    servers.push(server)
    urls.push(`${scheme}://127.0.0.1:${(server.address() as AddressInfo).port}`)
  }
  const close = () => {
    for (const socket of sockets) socket.destroy()
    for (const server of servers) server.close()
  }
  // the probe sees what gets through: from a page of its own and its worker, with no policy,
  // every way out reaches both schemes; only a worker script from the other origin is refused
  const control = await context.newPage()
  await control.goto(`${urls[0]}/control`)
  const ways = `(${waysOut})(${JSON.stringify(urls)}, 0)`
  const open = {
    window: await control.evaluate(ways),
    worker: await control.evaluate(
      (source) =>
        new Promise((done) => {
          const worker = new Worker(URL.createObjectURL(new Blob([source])))
          worker.onmessage = (event) => done(event.data)
        }),
      `${ways}.then((r) => postMessage(r))`,
    ),
  }
  await control.close()
  const reached = (worker: unknown) => ({
    fetch: 'reached',
    xhr: 'reached',
    load: 'reached',
    import: 'reached',
    socket: 'reached',
    eventSource: 'reached',
    worker,
    // the recorder's empty answer is no font: that it was asked is checked below
    font: expect.not.stringMatching(/^silent$/),
  })
  const shown = { ran: true, http: reached('reached'), https: reached(refused), child: null }
  expect(open).toEqual({ window: shown, worker: shown })
  // from the window only: WebKit's worker asks for a font over HTTP but not over HTTPS here
  expect(seen).toEqual(
    expect.arrayContaining(['http GET /font.woff2?window-0', 'https GET /font.woff2?window-0']),
  )
  seen.length = 0
  return { urls, seen, close }
}

/**
 * every way out a frame's window or a worker's script has, aimed at each of `probes`, then the
 * same again in a nested data: worker that runs, `depth` levels down. Its own text is the
 * nested worker's script, so it may use nothing from outside itself. Each way answers
 * `reached`, the name of the error that refused it, or `silent` when nothing came back within
 * 5 s: a probe that proved nothing, which no assertion takes for a refusal.
 */
async function waysOut(probes: string[], depth: number): Promise<Record<string, unknown>> {
  const attempt = (what: () => unknown) =>
    Promise.race([
      Promise.resolve()
        .then(what)
        .then(
          () => 'reached',
          (error) => (error as Error)?.name ?? String(error),
        ),
      new Promise((done) => setTimeout(() => done('silent'), 5000)),
    ])
  // waits for the first of `events` or an error, then closes what it opened
  const settles = (target: object, ...events: string[]) =>
    new Promise((done, fail) => {
      const t = target as Record<string, unknown> & { close?(): void; terminate?(): void }
      const end = () => (t.close ?? t.terminate)?.call(t)
      for (const event of events)
        t[event] = () => {
          end()
          done(event)
        }
      t.onerror = (error: Event) => {
        error.preventDefault()
        end()
        fail(new TypeError('blocked'))
      }
    })
  const where = `${typeof document === 'object' ? 'window' : 'worker'}-${depth}`
  const scope = self as unknown as { importScripts?(url: string): void; probeImport?: unknown }
  const script = (text: string) => `data:text/javascript,${encodeURIComponent(text)}`
  // a classic script: importScripts in a worker, a script element in a window
  const load = (url: string) => {
    if (scope.importScripts) return scope.importScripts(url)
    const element = document.createElement('script')
    element.src = url
    const loaded = settles(element, 'onload')
    document.head.append(element)
    return loaded
  }
  const child =
    depth > 0
      ? await new Promise((done) => {
          let nested: globalThis.Worker
          try {
            nested = new Worker(
              script(
                `(${waysOut})(${JSON.stringify(probes)}, ${depth - 1}).then((r) => postMessage(r))`,
              ),
            )
          } catch (error) {
            done({ ran: false, start: (error as Error).name })
            return
          }
          nested.onmessage = (event) => done(event.data)
          nested.onerror = (event) => {
            event.preventDefault()
            done({ ran: false, start: event.message })
          }
          setTimeout(() => done({ ran: false, start: 'silent' }), 120_000)
        })
      : null
  const result: Record<string, unknown> = { ran: true }
  for (const probe of probes) {
    const at = (path: string) => `${probe}/${path}?${where}`
    result[new URL(probe).protocol.slice(0, -1)] = {
      fetch: await attempt(() => fetch(at('fetch'))),
      xhr: await attempt(() => {
        const xhr = new XMLHttpRequest()
        xhr.open('GET', at('xhr'))
        const sent = settles(xhr, 'onload')
        xhr.send()
        return sent
      }),
      load: await attempt(() => load(at('script.js'))),
      // a worker imports from a script it loads, as the author's script would: Firefox's
      // content process crashes on an import() the test harness evaluates in a worker
      import: await attempt(async () => {
        await load(script(`self.probeImport = import(${JSON.stringify(at('module.js'))})`))
        await scope.probeImport
      }),
      socket: await attempt(() =>
        settles(new WebSocket(at('socket').replace(/^http/, 'ws')), 'onopen'),
      ),
      eventSource: await attempt(() => settles(new EventSource(at('events')), 'onopen')),
      // Chromium's constructor throws; Firefox and WebKit fail the load; one that runs says so
      worker: await attempt(() => settles(new Worker(at('worker.js')), 'onmessage')),
      font: await attempt(() => new FontFace('probe', `url(${at('font.woff2')})`).load()),
    }
  }
  result.child = child
  return result
}

const SCRIPT = `glad.render = (t) => {
  glad.ctx.fillStyle = t < 1 ? 'rgb(255, 0, 0)' : 'rgb(0, 0, 255)'
  glad.ctx.fillRect(0, 0, glad.width, glad.height)
  glad.t = t
}`

async function newDesign(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.design').click()
  const iframe = page.locator('iframe[data-editor-kind="design"]').last()
  await expect(iframe).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

/** the code page's frame now showing (a new script starts a new one) */
async function codeFrame(page: Page, content: string, other?: Frame): Promise<Frame> {
  let found: Frame | undefined
  await expect
    .poll(() => {
      found = page
        .frames()
        .find((f) => f.url().startsWith(content) && f !== other && !f.isDetached())
      return !!found
    })
    .toBe(true)
  return found!
}

/** the worker that runs a code frame's script (a new script starts a new one) */
async function codeWorker(page: Page, other?: Worker): Promise<Worker> {
  let found: Worker | undefined
  await expect
    .poll(async () => {
      for (const worker of page.workers()) {
        if (worker === other) continue
        const ready = await worker
          .evaluate(() => typeof (self as unknown as { glad?: object }).glad === 'object')
          .catch(() => false)
        if (ready) found = worker
      }
      return !!found
    })
    .toBe(true)
  return found!
}

/** the moment the worker last drew and the colour at its canvas's centre */
const drawn = (worker: Worker) =>
  worker.evaluate(() => {
    const glad = (
      self as unknown as {
        glad: { t?: number; ctx: OffscreenCanvasRenderingContext2D; canvas: OffscreenCanvas }
      }
    ).glad
    const { width, height } = glad.canvas
    const [r, g, b] = glad.ctx.getImageData(width >> 1, height >> 1, 1, 1).data
    return { t: glad.t ?? null, rgb: [r, g, b] }
  })

test('a code element plays and seeks on the canvas, with no network and no access to the app', async ({
  page,
}) => {
  const app = new URL(test.info().project.use.baseURL!)
  // the local content server, ten ports up (docs/spec/architecture.md, Outside content)
  const content = `${app.protocol}//${app.hostname}:${Number(app.port) + 10}/code`
  // the server every way out tries to reach
  const probe = await recorder(page.context())
  closeProbe = probe.close
  const requests: string[] = []
  // what reached a server: Chromium reports a request the page's policy blocked too, as failed
  page.on('requestfinished', (request) => {
    let from = ''
    try {
      // a service worker's request has no frame, and a worker's may have none
      from = request.serviceWorker() ? '' : request.frame().url()
    } catch {
      /* not a frame's */
    }
    if (from.startsWith(content) || probe.urls.some((url) => request.url().startsWith(url)))
      requests.push(request.url())
  })

  const frame = await newDesign(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-code]').click()
  const element = frame.locator('.artboard-viewport [data-el-type="code"]')
  await expect(element).toHaveCount(1)
  await expect(element.locator('[data-code]')).toHaveAttribute('data-code-state', 'running', {
    timeout: 30_000,
  })
  // the starter runs in its frame's worker
  const starter = await codeFrame(page, content)
  const starterWorker = await codeWorker(page)

  // the script of our own, applied from the Code popover
  await frame.locator('[data-code-controls]').click()
  await frame.locator('[data-code-script]').fill(SCRIPT)
  await frame.locator('[data-code-apply]').click()
  const code = await codeFrame(page, content, starter)
  const worker = await codeWorker(page, starterWorker)
  await expect.poll(async () => (await drawn(worker)).t).toBe(0)
  expect((await drawn(worker)).rgb).toEqual([255, 0, 0])

  // Time seeks every code element on the canvas
  const time = frame.getByRole('slider', { name: 'Time', exact: true })
  await time.fill('2')
  await expect.poll(async () => (await drawn(worker)).t).toBe(2)
  expect((await drawn(worker)).rgb).toEqual([0, 0, 255])
  await time.fill('0.5')
  await expect.poll(async () => (await drawn(worker)).t).toBe(0.5)
  expect((await drawn(worker)).rgb).toEqual([255, 0, 0])

  // Play runs the clock on from there; Pause holds it
  await frame.locator('[data-code-play]').click()
  await expect.poll(async () => (await drawn(worker)).t, { timeout: 10_000 }).toBeGreaterThan(1.2)
  expect((await drawn(worker)).rgb).toEqual([0, 0, 255])
  await frame.locator('[data-code-play]').click()
  // a frame already on its way when Pause lands may still draw (Chromium under load)
  let held: number | null = -1
  await expect
    .poll(async () => {
      const before = (await drawn(worker)).t
      await page.waitForTimeout(300)
      held = (await drawn(worker)).t
      return held === before
    })
    .toBe(true)
  await page.waitForTimeout(500)
  expect((await drawn(worker)).t).toBe(held)

  // the frame: an opaque origin on the content origin, no network, nothing of the app
  expect(code.url().startsWith(content)).toBe(true)
  const reach = await code.evaluate(
    async ([appUrl, probes, ways]) => {
      const attempt = (what: () => unknown) =>
        Promise.race([
          Promise.resolve()
            .then(what)
            .then(
              () => 'reached',
              (error) => (error as Error).name,
            ),
          new Promise((done) => setTimeout(() => done('silent'), 5000)),
        ])
      // the same ways out as the worker's, from a data: script, which the page's policy runs
      const ran = document.createElement('script')
      ran.src = `data:text/javascript,${encodeURIComponent(`self.probeWays = (${ways})(${JSON.stringify(probes)}, 0)`)}`
      await new Promise((done, fail) => {
        ran.onload = done
        ran.onerror = fail
        document.head.append(ran)
      })
      return {
        origin: window.origin,
        // the author's script never runs in the page's window
        glad: typeof (window as unknown as { glad?: object }).glad,
        fetch: await attempt(() => fetch(appUrl)),
        fetchSelf: await attempt(() => fetch(location.href)),
        parent: await attempt(() => window.parent.document.title),
        top: await attempt(() => window.top!.location.href),
        storage: await attempt(() => localStorage.length),
        cookie: await attempt(() => document.cookie),
        socket: await attempt(
          () =>
            new Promise((done, fail) => {
              const socket = new WebSocket(appUrl.replace(/^http/, 'ws'))
              socket.onopen = done
              socket.onerror = () => fail(new TypeError('blocked'))
            }),
        ),
        waysOut: await (window as unknown as { probeWays: Promise<unknown> }).probeWays,
      }
    },
    [app.origin, probe.urls, waysOut.toString()] as const,
  )
  // each engine refuses a way its own way (Firefox's WebSocket constructor throws its internal
  // NS_ERROR_CONTENT_BLOCKED for the CSP block, the others fail the connection): `refused`
  // takes any refusal the browser reports, never silence; what reached the recorder (below)
  // is the proof
  const closed = {
    fetch: 'TypeError',
    xhr: refused,
    load: refused,
    import: refused,
    socket: refused,
    eventSource: refused,
    worker: refused,
    font: refused,
  }
  const shut = (child: object | null) => ({ ran: true, http: closed, https: closed, child })
  expect(reach).toEqual({
    origin: 'null',
    glad: 'undefined',
    fetch: 'TypeError',
    fetchSelf: 'TypeError',
    parent: 'SecurityError',
    top: 'SecurityError',
    storage: 'SecurityError',
    cookie: 'SecurityError',
    socket: expect.stringMatching(/TypeError|SecurityError|SyntaxError|NS_ERROR_CONTENT_BLOCKED/),
    waysOut: shut(null),
  })
  // a picture from the app's own origin is refused by the page's policy too
  const picture = await code.evaluate(
    (appUrl) =>
      new Promise<string>((resolve) => {
        const img = new Image()
        img.onload = () => resolve('loaded')
        img.onerror = () => resolve('blocked')
        img.src = `${appUrl}/favicon.svg`
      }),
    app.origin,
  )
  expect(picture).toBe('blocked')

  // the worker, where the script runs: no document, no window, no WebRTC, no way to
  // navigate, and every load and connection refused, in nested workers too (docs/spec/code-layer.md, 2)
  const inWorker = await worker.evaluate(
    async ([probes, ways]) => {
      // each of these has its own expected answer, so silence cannot pass for one
      const attempt = async (what: () => unknown) => {
        try {
          await what()
          return 'reached'
        } catch (error) {
          return (error as Error).name
        }
      }
      const scope = self as unknown as {
        importScripts(url: string): void
        location: { href: string }
        probeWays?: Promise<unknown>
      }
      const script = (text: string) => `data:text/javascript,${encodeURIComponent(text)}`
      // from a script the worker loads, as the author's script would; two nested workers down
      scope.importScripts(script(`self.probeWays = (${ways})(${JSON.stringify(probes)}, 2)`))
      const waysOut = await scope.probeWays
      const before = scope.location.href
      await attempt(() => {
        scope.location.href = `${probes[0]}/navigate`
      })
      return {
        // a data: script's own error reaches the bootstrap as it was thrown (a setup error)
        thrown: await attempt(() => scope.importScripts(script('throw new RangeError("setup")'))),
        document: typeof document,
        window: typeof window,
        webrtc: typeof RTCPeerConnection,
        navigated: scope.location.href !== before,
        fetchSelf: await attempt(() => fetch(scope.location.href)),
        storage: await attempt(() => indexedDB.open('probe')),
        waysOut,
      }
    },
    [probe.urls, waysOut.toString()] as const,
  )
  expect(inWorker).toEqual({
    thrown: 'RangeError',
    document: 'undefined',
    window: 'undefined',
    webrtc: 'undefined',
    navigated: false,
    fetchSelf: 'TypeError',
    storage: 'SecurityError',
    // the nested workers run, and are shut in as their parent is
    waysOut: shut(shut(shut(null))),
  })
  // nothing reached the recorder; the only requests the code frames made: their own page,
  // and the worker and the script as data: URLs
  await page.waitForTimeout(500)
  expect(probe.seen).toEqual([])
  expect(requests.filter((url) => !url.startsWith(content) && !url.startsWith('data:'))).toEqual([])
})

test('an opened file with code asks before it runs, then draws its poster', async ({
  page,
}, info) => {
  const doc = createDocument({ name: 'Code from elsewhere', width: 800, height: 600 })
  doc.pages[0]!.elements = [
    {
      id: 'c',
      type: 'code',
      x: 100,
      y: 100,
      width: 400,
      height: 300,
      rotation: 0,
      opacity: 1,
      src: `data:text/javascript;base64,${Buffer.from(SCRIPT).toString('base64')}`,
      runtime: 'canvas2d',
      seek: true,
      posterTime: 2,
    },
  ]
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'code.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  const state = frame.locator('.artboard-viewport [data-el-type="code"] [data-code]')
  const bar = frame.locator('[data-code-trust]')
  await expect(bar).toContainText('This file has code that has not run.')
  await expect(state).toHaveAttribute('data-code-state', 'untrusted')
  await expect(frame.locator('iframe[data-code-frame]')).toHaveCount(0)

  await bar.locator('[data-code-trust-run]').click()
  await expect(bar).toHaveCount(0)
  await expect(state).toHaveAttribute('data-code-state', 'running', { timeout: 30_000 })

  // the poster: the moment at posterTime (2 s: blue), stored without an undo step; a PNG
  // where the browser writes no WebP (Safari; docs/spec/code-layer.md, Poster)
  const webp = await page.evaluate(() =>
    document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'),
  )
  await expect(async () => {
    const saved = await saveDownload(page, info, 'code.glad')
    const [el] = (await gladDocument(saved.bytes)).pages[0]!.elements as CodeElement[]
    expect(el!.poster).toMatch(webp ? /^data:image\/webp;base64,/ : /^data:image\/png;base64,/)
    expect(el!.posterOf).toBeTruthy()
    const rgb = await page.evaluate(async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const canvas = new OffscreenCanvas(img.width, img.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      return [...ctx.getImageData(img.width >> 1, img.height >> 1, 1, 1).data.slice(0, 3)]
    }, el!.poster!)
    expect(rgb).toEqual([0, 0, 255])
  }).toPass({ timeout: 30_000 })
  await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
})

test('a code element runs in Slides, Website & App and Video', async ({ page }) => {
  await fallbackFileApis(page)
  for (const [route, kind] of [
    ['/new/pptx', 'slides'],
    ['/new/website', 'design'],
    ['/new/video', 'design'],
  ] as const) {
    await page.goto(route)
    const frame = await editor(page, kind)
    await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
    await frame.locator('[data-insert-code]').click()
    const element = frame.locator('[data-el-type="code"] [data-code]').first()
    await expect(element, route).toHaveAttribute('data-code-state', 'running', {
      timeout: 30_000,
    })
    await expect(element.locator('iframe[data-code-frame]'), route).toBeVisible()
  }
})
