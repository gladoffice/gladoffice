// SPDX-License-Identifier: Apache-2.0
// Code elements in an exported page (docs/spec/code-layer.md, 7, Websites): the runtime the
// export writes (site.gen.js) frames each running element in a sandboxed srcdoc frame whose
// worker runs the script on the page's clock with its scroll, and nothing leaves the page.
// The page is served from a site of nowhere the test answers itself, as is the one the
// script tries to reach, so every request is seen and none is sent.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page, type Worker } from '@playwright/test'

const SITE = 'https://site.gladoffice.invalid'
const PROBE = 'https://probe.gladoffice.invalid'
const RUNTIME = readFileSync(
  join(__dirname, '../../packages/artboard/src/code/site.gen.js'),
  'utf8',
)
const FRAME_HASH = /^\/\/ frame script (sha256-\S+)$/m.exec(RUNTIME)![1]!

// the script draws red, keeps what it was asked for, and tries every way out
const SCRIPT = `
glad.render = (t, info) => {
  glad.ctx.fillStyle = 'rgb(255, 0, 0)'
  glad.ctx.fillRect(0, 0, glad.width, glad.height)
  glad.t = t
  glad.info = info
}
fetch('${PROBE}/fetch').catch(() => {})
try { importScripts('${PROBE}/import.js') } catch {}
try { new Worker('${PROBE}/worker.js') } catch {}
import('${PROBE}/module.js').catch(() => {})
`

const init = { script: SCRIPT, runtime: 'canvas2d', params: {}, seed: 1, width: 300, height: 150 }
const attr = JSON.stringify({ init, posterTime: 0 }).replace(/&/g, '&amp;').replace(/'/g, '&#39;')
/** the page script as the export ends it (code/site-text.ts codeSiteStart), after its MOTION */
const PAGE_SCRIPT = `var MOTION = 'full';
${RUNTIME}
gladofficeCodeSite.runSiteCode((document.currentScript && document.currentScript.closest('[data-html-page]')) || document, MOTION !== 'full');`

/** the exported page; `external`: its scripts as files, under a policy like Present's */
const html = (external: boolean) => `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;height:3000px">
<div data-el-id="c" data-code-run='${attr}' style="position:absolute;left:0;top:0;width:300px;height:150px"><img alt="" data-poster src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
${external ? '<script src="/js/site.js"></script>' : `<script>${PAGE_SCRIPT}</script>`}
</body></html>`

async function serve(page: Page, external: boolean) {
  // every request that left the page reaches this route, which answers it here
  const requests: string[] = []
  await page.context().route(/^https?:\/\//, (route) => {
    const url = route.request().url()
    requests.push(url)
    const path = new URL(url).pathname
    if (!url.startsWith(SITE)) return route.fulfill({ status: 204 })
    // a folder export wraps each page script in a function of its own (bundle.ts folderHtmlFiles)
    const js = { '/js/site.js': `(function(){\n${PAGE_SCRIPT}\n})();` }[path]
    if (js !== undefined) return route.fulfill({ body: js, contentType: 'text/javascript' })
    return route.fulfill({
      body: html(external),
      contentType: 'text/html',
      headers: external
        ? {
            'Content-Security-Policy': `default-src 'none'; script-src ${SITE} '${FRAME_HASH}' blob: data:; img-src data: blob:; style-src 'unsafe-inline'; sandbox allow-scripts`,
          }
        : {},
    })
  })
  await page.goto(`${SITE}/index.html`)
  return requests
}

async function codeWorker(page: Page): Promise<Worker> {
  let found: Worker | undefined
  await expect
    .poll(async () => {
      for (const worker of page.workers())
        if (await worker.evaluate(() => 'glad' in self).catch(() => false)) found = worker
      return !!found
    })
    .toBe(true)
  return found!
}

const drawn = (worker: Worker) =>
  worker.evaluate(() => {
    const glad = (
      self as unknown as {
        glad: { t?: number; info?: { scroll?: number }; ctx: OffscreenCanvasRenderingContext2D }
      }
    ).glad
    const [r, g, b] = glad.ctx.getImageData(1, 1, 1, 1).data
    return { t: glad.t ?? -1, scroll: glad.info?.scroll ?? -1, rgb: [r, g, b] }
  })

for (const external of [false, true])
  test(`an exported page runs its code with no outside request${external ? ', under a policy like Present’s' : ''}`, async ({
    page,
  }) => {
    const requests = await serve(page, external)
    const worker = await codeWorker(page)
    await expect.poll(async () => (await drawn(worker)).t).toBeGreaterThan(0.3)
    expect((await drawn(worker)).rgb).toEqual([255, 0, 0])
    // the poster hides under the first frame; the frame is sandboxed and out of the tab order
    await expect(page.locator('[data-poster]')).toBeHidden()
    const frame = page.locator('[data-el-id="c"] iframe')
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
    await expect(frame).toHaveAttribute('aria-hidden', 'true')
    // the page's scroll reaches the script
    expect((await drawn(worker)).scroll).toBe(0)
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(async () => (await drawn(worker)).scroll).toBe(1)
    // only the page's own files were asked for: nothing of the probe, nothing else
    const own = external ? [`${SITE}/index.html`, `${SITE}/js/site.js`] : [`${SITE}/index.html`]
    expect(requests.filter((url) => !url.startsWith('data:') && !url.startsWith('blob:'))).toEqual(
      own,
    )
  })
