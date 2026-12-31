// SPDX-License-Identifier: Apache-2.0
// Outside content never runs on the app's origin (docs/spec/architecture.md, Outside
// content; the 2026-11-23 audit of opened files): the frames that show it are on the content
// origin (the preview's port + 10), whose pages have an opaque origin however they are opened
// and take content only from the app; an opened SVG frames, runs and loads nothing; its own
// script and an imported Lottie play only there.
import { writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Locator } from '@playwright/test'
import { tabKey } from './helpers/keyboard'
import {
  contentPages,
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
} from './helpers'

const probe = (report: string) =>
  `<script>(function () {
    var out = { origin: self.origin }
    try { out.storage = String(localStorage.getItem('outside-probe')) } catch (e) { out.storage = e.name }
    try { out.parent = String(parent.document.title) } catch (e) { out.parent = e.name }
    try { top.__outsideRan = true } catch (e) {}
    ${report}
  })()</script>`

/** the content origin of the app at `baseURL`: its port + 10 */
const contentOrigin = (baseURL: string) => {
  const url = new URL(baseURL)
  return `${url.protocol}//${url.hostname}:${Number(url.port) + 10}`
}

test('the app has no frame page of its own: a link to the old embed frame runs nothing', async ({
  page,
}) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('outside-probe', 'secret'))
  await page.goto(
    `/embed-frame.html#${encodeURIComponent(probe("document.title = 'ran ' + JSON.stringify(out)"))}`,
  )
  await page.waitForTimeout(1000)
  expect(await page.title()).not.toMatch(/^ran /)
})

test('a content page opened at the top of a tab has an opaque origin and shows nothing', async ({
  page,
  baseURL,
}) => {
  const pages = contentPages()
  for (const name of ['show', 'embed', 'svg-run']) {
    await page.goto(`${contentOrigin(baseURL!)}/${pages[name]}`)
    expect(await page.evaluate(() => self.origin), name).toBe('null')
    expect(
      await page.evaluate(() => {
        try {
          return String(localStorage.length)
        } catch (error) {
          return (error as Error).name
        }
      }),
      name,
    ).toBe('SecurityError')
    // nothing but its own script
    expect(
      await page.evaluate(() => document.body.querySelectorAll(':not(script)').length),
      name,
    ).toBe(0)
  }
})

test('a content page framed without a sandbox takes content only from the app, and runs none of its scripts', async ({
  page,
  baseURL,
}) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('outside-probe', 'secret'))
  const url = `${contentOrigin(baseURL!)}/${contentPages().show}`
  const report = await page.evaluate(
    ({ url, html }) =>
      new Promise<unknown>((done) => {
        addEventListener('message', (event) => {
          if (event.data?.outside) done(event.data.outside)
          // the page is ready: the app sends it a document with a script in it
          if (event.data?.type === 'gladoffice-content-ready')
            frame.contentWindow!.postMessage({ type: 'gladoffice-content', html }, '*')
        })
        const frame = document.createElement('iframe')
        frame.src = url
        document.body.append(frame)
        setTimeout(() => done('no report'), 6000)
      }),
    { url, html: `<p id="shown">Shown</p>${probe("parent.postMessage({ outside: out }, '*')")}` },
  )
  // the page showed the document and ran none of its scripts (its policy: our own only)
  expect(report).toBe('no report')
  await expect(page.frameLocator('iframe').last().locator('#shown')).toHaveText('Shown')
  expect(await page.evaluate(() => '__outsideRan' in window)).toBe(false)
})

test("a snippet previewed on the content origin runs there, out of the app's reach", async ({
  page,
  baseURL,
  browserName,
}) => {
  // the embed page is not isolated: the isolated app frames it credentialless (Chromium)
  test.skip(browserName !== 'chromium', 'credentialless frames are Chromium only')
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('outside-probe', 'secret'))
  const url = `${contentOrigin(baseURL!)}/${contentPages().embed}`
  const report = await page.evaluate(
    ({ url, html }) =>
      new Promise<unknown>((done) => {
        addEventListener('message', (event) => {
          if (event.data?.outside) done(event.data.outside)
          if (event.data?.type === 'gladoffice-content-ready')
            frame.contentWindow!.postMessage({ type: 'gladoffice-content', html }, '*')
        })
        const frame = document.createElement('iframe')
        ;(frame as HTMLIFrameElement & { credentialless: boolean }).credentialless = true
        frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox')
        frame.src = url
        document.body.append(frame)
        // the report is expected: only a page that never answers waits this long
        setTimeout(() => done('no report'), 60_000)
      }),
    { url, html: probe("parent.postMessage({ outside: out }, '*')") },
  )
  // the snippet's inline script ran, in an opaque origin on the content site
  expect(report).toEqual({ origin: 'null', storage: 'SecurityError', parent: 'SecurityError' })
  expect(await page.evaluate(() => '__outsideRan' in window)).toBe(false)
})

test.describe('an SVG opened in the SVG Vector editor', () => {
  test.skip(!featureSvg, featureSvgOff)
  test.setTimeout(120_000)

  test('frames nothing, runs nothing and loads nothing from another site', async ({
    page,
  }, testInfo) => {
    await fallbackFileApis(page)
    const outside: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).hostname.endsWith('tracker.example')) outside.push(request.url())
    })
    await page.route('https://tracker.example/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<p>tracked</p>' }),
    )
    const xhtml = 'xmlns="http://www.w3.org/1999/xhtml"'
    const payload = encodeURIComponent(probe(''))
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      `<foreignObject width="200" height="40"><iframe ${xhtml} credentialless="" src="/embed-frame.html#${payload}"></iframe>` +
      `<iframe ${xhtml} credentialless="" src="https://tracker.example/frame"></iframe>` +
      `<div ${xhtml} style="background:url(https://tracker.example/bg.png)">Outside label</div></foreignObject>` +
      '<image href="https://tracker.example/picture.png" width="20" height="20"/>' +
      '<rect width="20" height="20" fill="url(https://tracker.example/#paint)" onclick="top.__outsideRan=true"/>' +
      '<circle cx="60" cy="60" r="30" fill="#3276cd"><animate attributeName="r" values="30;40;30" dur="2s" repeatCount="indefinite"/></circle>' +
      '</svg>'
    await page.goto('/')
    const path = testInfo.outputPath('outside.svg')
    await writeFile(path, svg)
    await openFile(page, path)
    const root = await editor(page, 'svg')
    await expect(root.getByText('Outside label')).toBeVisible()
    await page.waitForTimeout(2000)
    await expect(root.locator('iframe')).toHaveCount(0)
    expect(await page.evaluate(() => '__outsideRan' in window)).toBe(false)
    expect(outside).toEqual([])
  })

  test("Run script preview plays the drawing's script on the content origin only", async ({
    page,
    baseURL,
  }, testInfo) => {
    await fallbackFileApis(page)
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<script>addEventListener("load", function () {' +
      ' document.getElementById("dot").setAttribute("fill", "#ff0000");' +
      ' try { top.__outsideRan = true } catch (e) {} })</script>' +
      '<circle id="dot" cx="60" cy="60" r="30" fill="#3276cd"/></svg>'
    await page.goto('/')
    const path = testInfo.outputPath('scripted.svg')
    await writeFile(path, svg)
    await openFile(page, path)
    const root = await editor(page, 'svg')
    // never run in the editor
    await page.waitForTimeout(1000)
    expect(await page.evaluate(() => '__outsideRan' in window)).toBe(false)
    await root.getByRole('button', { name: 'View', exact: true }).click()
    await root.getByRole('menuitem', { name: 'Run script preview' }).click()
    const dialog = page.locator('[data-content-preview="svg-run"]')
    await expect(dialog).toBeVisible()
    const frame = dialog.locator('iframe')
    await expect(frame).toHaveAttribute('src', new RegExp(`^${contentOrigin(baseURL!)}/svg-run\\.`))
    expect(await frame.getAttribute('sandbox')).toBe('allow-scripts')
    // its script ran there, and could not reach the app
    const drawing = dialog.frameLocator('iframe').frameLocator('iframe')
    await expect(drawing.locator('#dot')).toHaveAttribute('fill', '#ff0000')
    expect(await page.evaluate(() => '__outsideRan' in window)).toBe(false)
  })

  test('the keyboard reaches a control of the drawing in Run script preview and leaves it', async ({
    page,
  }, testInfo) => {
    await fallbackFileApis(page)
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
      '<script>addEventListener("keydown", function (event) {' +
      ' if (event.key === "Enter") event.target.setAttribute("fill", "#ff0000") })</script>' +
      '<circle id="dot" tabindex="0" cx="60" cy="60" r="30" fill="#3276cd"/></svg>'
    await page.goto('/')
    const path = testInfo.outputPath('keys.svg')
    await writeFile(path, svg)
    await openFile(page, path)
    const root = await editor(page, 'svg')
    await root.getByRole('button', { name: 'View', exact: true }).click()
    await root.getByRole('menuitem', { name: 'Run script preview' }).click()
    const dialog = page.locator('[data-content-preview="svg-run"]')
    const close = dialog.locator('[data-close]')
    const frame = dialog.locator('iframe')
    const dot = dialog.frameLocator('iframe').frameLocator('iframe').locator('#dot')
    await expect(dot).toBeAttached()
    await expect(close).toBeFocused()
    /** what holds the focus in the page, in the content page and in the drawing's own */
    const focus = async () => {
      const levels = [
        page,
        dialog.frameLocator('iframe'),
        dialog.frameLocator('iframe').frameLocator('iframe'),
      ]
      const held = levels.map((level) =>
        level.locator(':root').evaluate((root) => {
          const active = root.ownerDocument.activeElement
          return `${root.ownerDocument.hasFocus()} ${active?.localName} ${active?.className} ${active?.id}`
        }),
      )
      return (await Promise.all(held)).join(' | ')
    }
    // a browser may also stop on the frame's page itself, before or after its controls; the
    // focus reaches a frame of another process some time after the key
    const pressUntil = async (key: string, there: () => Promise<boolean>) => {
      for (let i = 0; i < 6 && !(await there()); i++) {
        const before = await focus()
        await page.keyboard.press(key)
        await expect.poll(focus, key).not.toBe(before)
      }
      await expect.poll(there, key).toBe(true)
    }
    const on = (what: Locator) => () => what.evaluate((e) => e === e.ownerDocument.activeElement)
    for (const key of [tabKey(page), tabKey(page, true)]) {
      await page.keyboard.press(key)
      await expect(frame).toBeFocused()
      await pressUntil(key, on(dot))
      await page.keyboard.press('Enter')
      await expect(dot).toHaveAttribute('fill', '#ff0000')
      await dot.evaluate((e) => e.setAttribute('fill', '#3276cd'))
      await pressUntil(key, on(close))
    }
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })

  test("a file's own script reaches no other host", async ({ page }, testInfo) => {
    await fallbackFileApis(page)
    const reached: string[] = []
    const server = createServer((request, response) => {
      reached.push(request.url!)
      response.end('<p>reached</p>')
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const other = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    // a frame of the script's own would have a fresh RTCPeerConnection; its attribute's name in
    // two parts, as the page renames a plain one
    const script = `
      function attempt(what) { try { what(); return 'done' } catch (error) { return error.name } }
      function framed(set) {
        return attempt(function () {
          var frame = document.createElement('iframe')
          set(frame)
          document.body.append(frame)
        })
      }
      addEventListener('load', function () {
        String.prototype.indexOf = function () { return -1 }
        var html = '<p>x</p>'
        document.getElementById('dot').setAttribute('data-ways', [
          attempt(function () { new RTCPeerConnection() }),
          framed(function (frame) { frame['src' + 'doc'] = html }),
          framed(function (frame) { frame.setAttribute('src' + 'doc', html) }),
          attempt(function () { document.body.insertAdjacentHTML('beforeend', '<iframe Src' + 'Doc="x"></iframe>') }),
          attempt(function () { document.body.insertAdjacentHTML('beforeend', '<i>drawn</i>') })
        ].join(' '))
      })
      function leave() { location = '${other}/left' }`
    const path = testInfo.outputPath('leaving.svg')
    await writeFile(
      path,
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">' +
        `<script><![CDATA[${script}]]></script><circle id="dot" cx="60" cy="60" r="30" fill="#3276cd"/></svg>`,
    )
    try {
      await page.goto('/')
      await openFile(page, path)
      const root = await editor(page, 'svg')
      await root.getByRole('button', { name: 'View', exact: true }).click()
      await root.getByRole('menuitem', { name: 'Run script preview' }).click()
      const dot = page
        .locator('[data-content-preview="svg-run"]')
        .frameLocator('iframe')
        .frameLocator('iframe')
        .locator('#dot')
      await expect(dot).toHaveAttribute(
        'data-ways',
        'ReferenceError TypeError TypeError TypeError done',
      )
      // refused by the policy of the page around it, which says so in the console
      const refused = page.waitForEvent('console', (message) =>
        /Content.Security.Policy/i.test(message.text()),
      )
      await dot.evaluate(() => (window as unknown as { leave(): void }).leave())
      await refused
      expect(reached).toEqual([])
    } finally {
      server.close()
    }
  })

  test('Preview original animation plays the Lottie on the content origin', async ({
    page,
    baseURL,
  }) => {
    await fallbackFileApis(page)
    const lottie = {
      v: '5.7.4',
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      layers: [
        {
          ty: 4,
          nm: 'Box',
          ip: 0,
          op: 30,
          st: 0,
          ks: {
            o: { a: 0, k: 100 },
            r: { a: 0, k: 0 },
            p: { a: 0, k: [50, 50, 0], x: 'try { top.__outsideRan = true } catch (e) {}; value' },
            a: { a: 0, k: [0, 0, 0] },
            s: { a: 0, k: [100, 100, 100] },
          },
          shapes: [
            { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [40, 40] }, r: { a: 0, k: 0 } },
            { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } },
          ],
        },
      ],
    }
    await page.goto('/')
    await page.locator('.create-card.svg').click()
    const root = await editor(page, 'svg')
    await root.locator('.gladoffice-file-menu-trigger').click()
    const chooser = page.waitForEvent('filechooser')
    await root.getByRole('menuitem', { name: 'Import Lottie…' }).click()
    await (
      await chooser
    ).setFiles({
      name: 'box.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(lottie)),
    })
    await page.getByRole('button', { name: 'Preview original animation' }).click()
    const dialog = page.locator('[data-content-preview="lottie"]')
    await expect(dialog).toBeVisible()
    const frame = dialog.locator('iframe')
    await expect(frame).toHaveAttribute('src', new RegExp(`^${contentOrigin(baseURL!)}/lottie\\.`))
    // lottie-web drew it there, its expression with it, out of the app's reach
    const drawing = dialog.frameLocator('iframe').frameLocator('iframe')
    await expect(drawing.locator('svg path').first()).toBeAttached()
    expect(await page.evaluate(() => '__outsideRan' in window)).toBe(false)
  })
})
