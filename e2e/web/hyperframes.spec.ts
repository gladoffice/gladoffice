// SPDX-License-Identifier: Apache-2.0
// HyperFrames (docs/spec/video.md, 5): a video document exports a composition that opens and
// animates in a browser with no error, no script and no request elsewhere; a hand-written
// composition (fixtures/hyperframes) imports as a new scene without running its script.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import {
  contentPages,
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  openFile,
  repoRoot,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

test.setTimeout(120_000)

/** a two-scene video: a title rising in, a timed shape, a fade between the scenes */
function videoDoc(): ArtboardDocument {
  const doc = createDocument({ width: 1280, height: 720, name: 'Harbour' })
  return {
    ...doc,
    kind: 'video',
    pages: [
      {
        ...createPage('#0b1d2a'),
        advanceAfter: 3000,
        elements: [
          {
            ...createText({
              text: 'Morning at the harbour',
              x: 120,
              y: 240,
              width: 1040,
              fontSize: 72,
              color: '#ffffff',
            }),
            animation: { effect: 'rise', duration: 800, delay: 200, trigger: 'auto', order: 1 },
          },
          {
            ...createShape({ x: 100, y: 500, width: 300, height: 80 }),
            time: { start: 1000, end: 2500 },
          },
        ],
      },
      {
        ...createPage('#f2b134'),
        advanceAfter: 3000,
        transition: { effect: 'fade', duration: 500 },
        elements: [
          {
            ...createShape({ x: 400, y: 200, width: 300, height: 300 }),
            animation: { effect: 'zoom', duration: 600, delay: 0, trigger: 'auto', order: 1 },
          },
        ],
      },
    ],
  }
}

async function openVideo(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Harbour.glad', gladBytes(doc), GLAD_MIME)
  return editor(page, 'design')
}

test('an exported composition opens and animates in a browser without errors', async ({
  page,
  context,
}, testInfo) => {
  const frame = await openVideo(page, videoDoc())
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export video/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HyperFrames (HTML)').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/-hyperframes\.zip$/)
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const files = unzipSync(new Uint8Array(readFileSync(path)))
  const html = strFromU8(files['index.html']!)
  expect(html).not.toMatch(/<script/i)

  // the composition served from a made-up origin; anything else asked for is a failure
  const viewer = await context.newPage()
  const ORIGIN = 'http://composition.test/'
  const elsewhere: string[] = []
  const errors: string[] = []
  viewer.on('pageerror', (e) => errors.push(e.message))
  viewer.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  viewer.on(
    'request',
    (r) => !r.url().startsWith(ORIGIN) && !r.url().startsWith('data:') && elsewhere.push(r.url()),
  )
  await viewer.route(`${ORIGIN}**`, (route) => {
    const name = decodeURIComponent(route.request().url().slice(ORIGIN.length)) || 'index.html'
    const bytes = files[name]
    return bytes
      ? route.fulfill({
          body: Buffer.from(bytes),
          contentType: name.endsWith('.html') ? 'text/html' : undefined,
        })
      : route.fulfill({ status: 404 })
  })
  await viewer.goto(`${ORIGIN}index.html`)
  const root = viewer.locator('[data-composition-id="gladoffice"]')
  await expect(root).toHaveAttribute('data-duration', '6')
  await expect(viewer.locator('.scene')).toHaveCount(2)

  // every animation is finite; seeking one moves its element
  const seeks = await viewer.evaluate(() => {
    const all = document.getAnimations()
    const finite = all.every((a) =>
      Number.isFinite(a.effect!.getComputedTiming().endTime as number),
    )
    const title = all.find((a) => (a.effect as KeyframeEffect).target?.closest('#scene-1'))!
    title.pause()
    title.currentTime = 0
    const target = (title.effect as KeyframeEffect).target as Element
    const before = getComputedStyle(target).opacity
    title.currentTime = 2000
    const after = getComputedStyle(target).opacity
    return { count: all.length, finite, before, after }
  })
  expect(seeks.count).toBeGreaterThan(1)
  expect(seeks.finite).toBe(true)
  expect(seeks.before).toBe('0')
  expect(seeks.after).toBe('1')
  expect(errors).toEqual([])
  expect(elsewhere).toEqual([])
})

test('a composition imports as a new scene without running its script', async ({ page }) => {
  const doc = videoDoc()
  doc.pages = doc.pages.slice(0, 1)
  const frame = await openVideo(page, doc)
  await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
  const uploads = frame.locator('[aria-label="Uploads"]')
  await expect(uploads.locator('[data-import-hyperframes]')).toBeVisible()
  await uploads
    .locator('[data-hyperframes-input]')
    .setInputFiles(join(repoRoot, 'fixtures/hyperframes/harbour-title.html'))
  // the notice is the editor's own toast, in its frame
  await expect(frame.getByText(/Imported as a new scene/).first()).toBeVisible()
  await expect(frame.getByText(/Left out: .*Scripts/).first()).toBeVisible()
  // the scene is the document's second page, its two lines of text in it
  await expect(frame.getByText('Morning at the harbour').first()).toBeVisible()
  await expect(frame.getByText('Boats leave at seven').first()).toBeVisible()
  // the timeline names the rows by their text (or the composition's own ids), not by tag
  const names = frame.locator('[data-element-row] [data-row-name]')
  await expect(names).toHaveText(['Boats leave at seven', 'Morning at the harbour', 'band'])
  const ran = await page.evaluate(() =>
    [window, ...Array.from(document.querySelectorAll('iframe')).map((f) => f.contentWindow)].some(
      (w) => {
        try {
          return !!(w as Window & { __hyperframesScriptRan?: boolean })?.__hyperframesScriptRan
        } catch {
          return false
        }
      },
    ),
  )
  expect(ran).toBe(false)
})

test('File › Open of a composition opens a new video document', async ({ page }) => {
  // the shell routes an .html composition to a new video (video.md, 5, Import); an
  // ordinary .html file still opens in Code & Text
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, join(repoRoot, 'fixtures/hyperframes/harbour-title.html'))
  const frame = await editor(page, 'design')
  await expect(frame.locator('.gladoffice-artboard[data-kind="video"]').first()).toBeAttached()
  await expect(frame.getByText('Morning at the harbour').first()).toBeVisible()
  const tab = page.locator('.tab[aria-selected="true"]')
  await expect(tab.locator('.file-tile')).toHaveClass(/\bmovie\b/)
  await expect(tab.locator('.tab-title')).toHaveText(/^harbour-title/)
  // what the import left out is named in the shell's notice
  await expect(page.getByText(/as a new video\. Left out: .*Scripts/).first()).toBeVisible()
})

test('a composition zip is measured on the content origin and its elements land where it placed them', async ({
  page,
}, testInfo) => {
  // a composition whose boxes are known: a band, a title and a picture of the zip's own
  // (the title on one line in any sans-serif face: a wrapped title's box grows with its lines)
  const PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const html = `<!doctype html><html><head><style>
    body { margin: 0 }
    #root { position: relative; width: 1280px; height: 720px; background: #0b1d2a }
    #band { position: absolute; left: 0; top: 520px; width: 1280px; height: 80px; background: #f2b134 }
    #title { position: absolute; left: 120px; top: 240px; width: 1040px; height: 120px; margin: 0;
      font: 700 48px/120px sans-serif; color: #ffffff }
    #logo { position: absolute; left: 200px; top: 100px; width: 64px; height: 48px }
  </style></head><body>
  <div id="root" data-composition-id="placed" data-start="0" data-duration="4" data-width="1280" data-height="720">
    <div id="band"></div>
    <h1 id="title" data-start="0" data-duration="4">Placed by the composition</h1>
    <img id="logo" src="media/logo.png" data-start="0" data-duration="4">
  </div>
  <script>window.parent.__hyperframesScriptRan = true</script>
  </body></html>`
  const zip = testInfo.outputPath('placed.zip')
  writeFileSync(
    zip,
    zipSync({ 'index.html': strToU8(html), 'media/logo.png': Buffer.from(PNG, 'base64') }),
  )
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, zip)
  const frame = await editor(page, 'design')
  await expect(frame.locator('.gladoffice-artboard[data-kind="video"]').first()).toBeAttached()
  await expect(frame.getByText('Placed by the composition').first()).toBeVisible()
  // measured by the content origin's page (the app's port + 10), not on the app's origin
  const app = new URL(page.url())
  const content = `${app.protocol}//${app.hostname}:${Number(app.port) + 10}/measure-hyperframes`
  expect(asked.some((url) => url.startsWith(content))).toBe(true)
  // the frame is gone once it has answered; no frame of the file was left on the app's origin
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [document, ...Array.from(document.querySelectorAll('iframe'), (f) => f.contentDocument)]
            .flatMap((d) => Array.from(d?.querySelectorAll('iframe') ?? []))
            .filter(
              (f) => /measure-hyperframes/.test(f.src) || /data-composition-id/.test(f.srcdoc),
            ).length,
      ),
    )
    .toBe(0)
  const placed = await frame.locator('.artboard-page-shell [data-el-type]').evaluateAll((els) =>
    els.map((e) => {
      const s = (e as HTMLElement).style
      return [e.getAttribute('data-el-type'), ...[s.left, s.top, s.width, s.height].map(parseFloat)]
    }),
  )
  const near = (got: unknown[] | undefined, want: unknown[]) => {
    expect(got?.[0]).toBe(want[0])
    for (let i = 1; i < want.length; i++)
      expect(Math.abs((got![i] as number) - (want[i] as number))).toBeLessThanOrEqual(1)
  }
  const byType = (type: string) => placed.filter((p) => p[0] === type)
  near(byType('shape')[0], ['shape', 0, 520, 1280, 80])
  near(byType('text')[0], ['text', 120, 240, 1040, 120])
  near(byType('image')[0], ['image', 200, 100, 64, 48])
  const ran = await page.evaluate(() =>
    [window, ...Array.from(document.querySelectorAll('iframe')).map((f) => f.contentWindow)].some(
      (w) => {
        try {
          return !!(w as Window & { __hyperframesScriptRan?: boolean })?.__hyperframesScriptRan
        } catch {
          return false
        }
      },
    ),
  )
  expect(ran).toBe(false)
})

test('the measuring page runs nothing of an uncleaned composition and loads nothing the cleaning missed', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const app = new URL(page.url())
  const content = `${app.protocol}//${app.hostname}:${Number(app.port) + 10}`
  // a request that is not to the two origins (and not data:/blob:) is one the page let out
  const outside: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(app.origin) && !url.startsWith(content) && !/^(data|blob):/.test(url))
      outside.push(url)
  })
  // Chromium reports a request the page's policy blocked, which never left, and then fails it
  page.on('requestfailed', (request) => {
    const at = outside.indexOf(request.url())
    if (at >= 0 && /csp/i.test(request.failure()?.errorText ?? '')) outside.splice(at, 1)
  })
  await page.route('http://evil.test/**', (route) => route.fulfill({ status: 204 }))
  // what the cleaning removes or misses, sent to the page as it is: a script, inline
  // handlers, image-set(), a CSS escape inside url() and an outside font
  const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
  const html = `<!doctype html><html><head><style>
    body { margin: 0 }
    #root { position: relative; width: 640px; height: 360px;
      background-image: image-set("http://evil.test/image-set.png" 1x) }
    #band { position: absolute; left: 0; top: 200px; width: 640px; height: 40px;
      background: url(\\68ttp\\3a //evil.test/escaped.png) }
    @font-face { font-family: Outside; src: url("http://evil.test/font.woff2") }
    #title { font-family: Outside; margin: 0 }
  </style>
  <script>parent.postMessage('script ran', '*'); fetch('http://evil.test/script')</script>
  </head><body onload="parent.postMessage('body handler ran', '*')">
  <div id="root" data-composition-id="hostile" data-start="0" data-duration="2" data-width="640" data-height="360">
    <div id="band"></div>
    <h1 id="title" data-start="0" data-duration="2">Hostile</h1>
    <img src="${GIF}" onload="parent.postMessage('handler ran', '*')" onerror="parent.postMessage('handler ran', '*')">
  </div>
  </body></html>`
  const result = await page.evaluate(
    async ({ url, html }) => {
      const heard: string[] = []
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:640px;height:360px;border:0'
      let measured: unknown
      const answered = new Promise<void>((resolve) =>
        addEventListener('message', (event) => {
          if (event.source !== frame.contentWindow) return
          const data = event.data as { type?: string } | string
          heard.push(typeof data === 'string' ? data : String(data?.type))
          if (typeof data === 'object' && data?.type === 'gladoffice-content-ready')
            frame.contentWindow!.postMessage(
              { type: 'gladoffice-content', html, name: 'hostile', notes: [] },
              '*',
            )
          if (typeof data === 'object' && data?.type === 'gladoffice-measured') {
            measured = data
            resolve()
          }
        }),
      )
      frame.src = url
      document.body.append(frame)
      await answered
      // time for a late handler or load to show itself
      await new Promise((resolve) => setTimeout(resolve, 1500))
      frame.remove()
      return { heard, measured }
    },
    { url: `${content}/${contentPages()['measure-hyperframes']}`, html },
  )
  // the measuring page's own messages (its receiver's are in page-policy.mjs), none from the
  // composition's script or handlers
  expect(result.heard).toEqual([
    'gladoffice-content-ready',
    'gladoffice-content-shown',
    'gladoffice-measured',
  ])
  const answer = result.measured as {
    error?: string
    measured?: { nodes: { kind: string; text?: string }[] }
  }
  expect(answer.error).toBeUndefined()
  // the page was laid out and measured all the same
  expect(answer.measured?.nodes.some((node) => node.text === 'Hostile')).toBe(true)
  expect(outside).toEqual([])
})
