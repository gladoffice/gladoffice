// SPDX-License-Identifier: Apache-2.0
// No editor before the first open (docs/spec/shell.md, Home): a browser tab downloads only
// the editors it opens; the installed app prefetches for offline use.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { closeActive, dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

test.skip(({ browserName }) => browserName !== 'chromium', 'navigator.connection is Chromium-only')

type Connection = { type?: string; effectiveType?: string; saveData?: boolean }

/**
 * Open Home with an emulated connection (and a usage history), as a browser tab or as the
 * installed app, recording requests.
 */
async function openHome(
  page: Page,
  connection: Connection,
  { history, installed = false }: { history?: object; installed?: boolean } = {},
) {
  await page.addInitScript(
    ([connection, history, installed]) => {
      Object.defineProperty(Navigator.prototype, 'connection', {
        configurable: true,
        get: () => ({ ...connection, addEventListener() {}, removeEventListener() {} }),
      })
      // iOS's flag for an app on the Home Screen, the simplest installed-app signal
      if (installed)
        Object.defineProperty(Navigator.prototype, 'standalone', {
          configurable: true,
          get: () => true,
        })
      if (history) localStorage.setItem('gladoffice-editor-use', JSON.stringify(history))
    },
    [connection, history, installed] as const,
  )
  const requested: string[] = []
  page.on('request', (request) => requested.push(new URL(request.url()).pathname))
  await page.goto('/')
  await expect(page.locator('main')).toBeVisible()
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
  return { requested, files, own, openingOf }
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

test('Home in a browser tab downloads no editor code, even on hover', async ({ page }) => {
  const home = await openHome(page, unmetered)
  // Home's template strip draws its previews with chunks the design and slides editors
  // share (PageThumbnail, PageRenderer…): let it settle before pointing at the cards
  await expect(
    page.locator('.templates-section [data-card-frame] [dir="ltr"]').first(),
  ).toBeVisible({ timeout: 30_000 })
  await quiet(home.requested)
  for (const card of await page.locator('.create-card').all()) {
    await card.hover()
    await card.focus()
  }
  // longer than an idle prefetch takes to start
  await page.waitForTimeout(10_000)
  for (const kind of ['docs', 'sheets', 'pdf', 'code', 'music'])
    expect(home.own(kind).filter((file) => home.requested.includes(file))).toEqual([])
  expect(home.requested.some((path) => path.endsWith('.wasm'))).toBe(false)
})

test('opening one editor in a browser tab downloads no other editor', async ({ page }) => {
  await fallbackFileApis(page)
  const home = await openHome(page, unmetered)
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  await editor(page, 'docs')
  const docs = home.openingOf('docs')
  await expect
    .poll(() => docs.every((file) => home.requested.includes(file)), { timeout: 30_000 })
    .toBe(true)
  await page.waitForTimeout(10_000)
  for (const kind of ['sheets', 'pdf', 'code', 'music'])
    expect(home.own(kind).filter((file) => home.requested.includes(file))).toEqual([])
  expect(home.requested.some((path) => /xlsx_wasm/.test(path))).toBe(false)
})

test('Home in a browser tab prefetches the opening of the editor used last while idle', async ({
  page,
  context,
}) => {
  await fallbackFileApis(page)
  const home = await openHome(page, unmetered)
  await dropFile(
    page,
    'recent.docx',
    readFileSync(resolve(repoRoot, 'fixtures/docs/01-styles-headings.docx')),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  await editor(page, 'docs')
  await closeActive(page)
  // forget every downloaded file but keep the recent files: a later visit with a cold cache
  await page.evaluate(async () => {
    for (const registration of await navigator.serviceWorker.getRegistrations())
      await registration.unregister()
    for (const name of await caches.keys()) await caches.delete(name)
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.clearBrowserCache')
  home.requested.length = 0
  await page.reload()
  await expect(page.locator('.recent-file-name', { hasText: 'recent.docx' })).toBeVisible()
  const docs = home.openingOf('docs')
  await expect
    .poll(() => docs.every((file) => home.requested.includes(file)), { timeout: 30_000 })
    .toBe(true)
  // no other editor
  for (const kind of ['sheets', 'pdf', 'code', 'music'])
    expect(home.own(kind).filter((file) => home.requested.includes(file))).toEqual([])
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
