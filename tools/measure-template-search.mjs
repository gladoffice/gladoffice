// SPDX-License-Identifier: Apache-2.0
/**
 * The first template search in All (docs/spec/editors/design.md, Templates › search index;
 * quality.md, Template library): Chromium, a fresh profile per run, the gallery opened at
 * `#/templates` with its cards drawn, then a query typed; the time from the keystrokes until
 * the gallery no longer says "Searching…", and the longest task the page's main thread ran
 * meanwhile. Exits 1 when the median time is over `--max-ms`.
 *
 *   node tools/measure-template-search.mjs <base URL> [--query word] [--runs N] [--max-ms ms]
 *
 * Wall-clock time on a loaded machine says little: compare runs on an idle machine, or
 * alternate the builds compared.
 */
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at < 0 ? fallback : args[at + 1]
}
const base = (
  args.find((arg, at) => !arg.startsWith('--') && !args[at - 1]?.startsWith('--')) ??
  'http://127.0.0.1:4174/'
).replace(/\/?$/, '/')
const query = option('--query', 'birthday')
const runs = Number(option('--runs', 3))
const maxMs = Number(option('--max-ms', 2000))

async function measure() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
    await page.goto(`${base}#/templates`)
    const gallery = page.locator('#template-gallery')
    await gallery.getByTestId('template-card').first().waitFor({ timeout: 120_000 })
    // the main thread's tasks from here on
    await page.evaluate(() => {
      const tasks = []
      Object.assign(globalThis, { __searchTasks: tasks })
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) tasks.push(entry.duration)
      }).observe({ type: 'longtask' })
    })
    const start = Date.now()
    await gallery.locator('[data-gallery-search]').fill(query)
    await page.waitForFunction(
      () =>
        !globalThis.document.querySelector('#template-gallery')?.textContent?.includes('Searching'),
      null,
      { timeout: 300_000, polling: 50 },
    )
    const ms = Date.now() - start
    const cards = await gallery.getByTestId('template-card').count()
    const tasks = await page.evaluate(() => /** @type {number[]} */ (globalThis.__searchTasks))
    return { ms, cards, longestTask: Math.round(Math.max(0, ...tasks)) }
  } finally {
    await browser.close()
  }
}

const results = []
for (let run = 0; run < runs; run++) {
  const result = await measure()
  results.push(result)
  console.log(
    `run ${run + 1}: "${query}" in All answered in ${result.ms} ms, ${result.cards} cards, longest main-thread task ${result.longestTask} ms`,
  )
}
const median = results.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(results.length / 2)]
console.log(`median ${median} ms (limit ${maxMs} ms)`)
if (median > maxMs) process.exitCode = 1
