// SPDX-License-Identifier: Apache-2.0
/**
 * Requests and bytes of each editor's first open (docs/spec/quality.md, Budgets: requests
 * per first open). Chromium, a cold profile per run, a blank document opened from its
 * deep link (`/#/new/<kind>`), counted until the editor is ready.
 *
 *   node tools/measure-first-open.mjs <base URL> [dist] [--save-data] [--runs N] [--json file]
 *
 * Per editor: every request the page and its service worker made (`all`, HTTP cache and
 * service worker answers included), those that downloaded a body (`network`), the
 * distinct URLs among them, and their size at Brotli quality 11 as the build records it
 * (`gladoffice-build.json` → `sizes`; the host compresses every file it serves).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name) => {
  const at = args.indexOf(name)
  return at < 0 ? undefined : args[at + 1]
}
const positional = args.filter(
  (arg, at) => !arg.startsWith('--') && !['--runs', '--json'].includes(args[at - 1]),
)
const base = positional[0] ?? 'http://127.0.0.1:4260/'
const dist = resolve(positional[1] ?? 'dist')
const saveData = flag('--save-data')
const runs = Number(option('--runs') ?? 1)
const brotli = new Map(
  JSON.parse(readFileSync(resolve(dist, 'gladoffice-build.json'), 'utf8')).sizes.map((entry) => [
    entry.file,
    entry.brotli,
  ]),
)
const KINDS = { docs: 'doc', sheets: 'sheet', slides: 'slides', pdf: 'pdf' }
const ready = {
  sheets: (frame) => frame.locator('#univer-container canvas'),
  pdf: (frame) => frame.getByTestId('page-0').locator('canvas'),
}

async function measure(kind) {
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1366, height: 850 } })
  if (saveData)
    await context.addInitScript(() =>
      Object.defineProperty(Navigator.prototype, 'connection', {
        configurable: true,
        get: () => ({ saveData: true, addEventListener() {}, removeEventListener() {} }),
      }),
    )
  const requests = []
  const settled = []
  context.on('requestfinished', (request) =>
    settled.push(
      (async () => {
        // a worker that closed takes its requests' details with it
        const response = await request.response().catch(() => null)
        const sizes = await request.sizes().catch(() => ({ responseBodySize: 0 }))
        requests.push({
          url: request.url(),
          type: request.resourceType(),
          worker: !!request.serviceWorker(),
          fromWorker: response?.fromServiceWorker() ?? false,
          body: sizes.responseBodySize,
        })
      })(),
    ),
  )
  const page = await context.newPage()
  await page.goto(new URL(`#/new/${KINDS[kind]}`, base).href)
  const frame = page.frameLocator(`iframe[data-editor-kind="${kind}"]`).last()
  await frame.locator('.gladoffice-file-menu-trigger').first().waitFor({ timeout: 180_000 })
  await page
    .locator('.editor-panel:not([hidden]) .editor-loading')
    .waitFor({ state: 'detached', timeout: 180_000 })
    .catch(() => {})
  await ready[kind]?.(frame).first().waitFor({ timeout: 180_000 })
  // what the open started and still finishes
  await page.waitForTimeout(2000)
  // a request whose details never come (a worker gone mid-response) does not hold the run
  await Promise.race([Promise.all(settled), page.waitForTimeout(15_000)])
  await browser.close()
  const network = requests.filter((request) => !request.fromWorker && request.body > 0)
  const unique = [...new Set(network.map((request) => new URL(request.url).pathname.slice(1)))]
  return {
    all: requests.length,
    network: network.length,
    unique: unique.length,
    brotli: unique.reduce(
      (total, file) =>
        total + (brotli.get(file) ?? network.find((r) => r.url.endsWith(`/${file}`))?.body ?? 0),
      0,
    ),
    types: Object.fromEntries(
      Object.entries(
        unique.reduce((counts, file) => {
          const type = /\.(\w+)$/.exec(file)?.[1] ?? 'html'
          counts[type] = (counts[type] ?? 0) + 1
          return counts
        }, {}),
      ),
    ),
  }
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]
const results = {}
for (const kind of Object.keys(KINDS)) {
  const samples = []
  for (let run = 0; run < runs; run++) samples.push(await measure(kind))
  const pick = (key) => median(samples.map((sample) => sample[key]))
  results[kind] = {
    all: pick('all'),
    network: pick('network'),
    unique: pick('unique'),
    brotli: pick('brotli'),
    types: samples[0].types,
  }
  const r = results[kind]
  console.log(
    `${kind}${saveData ? ' (Save-Data)' : ''}: ${r.all} requests, ${r.network} over the network, ${r.unique} distinct files, ${(r.brotli / 1024).toFixed(0)} KiB Brotli ${JSON.stringify(r.types)}`,
  )
}
const out = option('--json')
if (out) writeFileSync(out, JSON.stringify(results, null, 1))
