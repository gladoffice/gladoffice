// SPDX-License-Identifier: Apache-2.0
// HyperFrames (docs/spec/video.md, 5): a video document exports a composition that opens and
// animates in a browser with no error, no script and no request elsewhere; a hand-written
// composition (fixtures/hyperframes) imports as a new scene without running its script.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  openFile,
  repoRoot,
} from './helpers'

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
  await dropFile(
    page,
    'Harbour.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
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
