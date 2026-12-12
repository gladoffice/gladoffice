// SPDX-License-Identifier: Apache-2.0
// The code layer (docs/spec/code-layer.md): Insert › Code in Design runs the starter in a
// frame of the content origin's `code` page; the Code popover's script, Play and Time drive
// it through the seek contract; the frame has an opaque origin and reaches nothing.
import { expect, test, type Frame, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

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

/** the moment the frame last drew and the colour at its centre */
const drawn = (frame: Frame) =>
  frame.evaluate(() => {
    const glad = (
      window as unknown as {
        glad: { t?: number; ctx: CanvasRenderingContext2D; canvas: HTMLCanvasElement }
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
  const requests: string[] = []
  // what reached a server: Chromium reports a request the page's policy blocked too, as failed
  page.on('requestfinished', (request) => {
    // a service worker's request has no frame
    const from = request.serviceWorker() ? '' : request.frame().url()
    if (from.startsWith(content)) requests.push(request.url())
  })

  const frame = await newDesign(page)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-code]').click()
  const element = frame.locator('.artboard-viewport [data-el-type="code"]')
  await expect(element).toHaveCount(1)
  await expect(element.locator('[data-code]')).toHaveAttribute('data-code-state', 'running', {
    timeout: 30_000,
  })
  // the starter drew at its poster time (0)
  const starter = await codeFrame(page, content)
  await expect
    .poll(() => starter.evaluate(() => typeof (window as never as { glad: object }).glad))
    .toBe('object')

  // the script of our own, applied from the Code popover
  await frame.locator('[data-code-controls]').click()
  await frame.locator('[data-code-script]').fill(SCRIPT)
  await frame.locator('[data-code-apply]').click()
  const code = await codeFrame(page, content, starter)
  await expect.poll(async () => (await drawn(code)).t).toBe(0)
  expect((await drawn(code)).rgb).toEqual([255, 0, 0])

  // Time seeks every code element on the canvas
  const time = frame.getByRole('slider', { name: 'Time', exact: true })
  await time.fill('2')
  await expect.poll(async () => (await drawn(code)).t).toBe(2)
  expect((await drawn(code)).rgb).toEqual([0, 0, 255])
  await time.fill('0.5')
  await expect.poll(async () => (await drawn(code)).t).toBe(0.5)
  expect((await drawn(code)).rgb).toEqual([255, 0, 0])

  // Play runs the clock on from there; Pause holds it
  await frame.locator('[data-code-play]').click()
  await expect.poll(async () => (await drawn(code)).t, { timeout: 10_000 }).toBeGreaterThan(1.2)
  expect((await drawn(code)).rgb).toEqual([0, 0, 255])
  await frame.locator('[data-code-play]').click()
  const held = (await drawn(code)).t
  await page.waitForTimeout(500)
  expect((await drawn(code)).t).toBe(held)

  // the frame: an opaque origin on the content origin, no network, nothing of the app
  expect(code.url().startsWith(content)).toBe(true)
  const reach = await code.evaluate(async (appUrl) => {
    const attempt = async (what: () => unknown) => {
      try {
        await what()
        return 'reached'
      } catch (error) {
        return (error as Error).name
      }
    }
    return {
      origin: window.origin,
      fetch: await attempt(() => fetch(appUrl)),
      fetchSelf: await attempt(() => fetch(location.href)),
      parent: await attempt(() => window.parent.document.title),
      top: await attempt(() => window.top!.location.href),
      storage: await attempt(() => localStorage.length),
      cookie: await attempt(() => document.cookie),
      socket: await attempt(
        () =>
          new Promise((resolve, reject) => {
            const socket = new WebSocket(appUrl.replace(/^http/, 'ws'))
            socket.onopen = resolve
            socket.onerror = () => reject(new TypeError('blocked'))
          }),
      ),
    }
  }, app.origin)
  expect(reach).toEqual({
    origin: 'null',
    fetch: 'TypeError',
    fetchSelf: 'TypeError',
    parent: 'SecurityError',
    top: 'SecurityError',
    storage: 'SecurityError',
    cookie: 'SecurityError',
    socket: expect.stringMatching(/TypeError|SecurityError|SyntaxError/),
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
  // the only requests the code frames made: their own page, and the script as a blob: URL
  expect(requests.filter((url) => !url.startsWith(content) && !url.startsWith('blob:'))).toEqual([])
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
