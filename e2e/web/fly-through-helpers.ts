// SPDX-License-Identifier: Apache-2.0
// Shared steps of the continuous-fly-through specs (docs/spec/fly-through.md, 8): a template opened
// in its editor, a recorder of what the fly-through draws frame by frame, and an exported site
// served from its unzipped folder.
import {
  expect,
  type BrowserContext,
  type Frame,
  type FrameLocator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, normalize } from 'node:path'
import { unzipSync } from 'fflate'
import { editor, fallbackFileApis, type Kind } from './helpers'

/** opens `/new?template=<id>` in the editor its category picks; the frame and its document */
export async function openTemplate(
  page: Page,
  id: string,
): Promise<{ frame: FrameLocator; inner: Frame }> {
  await fallbackFileApis(page)
  await page.goto(`/new?template=${id}`)
  const host = page.locator('.editor-panel:not([hidden]) iframe[data-editor-kind]').last()
  await expect(host).toBeVisible({ timeout: 60_000 })
  const kind = (await host.getAttribute('data-editor-kind')) as Kind
  const frame = (await editor(page, kind)) as FrameLocator
  const inner = (await (await host.elementHandle())!.contentFrame())!
  await expect(frame.locator('.artboard-viewport [data-artboard-page]').first()).toBeVisible()
  return { frame, inner }
}

/** reads an attribute, `style:<property>` for an inline style, or `pixels` for a canvas */
interface Probe {
  selector: string
  read: string
  /** the nth match of `selector` (default the first) */
  index?: number
}
type ProbeRow = Record<string, string | null>

/**
 * Records `probes` on every animation frame of `target` until the next `startProbes` there;
 * rows the same as the one before are left out. Read them with `probeRows`.
 */
export async function startProbes(target: Page | Frame, probes: Record<string, Probe>) {
  await target.evaluate((probes) => {
    type Rec = { rows: Record<string, string | null>[]; last: string; id: number }
    const w = window as unknown as { __flyThroughProbe?: Rec }
    if (w.__flyThroughProbe) cancelAnimationFrame(w.__flyThroughProbe.id)
    const rec: Rec = (w.__flyThroughProbe = { rows: [], last: '', id: 0 })
    const pixels = Object.values(probes).some(({ read }) => read === 'pixels')
      ? document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      : null
    const size = 16
    if (pixels) {
      pixels.canvas.width = size
      pixels.canvas.height = size
    }
    const tick = () => {
      const row: Record<string, string | null> = {}
      for (const [name, p] of Object.entries(probes)) {
        const el = document.querySelectorAll(p.selector)[p.index ?? 0] as HTMLElement | undefined
        if (pixels && p.read === 'pixels' && el instanceof HTMLCanvasElement) {
          // Keep the frame samples small and skip the empty canvas while the renderer loads.
          pixels.clearRect(0, 0, size, size)
          pixels.drawImage(el, 0, 0, size, size)
          const data = pixels.getImageData(0, 0, size, size).data
          row[name] = data.some((channel) => channel !== 0) ? data.toString() : null
        } else {
          row[name] = !el
            ? null
            : p.read.startsWith('style:')
              ? el.style.getPropertyValue(p.read.slice(6))
              : el.getAttribute(p.read)
        }
      }
      const key = JSON.stringify(row)
      if (key !== rec.last) rec.rows.push(row)
      rec.last = key
      rec.id = requestAnimationFrame(tick)
    }
    rec.id = requestAnimationFrame(tick)
  }, probes)
}

export const probeRows = (target: Page | Frame): Promise<ProbeRow[]> =>
  target.evaluate(
    () =>
      (window as unknown as { __flyThroughProbe?: { rows: ProbeRow[] } }).__flyThroughProbe?.rows ??
      [],
  )

/** the distinct non-empty values a probe has had */
export const seen = (rows: ProbeRow[], name: string) =>
  new Set(rows.map((r) => r[name]).filter((v): v is string => !!v))

/**
 * File › Export design › Export as HTML with the dialog's default (a deck one file, a website
 * a zip folder), unzipped: the folder whose index.html opens the export.
 */
export async function exportHtml(
  page: Page,
  frame: FrameLocator,
  testInfo: TestInfo,
  name: string,
): Promise<string> {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const file = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(file)
  const dir = testInfo.outputPath(name)
  mkdirSync(dir, { recursive: true })
  if (file.endsWith('.html')) writeFileSync(join(dir, 'index.html'), readFileSync(file))
  else
    for (const [path, bytes] of Object.entries(unzipSync(new Uint8Array(readFileSync(file))))) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), bytes)
    }
  return dir
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
}

/**
 * Serves the folder `dir` to every page of `context` at the returned address, as a static
 * host would (a file:// page may not load its module scripts); no port is opened.
 */
export async function serveFolder(context: BrowserContext, dir: string, host: string) {
  const base = `http://${host}/`
  await context.route(`${base}**`, async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname)
    const file = normalize(join(dir, path.endsWith('/') ? `${path}index.html` : path))
    if (!file.startsWith(normalize(dir))) return route.fulfill({ status: 403 })
    try {
      const body = readFileSync(file)
      await route.fulfill({
        body,
        headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' },
      })
    } catch {
      await route.fulfill({ status: 404, body: '' })
    }
  })
  return base
}
