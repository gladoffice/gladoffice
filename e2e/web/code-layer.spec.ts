// SPDX-License-Identifier: Apache-2.0
// The code layer (docs/spec/code-layer.md): Insert › Code in Design runs the starter in a
// frame of the content origin's `code` page; the Code popover's script, Play and Time drive
// it through the seek contract; the frame has an opaque origin and reaches nothing.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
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
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.setTimeout(120_000)

let closeProbe: (() => void) | undefined
test.afterEach(() => {
  closeProbe?.()
  closeProbe = undefined
})

/**
 * a local server that records every connection, request and WebSocket handshake that reaches
 * it: the address every way out tries, so a hole shows as a record whatever the browser tells
 * the page (a route sees no WebSocket handshake)
 */
async function recorder(context: BrowserContext) {
  const seen: string[] = []
  const server = createServer((request, response) => {
    seen.push(`${request.method} ${request.url}`)
    response.end()
  })
  server.on('connection', () => seen.push('connection'))
  server.on('upgrade', (request, socket) => {
    seen.push(`upgrade ${request.url}`)
    socket.destroy()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  // it does see what this browser sends it: a page of its own reaches it, socket and all
  const control = await context.newPage()
  await control.goto(`${url}/control`)
  await control.evaluate(
    (ws) =>
      new Promise((resolve) => {
        new WebSocket(`${ws}/control`).onerror = resolve
      }),
    url.replace(/^http/, 'ws'),
  )
  await control.close()
  expect(seen).toContain('GET /control')
  expect(seen).toContain('upgrade /control')
  seen.length = 0
  return {
    url,
    seen,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

/**
 * every way out a worker's script has, tried from a script the worker loads (Firefox's content
 * process crashes on an import() the test harness evaluates in a worker), then the same again
 * in a nested data: worker that runs, `depth` levels down. Its own text is the nested worker's
 * script, so it may use nothing from outside itself.
 */
async function waysOut(probe: string, depth: number): Promise<Record<string, unknown>> {
  const attempt = async (what: () => unknown) => {
    try {
      await what()
      return 'reached'
    } catch (error) {
      return (error as Error)?.name ?? String(error)
    }
  }
  // a connection that opens counts as reached; a refused, failed or silent one does not
  const opens = (open: () => object) =>
    new Promise((resolve, reject) => {
      const target = open() as { onopen: unknown; onerror: unknown }
      target.onopen = resolve
      target.onerror = () => reject(new TypeError('blocked'))
      setTimeout(() => reject(new TypeError('silent')), 5000)
    })
  const scope = self as unknown as {
    importScripts(url: string): void
    probeImport?: Promise<unknown>
  }
  const script = (text: string) => `data:text/javascript,${encodeURIComponent(text)}`
  const child =
    depth > 0
      ? await new Promise((resolve) => {
          let nested: globalThis.Worker
          try {
            nested = new Worker(
              script(
                `(${waysOut})(${JSON.stringify(probe)}, ${depth - 1}).then((r) => postMessage(r))`,
              ),
            )
          } catch (error) {
            resolve({ ran: false, start: (error as Error).name })
            return
          }
          nested.onmessage = (event) => resolve(event.data)
          nested.onerror = (event) => {
            event.preventDefault()
            resolve({ ran: false, start: event.message })
          }
          setTimeout(() => resolve({ ran: false, start: 'silent' }), 60_000)
        })
      : null
  const ws = probe.replace(/^http/, 'ws')
  return {
    ran: true,
    fetch: await attempt(() => fetch(`${probe}/fetch`)),
    xhr: await attempt(
      () =>
        new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest()
          xhr.open('GET', `${probe}/xhr`)
          xhr.onload = resolve
          xhr.onerror = () => reject(new TypeError('blocked'))
          xhr.send()
        }),
    ),
    importScripts: await attempt(() => scope.importScripts(`${probe}/script.js`)),
    import: await attempt(() => {
      scope.importScripts(
        script(`self.probeImport = import(${JSON.stringify(`${probe}/module.js`)})`),
      )
      return scope.probeImport
    }),
    socket: await attempt(() => opens(() => new WebSocket(`${ws}/socket`))),
    eventSource: await attempt(() => opens(() => new EventSource(`${probe}/events`))),
    // Chromium's constructor throws; Firefox and WebKit fail the load
    worker: await attempt(() => opens(() => new Worker(`${probe}/worker.js`))),
    child,
  }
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
    if (from.startsWith(content) || request.url().startsWith(probe.url))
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
    async ([appUrl, probeUrl]) => {
      const attempt = async (what: () => unknown) => {
        try {
          await what()
          return 'reached'
        } catch (error) {
          return (error as Error).name
        }
      }
      const opens = (open: () => WebSocket | EventSource) =>
        new Promise((resolve, reject) => {
          const target = open()
          target.onopen = resolve
          target.onerror = () => reject(new TypeError('blocked'))
          setTimeout(() => reject(new TypeError('silent')), 5000)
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
        socket: await attempt(() => opens(() => new WebSocket(appUrl.replace(/^http/, 'ws')))),
        probeFetch: await attempt(() => fetch(`${probeUrl}/frame-fetch`)),
        probeSocket: await attempt(() =>
          opens(() => new WebSocket(`${probeUrl.replace(/^http/, 'ws')}/frame-socket`)),
        ),
        eventSource: await attempt(() => opens(() => new EventSource(`${probeUrl}/frame-events`))),
      }
    },
    [app.origin, probe.url],
  )
  // each engine refuses a socket its own way: Firefox's constructor throws its internal
  // NS_ERROR_CONTENT_BLOCKED for the CSP block, the others fail the connection; what reached
  // the recorder (below) is the proof
  const refused = expect.not.stringMatching(/^reached$/)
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
    probeFetch: 'TypeError',
    probeSocket: refused,
    eventSource: refused,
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
    async ([probe, ways]) => {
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
      scope.importScripts(script(`self.probeWays = (${ways})(${JSON.stringify(probe)}, 2)`))
      const waysOut = await scope.probeWays
      const before = scope.location.href
      await attempt(() => {
        scope.location.href = `${probe}/navigate`
      })
      return {
        // a data: script's own error reaches the bootstrap as it was thrown (a setup error)
        thrown: await attempt(() => scope.importScripts(script('throw new RangeError("setup")'))),
        document: typeof document,
        window: typeof window,
        webrtc: typeof RTCPeerConnection,
        navigated: scope.location.href !== before,
        fetchSelf: await attempt(() => fetch(scope.location.href)),
        font: await attempt(() => new FontFace('probe', `url(${probe}/font.woff2)`).load()),
        storage: await attempt(() => indexedDB.open('probe')),
        waysOut,
      }
    },
    [probe.url, waysOut.toString()] as const,
  )
  const shut = (child: object | null) => ({
    ran: true,
    fetch: 'TypeError',
    xhr: refused,
    importScripts: refused,
    import: refused,
    socket: refused,
    eventSource: refused,
    worker: refused,
    child,
  })
  expect(inWorker).toEqual({
    thrown: 'RangeError',
    document: 'undefined',
    window: 'undefined',
    webrtc: 'undefined',
    navigated: false,
    fetchSelf: 'TypeError',
    font: refused,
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

  // the poster: the moment at posterTime (2 s: blue), stored without an undo step
  await expect(async () => {
    const saved = await saveDownload(page, info, 'code.glad')
    const [el] = (await gladDocument(saved.bytes)).pages[0]!.elements as CodeElement[]
    expect(el!.poster).toMatch(/^data:image\/webp;base64,/)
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
