// SPDX-License-Identifier: Apache-2.0
/**
 * Main-thread blocking time of the file operations that run in workers (docs/spec/
 * quality.md, Long actions › Saves and opens off the page): each operation runs in
 * Chromium on a page of the web app's development server, once on the page (the inline
 * path, the code the page ran before) and once through its worker entry, on the same
 * file. For each run it prints the wall time, the page's main-thread task time (busy, short
 * tasks included; DevTools protocol `TaskDuration`), its long tasks (over 50 ms) summed, the
 * longest one, and the blocking time past 50 ms of each (total blocking time).
 *
 *   node tools/measure-main-thread-ops.mjs <dev-server-url> [--glad deck.glad]
 *     [--pptx deck.pptx] [--docx big.docx] [--only page|worker] [--json out.json]
 *
 * Start the server first (`bunx vite --config apps/web/vite.config.ts --port 4177`, never
 * the user's 4173). Each file is served to the page from disk under `/__measure/`; what a
 * run needs before it (the parsed .docx, the document to write) is made first and not
 * timed. The .glad write writes the document the .glad read of `--glad` gives; without
 * `--glad`, the deck `--pptx` imports. One run per path: the numbers are for one idle
 * machine, not a statistic.
 */
import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const url = args.find((a) => /^https?:/.test(a))
const option = (name) => {
  const at = args.indexOf(`--${name}`)
  return at < 0 ? undefined : args[at + 1]
}
if (!url) {
  console.error(
    'usage: node tools/measure-main-thread-ops.mjs <dev-server-url> [--glad f] [--pptx f] [--docx f]',
  )
  process.exit(2)
}
const files = { glad: option('glad'), pptx: option('pptx'), docx: option('docx') }
const only = option('only')
const paths = only ? [only] : ['page', 'worker']
const fsUrl = (path) => `/@fs${repo}/${path}`

/** The page-side code of each operation, by path; runs in the page (no closures). */
const MODULES = {
  gladPackage: fsUrl('packages/artboard/src/export/glad-package.ts'),
  gladCodec: fsUrl('packages/artboard/src/export/glad-codec.ts'),
  pptxArtboard: fsUrl('packages/pptx-artboard/src/index.ts'),
  pptxImport: fsUrl('packages/pptx-artboard/src/import.ts'),
  docxParse: fsUrl('apps/docs/src/renderer/parse-off-thread.ts'),
  docxBuild: fsUrl('apps/docs/src/renderer/docx-build-off-thread.ts'),
  docxJobs: fsUrl('apps/docs/src/renderer/docx-build-jobs.ts'),
}

const browser = await chromium.launch()
// an empty page on the server's origin: a site page such as /licenses starts a second Vite
// server on its first request (apps/web/config/topbar-renderer.ts), whose deps work could
// make later imports answer 504 Outdated Optimize Dep
const blank = new URL('/__measure-page', url).href
const openBlank = async (into) => {
  await into.route(blank, (route) =>
    route.fulfill({ body: '<!doctype html><title>measure</title>', contentType: 'text/html' }),
  )
  await into.goto(blank, { waitUntil: 'load' })
}
let page
// every module once, untimed: the development server may optimise new dependencies on the
// first import and reload, which fails the imports of that page (a 504 "Outdated Optimize
// Dep", seen for `fflate`); each attempt gets a browser context of its own so that no module
// cached under the old dependency hash is imported again
for (let attempt = 1; ; attempt++) {
  const context = await browser.newContext()
  page = await context.newPage()
  await openBlank(page)
  const failed = await page.evaluate(async (M) => {
    for (const path of Object.values(M))
      try {
        await import(path)
      } catch (error) {
        return `${path}: ${error}`
      }
    return null
  }, MODULES)
  if (!failed) break
  console.error(`import attempt ${attempt} failed: ${failed}`)
  if (attempt === 5) throw new Error(failed)
  await context.close()
  await new Promise((done) => setTimeout(done, 10_000))
}
await page.route('**/__measure/*', (route) => {
  const name = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '')
  const path = Object.values(files).find((file) => file && basename(file) === name)
  if (!path) return route.fulfill({ status: 404 })
  return route.fulfill({ body: readFileSync(path), contentType: 'application/octet-stream' })
})
await page.goto(blank, { waitUntil: 'load' })
await page.waitForTimeout(3000)

// the page's helpers: the long-task observer and the file fetch
await page.evaluate(() => {
  const tasks = []
  new PerformanceObserver((list) => tasks.push(...list.getEntries())).observe({
    type: 'longtask',
    buffered: false,
  })
  globalThis.__measure = {
    bytes: async (name) =>
      new Uint8Array(await (await fetch(`/__measure/${encodeURIComponent(name)}`)).arrayBuffer()),
    /** runs `work` in a task of its own, then waits for its long tasks to be reported */
    async time(work) {
      await new Promise((done) => setTimeout(done, 100))
      const from = performance.now()
      await work()
      const to = performance.now()
      await new Promise((done) => setTimeout(done, 500))
      const mine = tasks.filter((t) => t.startTime + t.duration > from && t.startTime < to)
      const sum = mine.reduce((total, t) => total + t.duration, 0)
      return {
        wallMs: Math.round(to - from),
        longTaskMs: Math.round(sum),
        longestMs: Math.round(Math.max(0, ...mine.map((t) => t.duration))),
        blockingMs: Math.round(mine.reduce((total, t) => total + Math.max(0, t.duration - 50), 0)),
        tasks: mine.length,
      }
    },
  }
})

const cdp = await page.context().newCDPSession(page)
await cdp.send('Performance.enable')
/** the page's main-thread task time so far, in ms (short tasks included) */
const taskTime = async () =>
  1000 *
  ((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration')
    ?.value ?? 0)

const results = []
/** `prepare` (untimed) leaves the operation in `globalThis.__job`; then it is timed */
const report = async (operation, path, prepare, args) => {
  await page.evaluate(prepare, args)
  const before = await taskTime()
  const result = await page.evaluate(() => globalThis.__measure.time(globalThis.__job))
  // the 0.6 s of waiting around the work is idle, so it adds next to nothing
  result.busyMs = Math.round((await taskTime()) - before)
  results.push({ operation, path, ...result })
  console.log(
    `${operation.padEnd(12)} ${path.padEnd(7)} wall ${String(result.wallMs).padStart(6)} ms  ` +
      `busy ${String(result.busyMs).padStart(6)} ms  ` +
      `long tasks ${String(result.longTaskMs).padStart(6)} ms (${result.tasks})  ` +
      `longest ${String(result.longestMs).padStart(5)} ms  blocking ${result.blockingMs} ms`,
  )
}

if (files.pptx)
  for (const path of paths)
    await report(
      'importPptx',
      path,
      async ({ M, name, path }) => {
        const bytes = await globalThis.__measure.bytes(name)
        const index = await import(M.pptxArtboard)
        const inline = await import(M.pptxImport)
        globalThis.__job = () =>
          path === 'worker'
            ? index.importPptxOffThread(bytes, { name: 'deck' })
            : // as Slides opened a deck before: the embedded fonts were decoded in a worker
              // of their own, so their decode is left out here; the rest ran on the page
              inline.importPptx(bytes, { name: 'deck', decodeFonts: async (files) => files })
      },
      { M: MODULES, name: basename(files.pptx), path },
    )

if (files.glad || files.pptx)
  for (const operation of ['readGlad', 'writeGlad']) {
    if (operation === 'readGlad' && !files.glad) continue
    for (const path of paths)
      await report(
        operation,
        path,
        async ({ M, glad, pptx, operation, path }) => {
          const [pack, codec] = await Promise.all([import(M.gladPackage), import(M.gladCodec)])
          const api = path === 'worker' ? pack : codec
          const bytes = glad ? await globalThis.__measure.bytes(glad) : null
          if (operation === 'readGlad') return void (globalThis.__job = () => api.readGlad(bytes))
          const doc = bytes
            ? await codec.readGlad(bytes)
            : (
                await (
                  await import(M.pptxImport)
                ).importPptx(await globalThis.__measure.bytes(pptx))
              ).doc
          // a fresh media cache: a first save, every medium packed
          globalThis.__job = () => api.writeGlad(doc, new Map())
        },
        {
          M: MODULES,
          glad: files.glad && basename(files.glad),
          pptx: files.pptx && basename(files.pptx),
          operation,
          path,
        },
      )
  }

if (files.docx)
  for (const path of paths)
    await report(
      'docx build',
      path,
      async ({ M, name, path }) => {
        const [{ parseDocxOffThread }, build, jobs] = await Promise.all([
          import(M.docxParse),
          import(M.docxBuild),
          import(M.docxJobs),
        ])
        const parsed = await parseDocxOffThread(await globalThis.__measure.bytes(name))
        // every tenth paragraph edited, the rest kept: a save after a round of edits
        const saveBlocks = parsed.blocks
          .filter((b) => !b.hidden)
          .map((b, i) =>
            i % 10 === 0 && b.type === 'paragraph'
              ? {
                  kind: 'generated',
                  docxIndex: b.docxIndex,
                  block: { type: 'paragraph', runs: [{ text: `edited ${i}` }] },
                }
              : { kind: 'original', docxIndex: b.docxIndex },
          )
        const request = {
          parsed,
          saveBlocks,
          options: {},
          pmJson: { type: 'doc', content: [] },
          chartPatches: [],
        }
        globalThis.__job = () =>
          path === 'worker' ? build.buildDocxOffThread(request) : jobs.runDocxBuild(request)
      },
      { M: MODULES, name: basename(files.docx), path },
    )

await browser.close()
const out = option('json')
if (out) (await import('node:fs')).writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`)
