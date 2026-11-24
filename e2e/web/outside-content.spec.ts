// SPDX-License-Identifier: Apache-2.0
// Outside content never runs on the app's origin (docs/spec/architecture.md, Outside
// content; the 2026-11-23 audit of opened files): the embed frame opened from a link or
// framed without the editor's sandbox, and an SVG that frames it, run nothing that can
// reach the app's storage, and an opened SVG loads nothing from another site.
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, featureSvg, featureSvgOff, openFile } from './helpers'

const probe = (report: string) =>
  `<script>(function () {
    var out = { origin: self.origin }
    try { out.storage = String(localStorage.getItem('outside-probe')) } catch (e) { out.storage = e.name }
    try { out.parent = String(parent.document.title) } catch (e) { out.parent = e.name }
    try { top.__outsideRan = true } catch (e) {}
    ${report}
  })()</script>`

test('a link to the embed frame runs nothing on the app origin', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('outside-probe', 'secret'))
  await page.goto(
    `/embed-frame.html#${encodeURIComponent(probe("document.title = 'ran ' + JSON.stringify(out)"))}`,
  )
  await page.waitForTimeout(1000)
  // the page wrote nothing at the top of a tab, and its origin is opaque however opened
  await expect(page).toHaveTitle('GladOffice')
  expect(await page.evaluate(() => self.origin)).toBe('null')
  expect(
    await page.evaluate(() => {
      try {
        return localStorage.getItem('outside-probe')
      } catch (error) {
        return (error as Error).name
      }
    }),
  ).toBe('SecurityError')
})

test('the embed frame framed without a sandbox reaches neither storage nor the page', async ({
  page,
  browserName,
}) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('outside-probe', 'secret'))
  const report = await page.evaluate(
    (code) =>
      new Promise<unknown>((done) => {
        addEventListener('message', (event) => {
          if (event.data?.outside) done(event.data.outside)
        })
        const frame = document.createElement('iframe')
        // as an SVG's foreignObject did (the audit's G2): credentialless passes the page's
        // cross-origin isolation, where the browser has it
        if ('credentialless' in frame)
          (frame as HTMLIFrameElement & { credentialless: boolean }).credentialless = true
        frame.src = `/embed-frame.html#${encodeURIComponent(code)}`
        document.body.append(frame)
        setTimeout(() => done('no report'), 8000)
      }),
    probe("parent.postMessage({ outside: out }, '*')"),
  )
  // Firefox has no credentialless frames: the isolated page loads no such frame at all
  if (browserName === 'chromium' || report !== 'no report')
    expect(report).toEqual({ origin: 'null', storage: 'SecurityError', parent: 'SecurityError' })
  expect(await page.evaluate(() => 'outsideRan' in window || '__outsideRan' in window)).toBe(false)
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
})
