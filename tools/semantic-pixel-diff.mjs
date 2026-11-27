// SPDX-License-Identifier: Apache-2.0
// Compare every page of a frozen template sample using the two checkouts' CLI source exports.
// TMPDIR=... flock ... nice -n 15 node tools/semantic-pixel-diff.mjs <reference> <templates> <output>
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright'
import { inlineAssetsForRender } from '../packages/templates/tools/lib/browser.mjs'

const require = createRequire(import.meta.url)
const { PNG } = require('pngjs')
const current = fileURLToPath(new URL('..', import.meta.url))
const [reference, input, output] = process.argv.slice(2).map((path) => resolve(path))
if (!reference || !input || !output)
  throw new Error(
    'Usage: semantic-pixel-diff.mjs <reference checkout> <snapshot folder> <output folder>',
  )
const widths = [1440, 768, 390]
const origin = 'https://semantic-export.test'
const fonts = join(current, 'packages/fonts/hosted')
const names = (await readdir(input)).filter((name) => name.endsWith('.json')).sort()
if (!names.length) throw new Error('The snapshot folder has no template JSON.')
await mkdir(output, { recursive: true })

async function cliSources(tree) {
  const cli = await import(pathToFileURL(join(tree, 'packages/cli/design-page.mjs')).href)
  const { code } = await cli.bundleDesignPage()
  const stages = new Map()
  return {
    code,
    async stage(kind) {
      if (!kind) return ''
      if (!stages.has(kind)) {
        // The CLI bundle leaves worker URLs empty. Supply the export with the corresponding
        // self-contained stage module from the same tree, as the editor's worker pipeline does.
        const result = await build({
          entryPoints: [join(tree, 'packages/artboard/src/stage/site', `${kind}.ts`)],
          bundle: true,
          write: false,
          format: 'esm',
          platform: 'browser',
          conditions: ['svelte', 'browser'],
          define: { 'import.meta.env': '{}' },
          loader: { '.svg': 'text' },
          plugins: [cli.rawText, cli.svelte, cli.noNode],
          logLevel: 'error',
        })
        stages.set(kind, result.outputFiles[0].text)
      }
      return stages.get(kind)
    },
  }
}

function documentFrom(template) {
  const doc = inlineAssetsForRender(template)
  return {
    schema: 6,
    id: doc.id,
    kind: 'site',
    name: doc.name,
    width: doc.width,
    height: doc.height,
    pages: doc.pages,
    colorScheme: doc.colorScheme,
    createdAt: 0,
    updatedAt: 0,
    // The generated share thumbnail is outside the rendered page and can be supplied explicitly.
    site: {
      shareImage:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=',
    },
  }
}

console.log('Loading the CLI from the reference and current source trees.')
const before = await cliSources(reference)
const after = await cliSources(current)
const browser = await chromium.launch()
let siteFiles = {}
const siteServer = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname).slice(1)
  const body = siteFiles[path]
  if (!body) {
    response.writeHead(404).end()
    return
  }
  const type = {
    html: 'text/html; charset=utf-8',
    css: 'text/css',
    js: 'text/javascript',
    json: 'application/json',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    webp: 'image/webp',
    woff: 'font/woff',
    woff2: 'font/woff2',
  }[path.split('.').at(-1)]
  response
    .writeHead(200, {
      'Content-Type': type ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    })
    .end(body)
})
try {
  siteServer.listen(0, '127.0.0.1')
  await once(siteServer, 'listening')
  const captureOrigin = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (siteServer.address()).port}`
  const context = await browser.newContext({
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    viewport: { width: widths[0], height: 900 },
  })
  let stageSource = ''
  await context.route(origin + '/**', async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname)
    if (path === '/cli') {
      return route.request().resourceType() === 'fetch'
        ? route.fulfill({ contentType: 'text/javascript', body: stageSource })
        : route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8>' })
    }
    if (path.startsWith('/hosted/'))
      return route
        .fulfill({ path: join(fonts, path.slice('/hosted/'.length)) })
        .catch(() => route.abort())
    return route.fulfill({ status: 404 })
  })

  async function openCli(sources) {
    const page = await context.newPage()
    page.setDefaultTimeout(120_000)
    await page.goto(origin + '/cli')
    await page.addScriptTag({ content: sources.code })
    return page
  }

  const referencePage = await openCli(before)
  const currentPage = await openCli(after)
  const capture = await context.newPage()
  await capture.route(
    (url) => url.origin !== captureOrigin,
    (route) => route.abort(),
  )

  async function exportSite(page, sources, doc, stageKind) {
    stageSource = await sources.stage(stageKind)
    await page.bringToFront()
    const { bytes } = await page.evaluate(async (doc) => {
      const work = globalThis.gladofficeExportHtml(doc, { format: 'folder', exact: false })
      const deadline = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('CLI export stalled for five minutes.')), 300_000),
      )
      return Promise.race([work, deadline])
    }, doc)
    const parts = []
    const chunk = 4 * 1024 * 1024
    for (let offset = 0; offset < bytes; offset += chunk) {
      const base64 = await page.evaluate(
        ({ offset, chunk }) => globalThis.gladofficeExportChunk(offset, chunk),
        { offset, chunk },
      )
      parts.push(Buffer.from(base64, 'base64'))
    }
    return unzipSync(Buffer.concat(parts))
  }

  async function screenshot(files, path, width) {
    siteFiles = files
    await capture.setViewportSize({ width, height: 900 })
    const response = await capture.goto(captureOrigin + '/' + path, { timeout: 120_000 })
    if (!response?.ok()) throw new Error(`Cannot open ${path}: ${response?.status()}`)
    // runs in the page: its document, not Node's
    await capture.evaluate(async () => {
      const { document, requestAnimationFrame } = globalThis
      await document.fonts.ready
      await Promise.all(Array.from(document.images, (image) => image.decode().catch(() => {})))
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
    return capture.screenshot({ fullPage: true, animations: 'disabled', timeout: 120_000 })
  }

  console.log(`Comparing ${names.length} templates at ${widths.join(', ')} px.`)
  let pages = 0
  let total = 0
  let max = 0
  let maxChannel = 0
  let changed = 0
  for (const name of names) {
    const template = JSON.parse(await readFile(join(input, name), 'utf8'))
    const stageKinds = new Set(template.pages.flatMap((page) => page.stage?.kind ?? []))
    if (stageKinds.size > 1) throw new Error(`${name}: multiple stage runtimes in one template`)
    const doc = documentFrom(template)
    const stageKind = stageKinds.values().next().value
    console.log(`${template.id}: exporting reference and current HTML.`)
    const old = await exportSite(referencePage, before, doc, stageKind)
    const next = await exportSite(currentPage, after, doc, stageKind)
    await capture.bringToFront()
    const pagesOf = (site) =>
      Object.keys(site)
        .filter((path) => path.endsWith('.html'))
        .sort()
    const paths = pagesOf(old)
    if (paths.length !== doc.pages.length || paths.join('\n') !== pagesOf(next).join('\n'))
      throw new Error(`${name}: exported page names differ from the reference or template.`)
    let templateDiff = 0
    for (const path of paths) {
      pages++
      for (const width of widths) {
        const a = await screenshot(old, path, width)
        const b = await screenshot(next, path, width)
        const { pixels, channel } = difference(a, b)
        if (pixels) {
          const dir = join(output, template.id, dirname(path))
          const stem = join(dir, `${basename(path, '.html')}-${width}`)
          await mkdir(dir, { recursive: true })
          await writeFile(stem + '-before.png', a)
          await writeFile(stem + '-after.png', b)
          console.log(
            `  ${path} @ ${width}: ${pixels} differing pixels, max channel delta ${channel}.`,
          )
          changed++
        }
        templateDiff += pixels
        total += pixels
        max = Math.max(max, pixels)
        maxChannel = Math.max(maxChannel, channel)
      }
    }
    console.log(`${template.id}: ${paths.length} pages, ${templateDiff} differing pixels.`)
  }
  console.log(`${pages} pages × ${widths.length} widths = ${pages * widths.length} comparisons.`)
  console.log(
    `Differing pixels: ${total} total, ${max} max per screenshot, ${maxChannel} max channel delta in ${changed} comparisons.`,
  )
  process.exitCode = total ? 1 : 0
} finally {
  await browser.close()
  siteServer.close()
}

function difference(a, b) {
  if (a.equals(b)) return { pixels: 0, channel: 0 }
  const left = PNG.sync.read(a)
  const right = PNG.sync.read(b)
  if (left.width !== right.width) throw new Error('Screenshot widths differ.')
  let pixels = Math.abs(left.height - right.height) * left.width
  let channel = pixels ? 255 : 0
  const shared = Math.min(left.data.length, right.data.length)
  for (let i = 0; i < shared; i += 4) {
    const delta = Math.max(
      Math.abs(left.data[i] - right.data[i]),
      Math.abs(left.data[i + 1] - right.data[i + 1]),
      Math.abs(left.data[i + 2] - right.data[i + 2]),
      Math.abs(left.data[i + 3] - right.data[i + 3]),
    )
    if (delta) pixels++
    channel = Math.max(channel, delta)
  }
  return { pixels, channel }
}
