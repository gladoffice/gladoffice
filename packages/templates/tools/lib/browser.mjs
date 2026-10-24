// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { createServer } from 'vite'
import { chromium, firefox, webkit } from 'playwright'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

/** Boot (or reuse via GLADOFFICE_RENDER_URL) the artboard dev server and open render.html */
export async function withRenderPage(fn, opts = {}) {
  let server = null
  let base = process.env.GLADOFFICE_RENDER_URL
  if (!base) {
    server = await createServer({
      configFile: DEV_CONFIG,
      server: { port: 0, strictPort: false },
      logLevel: 'error',
    })
    await server.listen()
    base = server.resolvedUrls.local[0]
  }
  try {
    return await withBrowser(async (page) => {
      await page.goto(new URL('render.html', base).href)
      await page.waitForFunction(() => typeof window.__renderPage === 'function', null, {
        timeout: 60_000,
      })
      return fn(page)
    }, opts)
  } finally {
    await server?.close()
  }
}

/** asset:<file> → data URL read from disk, so renders need no asset server */
export function inlineAssetsForRender(t) {
  const copy = JSON.parse(JSON.stringify(t))
  const mime = { webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg' }
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && el.src.startsWith('asset:')) {
        const name = el.src.slice(6)
        try {
          const buf = readFileSync(join(TEMPLATES_ROOT, 'assets', 'img', name))
          el.src = `data:${mime[name.split('.').pop()]};base64,${buf.toString('base64')}`
        } catch {
          el.src = ''
        }
      } else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of copy.pages) visit(p.elements)
  return copy
}
