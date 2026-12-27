// SPDX-License-Identifier: Apache-2.0
// No editor before the first open (docs/spec/shell.md, Home): a browser tab preloads the
// main editors' openings after 10 s idle on an unmetered connection; the installed app
// prefetches for offline use.
import { expect, test, type Page } from '@playwright/test'
import { editor, emulateConnection, fallbackFileApis, type Connection } from './helpers'

/**
 * Open Home with an emulated connection (and a usage history), as a browser tab or as the
 * installed app, recording requests.
 */
async function openHome(
  page: Page,
  connection: Connection,
  { history, installed = false }: { history?: object; installed?: boolean } = {},
) {
  await emulateConnection(page, connection)
  await page.addInitScript(
    ([history, installed]) => {
      // iOS's flag for an app on the Home Screen, the simplest installed-app signal
      if (installed)
        Object.defineProperty(Navigator.prototype, 'standalone', {
          configurable: true,
          get: () => true,
        })
      if (history) localStorage.setItem('gladoffice.shell.editorUse', JSON.stringify(history))
    },
    [history, installed] as const,
  )
  const requested: string[] = []
  page.on('request', (request) => requested.push(new URL(request.url()).pathname))
  await page.goto('/')
  await expect(page.locator('main')).toBeVisible()
  /** what the shell page itself loaded, before any idle preload */
  const shell = [...requested]
  const editors = await page.evaluate(
    async () =>
      ((await (await fetch('editor-preload.json')).json()) as { editors: Record<string, string[]> })
        .editors,
  )
  const opening = await page.evaluate(
    async () =>
      ((await (await fetch('editor-preload.json')).json()) as { opening: Record<string, string[]> })
        .opening,
  )
  const files = (kind: string) =>
    (editors[kind] ?? []).map((file) => new URL(file, page.url()).pathname)
  /** The files of `kind` no other editor shares. */
  const own = (kind: string) => {
    const others = new Set(
      Object.entries(editors)
        .filter(([other]) => other !== kind && !(kind === 'slides' && other === 'design'))
        .flatMap(([other]) => files(other)),
    )
    return files(kind).filter((file) => !others.has(file))
  }
  const openingOf = (kind: string) =>
    (opening[kind] ?? []).map((file) => new URL(file, page.url()).pathname)
  return { requested, shell, files, own, openingOf }
}

/** Wait until the page has made no new request for a second. */
async function quiet(requested: string[]) {
  let seen = -1
  await expect
    .poll(
      () => {
        const was = seen
        seen = requested.length
        return seen === was
      },
      { intervals: [1000], timeout: 20_000 },
    )
    .toBe(true)
}

const unmetered = { type: 'wifi', effectiveType: '4g', saveData: false }

async function timings(page: Page) {
  return page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
    return {
      interactive: navigation.domInteractive,
      load: navigation.loadEventStart,
      started: Object.fromEntries(
        performance
          .getEntriesByType('resource')
          .map((entry) => [new URL(entry.name).pathname, entry.startTime]),
      ),
    }
  })
}

test('a first visit idle 10 s on Home fetches the Docs, PDF and artboard openings and not Sheets', async ({
  page,
}) => {
  const home = await openHome(page, unmetered)
  // pointing at the cards is no activity and fetches nothing
  for (const card of await page.locator('.create-card').all()) await card.hover()
  const wanted = ['docs', 'pdf', 'slides'].flatMap((kind) => home.openingOf(kind))
  // a file the service worker precached with the shell (sw.js, SHELL) is held already and
  // the preload skips it; the worker's own fetches never reach the page's request list
  const held = (files: string[]) =>
    page.evaluate(
      async (files) =>
        (
          await Promise.all(files.map(async (file) => ((await caches.match(file)) ? file : '')))
        ).filter(Boolean),
      files,
    )
  await expect
    .poll(
      async () => {
        const missing = wanted.filter((file) => !home.requested.includes(file))
        const cached = await held(missing)
        return missing.filter((file) => !cached.includes(file))
      },
      { timeout: 45_000 },
    )
    .toEqual([])
  // The shell module starts counting idle time after parsing. Load is a separate gate.
  const { interactive, load, started } = await timings(page)
  for (const file of [...home.own('docs'), ...home.own('pdf')].filter((path) => started[path]))
    expect(started[file]).toBeGreaterThanOrEqual(Math.max(load, interactive + 9_500))
  await quiet(home.requested)
  // never an editor this browser has not used
  for (const kind of ['sheets', 'code'])
    expect(home.own(kind).filter((file) => home.requested.includes(file))).toEqual([])
  expect(home.requested.some((path) => /xlsx_wasm/.test(path))).toBe(false)
})

test('Home with Save-Data fetches no editor code while idle', async ({ page }) => {
  const home = await openHome(page, { saveData: true })
  await page.waitForTimeout(15_000)
  for (const kind of ['docs', 'sheets', 'pdf', 'code'])
    expect(home.own(kind).filter((file) => home.requested.includes(file))).toEqual([])
  expect(home.requested.some((path) => path.endsWith('.wasm'))).toBe(false)
})

test.describe('without the service worker', () => {
  // DevTools throttling does not reach a service worker's own fetches
  test.use({ serviceWorkers: 'block' })

  test('opening an editor during the idle preload gets its files first', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'network emulation needs the DevTools protocol')
    await fallbackFileApis(page)
    // slow enough that the preload (several MB) is still running when Sheets opens
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 20,
      downloadThroughput: 1_000_000,
      uploadThroughput: 1_000_000,
    })
    const home = await openHome(page, unmetered)
    /** when each file was first in */
    const finished = new Map<string, number>()
    const asked: [string, number][] = []
    page.on('request', (request) => asked.push([new URL(request.url()).pathname, Date.now()]))
    page.on('requestfinished', (request) => {
      const { pathname } = new URL(request.url())
      if (!finished.has(pathname)) finished.set(pathname, Date.now())
    })
    const sheets = home.openingOf('sheets')
    // the preload's files that Sheets itself never asks for
    // (a chunk the shell page loaded itself, such as connect-meta, is no preload file)
    const preload = ['docs', 'pdf', 'slides']
      .flatMap((kind) => home.openingOf(kind))
      .filter((file) => !home.files('sheets').includes(file) && !home.shell.includes(file))
    // the idle preload has begun: a file only Docs or PDF uses was asked for
    const started = [...home.own('docs'), ...home.own('pdf')]
    await expect
      .poll(() => started.some((file) => home.requested.includes(file)), { timeout: 45_000 })
      .toBe(true)
    await page.locator('.create-card.sheets').click()
    await expect
      .poll(() => sheets.every((file) => finished.has(file)), { timeout: 90_000 })
      .toBe(true)
    // not the time now: the poll sees the last file up to a second late, and the preload may
    // already have gone on
    const done = Math.max(...sheets.map((file) => finished.get(file)!))
    // from the opening's first request until its files are in, no preload file starts: what
    // was in flight and not needed was aborted
    const opened = asked.find(([file]) => home.own('sheets').includes(file))![1]
    expect(
      asked.filter(([file, at]) => at > opened && at < done && preload.includes(file)),
    ).toEqual([])
    // and the preload is not done: Sheets did not wait for it
    expect(preload.every((file) => finished.has(file))).toBe(false)
    await editor(page, 'sheets')
  })
})

test('the installed app on a metered connection prefetches the editor used before', async ({
  page,
}) => {
  const home = await openHome(
    page,
    { saveData: true },
    { history: { music: { n: 3, at: Date.now() } }, installed: true },
  )
  const music = home.own('music')
  expect(music.length).toBeGreaterThan(0)
  await expect
    .poll(() => music.every((file) => home.requested.includes(file)), { timeout: 30_000 })
    .toBe(true)
  // no other editor's own files, and no spreadsheet engine
  for (const kind of ['docs', 'sheets', 'pdf', 'code'])
    expect(home.own(kind).filter((file) => home.requested.includes(file))).toEqual([])
  expect(home.requested.some((path) => /xlsx_wasm/.test(path))).toBe(false)
})

test('the installed app on an unmetered connection prefetches the editors', async ({ page }) => {
  const home = await openHome(page, unmetered, { installed: true })
  await expect
    .poll(
      () =>
        ['docs', 'sheets', 'code'].every((kind) =>
          home.own(kind).some((file) => home.requested.includes(file)),
        ),
      { timeout: 45_000 },
    )
    .toBe(true)
})
