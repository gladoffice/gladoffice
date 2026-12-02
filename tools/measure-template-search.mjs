// SPDX-License-Identifier: Apache-2.0
/**
 * The first template search in All (docs/spec/editors/design.md, Templates › search index;
 * quality.md, Template library): Chromium, a fresh profile per run, the gallery opened at
 * `#/templates` with its cards drawn, then a query typed key by key; the time from the first
 * keystroke until the first cards show (the first results) and until the gallery no longer
 * says "Searching…" (all of them), and the longest task the page's main thread ran
 * meanwhile. `--cpu-throttle 4` slows the page's CPU four times (DevTools' emulation, for a
 * mid-range laptop); `--network fast-4g` (or `slow-4g`) slows the network as DevTools' preset
 * of that name does, from the page's first request. Exits 1 when the median time to all
 * results is over `--max-ms`.
 *
 *   node tools/measure-template-search.mjs <base URL> [--query word] [--runs N] [--max-ms ms]
 *     [--cpu-throttle rate] [--network fast-4g|slow-4g]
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
const maxMs = Number(option('--max-ms', 3000))
const throttle = Number(option('--cpu-throttle', 1))
/** DevTools' network presets (its NetworkManager's numbers) */
const NETWORKS = {
  'fast-4g': {
    latency: 60 * 2.75,
    downloadThroughput: (9e6 / 8) * 0.9,
    uploadThroughput: (1.5e6 / 8) * 0.9,
  },
  'slow-4g': {
    latency: 150 * 3.75,
    downloadThroughput: (1.6e6 / 8) * 0.9,
    uploadThroughput: (750e3 / 8) * 0.9,
  },
}
const network = option('--network', '')
if (network && !NETWORKS[network]) throw new Error(`--network: one of ${Object.keys(NETWORKS)}`)

async function measure() {
  const browser = await chromium.launch()
  try {
    // a service worker's own fetches escape the page's network emulation: none while slowed
    const page = await browser.newPage({
      viewport: { width: 1366, height: 850 },
      ...(network ? { serviceWorkers: 'block' } : {}),
    })
    const cdp = await page.context().newCDPSession(page)
    // the network is slowed from the start: the gallery's first cards come in the same way
    if (network)
      await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NETWORKS[network] })
    await page.goto(`${base}#/templates`, { timeout: 300_000 })
    const gallery = page.locator('#template-gallery')
    await gallery.getByTestId('template-card').first().waitFor({ timeout: 300_000 })
    if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })
    // the main thread's tasks from here on, and when the first cards of the search show
    await page.evaluate(() => {
      const state = { tasks: /** @type {number[]} */ ([]), first: 0, cleared: false }
      Object.assign(globalThis, { __search: state })
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) state.tasks.push(entry.duration)
      }).observe({ type: 'longtask' })
      const cards = () =>
        globalThis.document.querySelectorAll('#template-gallery [data-testid="template-card"]')
          .length
      const watch = () => {
        if (!state.cleared) state.cleared = cards() === 0
        else if (!state.first && cards() > 0) state.first = performance.now()
        if (!state.first) globalThis.requestAnimationFrame(watch)
      }
      state.start = performance.now()
      globalThis.requestAnimationFrame(watch)
    })
    const search = gallery.locator('[data-gallery-search]')
    await search.focus()
    await page.keyboard.type(query)
    await page.waitForFunction(
      () =>
        !globalThis.document.querySelector('#template-gallery')?.textContent?.includes('Searching'),
      null,
      { timeout: 600_000, polling: 50 },
    )
    const { start, first, tasks, all } = await page.evaluate(() => ({
      ...globalThis.__search,
      all: performance.now(),
    }))
    const cards = await gallery.getByTestId('template-card').count()
    return {
      first: Math.round((first || all) - start),
      ms: Math.round(all - start),
      cards,
      longestTask: Math.round(Math.max(0, ...tasks)),
    }
  } finally {
    await browser.close()
  }
}

const results = []
for (let run = 0; run < runs; run++) {
  const result = await measure()
  results.push(result)
  console.log(
    `run ${run + 1}: "${query}" in All, first results ${result.first} ms, all ${result.ms} ms, ${result.cards} cards, longest main-thread task ${result.longestTask} ms`,
  )
}
const median = (key) =>
  results.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(results.length / 2)]
console.log(
  `median: first results ${median('first')} ms, all ${median('ms')} ms (limit ${maxMs} ms)`,
)
if (median('ms') > maxMs) process.exitCode = 1
