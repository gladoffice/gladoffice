// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { createServer } from 'vite'
import { chromium, firefox, webkit } from 'playwright'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assetName, forEachPictureSource } from '../../scripts/picture-sources.mjs'
import { inlineModelsFromDisk } from '../../scripts/model-sources.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const TEMPLATES_ROOT = join(here, '..', '..')
/** the artboard dev harness serves render.html (packages/artboard/dev) */
const DEV_CONFIG = join(TEMPLATES_ROOT, '..', 'artboard', 'dev', 'vite.config.ts')

/**
 * Chromium by default; GLADOFFICE_RENDER_BROWSER=firefox or webkit where Chromium cannot
 * start (a sandboxed machine). Renders compare best within one engine.
 */
async function launch() {
  const engine = process.env.GLADOFFICE_RENDER_BROWSER
  if (engine === 'firefox') return await firefox.launch()
  if (engine === 'webkit') return await webkit.launch()
  if (engine && engine !== 'chromium')
    throw new Error(
      `GLADOFFICE_RENDER_BROWSER must be chromium, firefox or webkit, not "${engine}"`,
    )
  try {
    return await chromium.launch()
  } catch {
    // fall back to the system Chrome when Playwright's browser isn't installed
    return await chromium.launch({ channel: 'chrome' })
  }
}

export async function withBrowser(fn, { deviceScaleFactor = 1 } = {}) {
  const browser = await launch()
  try {
    const page = await browser.newPage({ deviceScaleFactor })
    return await fn(page)
  } finally {
    await browser.close()
  }
}

/**
 * The viewport for page `index` of a template: the page's own height (long web pages) or
 * the template's, in whole pixels as browsers want them, rounded up so nothing is cut.
 */
export const viewportOf = (t, index) => ({
  width: Math.ceil(t.width),
  height: Math.ceil(t.pages[index].height ?? t.height),
})

/**
 * Boot (or reuse via GLADOFFICE_RENDER_URL) the artboard dev server and open render.html, or
 * another of its pages (`opts.page`, ready once `window[opts.ready]` is a function)
 */
export async function withRenderPage(fn, opts = {}) {
  const { page: path = 'render.html', ready = '__renderPage', ...browserOpts } = opts
  let server = null
  let base = process.env.GLADOFFICE_RENDER_URL
  if (!base) {
    server = await createServer({
      configFile: DEV_CONFIG,
      server: { port: 0, strictPort: false },
      logLevel: 'error',
    })
    await server.listen()
    base = /** @type {NonNullable<typeof server.resolvedUrls>} */ (server.resolvedUrls).local[0]
  }
  try {
    return await withBrowser(async (page) => {
      // a cold dev server (a fresh checkout, a busy machine) takes longer than goto's 30 s
      await page.goto(new URL(path, base).href, { timeout: 120_000 })
      await page.waitForFunction((name) => typeof window[name] === 'function', ready, {
        timeout: 60_000,
      })
      return fn(page)
    }, browserOpts)
  } finally {
    await server?.close()
  }
}

/**
 * asset:<file> → data URL read from disk in every picture source (images, page backgrounds,
 * picture and texture fills), so renders need no asset server. A missing picture leaves an
 * empty frame, or no background or fill. `fields` limits it to some of them
 * (`'image'`, `'background'`, `'fill'`).
 */
export function inlineAssetsForRender(t, { fields = ['image', 'background', 'fill'] } = {}) {
  const copy = JSON.parse(JSON.stringify(t))
  const mime = { webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg' }
  const files = new Map()
  const read = (name) => {
    if (!files.has(name))
      try {
        const buf = readFileSync(join(TEMPLATES_ROOT, 'assets', 'img', name))
        files.set(name, `data:${mime[name.split('.').pop()]};base64,${buf.toString('base64')}`)
      } catch {
        files.set(name, '')
      }
    return files.get(name)
  }
  forEachPictureSource(copy, ({ field, holder }) => {
    const name = fields.includes(field) ? assetName(holder.src) : undefined
    if (name !== undefined) holder.src = read(name)
  })
  const drop = (els) => {
    for (const el of els ?? []) {
      if (el.fillImage && !el.fillImage.src) delete el.fillImage
      drop(el.children)
    }
  }
  for (const p of copy.pages) {
    if (p.backgroundImage && !p.backgroundImage.src) delete p.backgroundImage
    drop(p.elements)
  }
  // the library models, as the editor embeds them when a template opens
  return inlineModelsFromDisk(copy).template
}
