// SPDX-License-Identifier: MIT
/**
 * The image library's measurements in a browser (IMAGES.md, Image library records):
 * Chromium decodes WebP, PNG, JPEG and SVG alike, so no image library is needed. Each
 * picture is drawn with its longest side `MEASURE_SIDE` px and measured in the page by
 * `scripts/picture-measure.mjs` itself; one page per processor works at once. Pictures
 * and the module are served to the pages by a local server on a free port.
 */
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withBrowser } from '../lib/browser.mjs'

const MODULE = fileURLToPath(new URL('../../scripts/picture-measure.mjs', import.meta.url))
const MODULE_PATH = '/picture-measure.mjs'
const MIME = {
  webp: 'image/webp',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  mjs: 'text/javascript',
}

/**
 * Measures `items` (`{ name, prompt? }`, pictures in `dir`). Resolves to one result per
 * item, in order: `{ name, palette, textSide, cutout }`, or `{ name, error }` when the
 * picture cannot be drawn. `onProgress(done, total)` is called as batches finish.
 * @param {string} dir
 * @param {{ name: string, prompt?: string }[]} items
 * @param {{ pages?: number, batch?: number, onProgress?: (done: number, total: number) => void }} [options]
 */
export async function measurePictures(dir, items, options = {}) {
  const { pages = Math.max(1, availableParallelism() - 1), batch = 8, onProgress } = options
  if (!items.length) return []
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
    try {
      const name = path.slice(1)
      if (path !== MODULE_PATH && (!name || name.includes('/') || name.startsWith('.')))
        throw new Error('not a picture')
      const body = readFileSync(path === MODULE_PATH ? MODULE : join(dir, name))
      response.writeHead(200, {
        'content-type': MIME[path.split('.').pop()] ?? 'application/octet-stream',
      })
      response.end(body)
    } catch {
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  const address = server.address()
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/`
  try {
    return await withBrowser(async (first) => {
      const browser = first.context().browser()
      const workers = [first]
      for (let i = 1; i < Math.min(pages, Math.ceil(items.length / batch)); i++)
        workers.push(await browser.newPage())
      // an empty page on the server's origin, so the module and pictures are same-origin
      await Promise.all(workers.map((page) => page.goto(`${base}${MODULE_PATH.slice(1)}`)))
      const out = new Array(items.length)
      let next = 0
      let done = 0
      await Promise.all(
        workers.map(async (page) => {
          while (next < items.length) {
            const from = next
            next += batch
            const chunk = items.slice(from, from + batch)
            const results = await page.evaluate(measureInPage, {
              base,
              module: `${base}${MODULE_PATH.slice(1)}`,
              items: chunk.map(({ name, prompt }) => ({ name, prompt: prompt ?? '' })),
            })
            results.forEach((result, j) => (out[from + j] = { name: chunk[j].name, ...result }))
            done += chunk.length
            onProgress?.(done, items.length)
          }
        }),
      )
      return out
    })
  } finally {
    server.close()
  }
}

/** In the page: each picture drawn small and measured. */
async function measureInPage({ base, module, items }) {
  const measure = await import(module)
  const side = measure.MEASURE_SIDE
  return Promise.all(
    items.map(async ({ name, prompt }) => {
      try {
        const response = await fetch(base + encodeURIComponent(name))
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const blob = await response.blob()
        let source
        let w
        let h
        if (blob.type === 'image/svg+xml') {
          source = new Image()
          source.src = URL.createObjectURL(blob)
          await source.decode()
          w = source.naturalWidth || 300
          h = source.naturalHeight || 150
        } else {
          source = await createImageBitmap(blob)
          w = source.width
          h = source.height
        }
        const k = side / Math.max(w, h)
        w = Math.max(1, Math.round(w * k))
        h = Math.max(1, Math.round(h * k))
        const canvas = new OffscreenCanvas(w, h)
        const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (
          canvas.getContext('2d', { willReadFrequently: true })
        )
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(source, 0, 0, w, h)
        if (source instanceof HTMLImageElement) URL.revokeObjectURL(source.src)
        else source.close()
        return measure.measurePixels(ctx.getImageData(0, 0, w, h).data, w, h, prompt)
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) }
      }
    }),
  )
}
