// SPDX-License-Identifier: Apache-2.0
// Idle prefetch spares metered data (docs/spec/shell.md, Home): Home with no clicks.
import { expect, test, type Page } from '@playwright/test'

test.skip(({ browserName }) => browserName !== 'chromium', 'navigator.connection is Chromium-only')

type Connection = { type?: string; effectiveType?: string; saveData?: boolean }

/** Open Home with an emulated connection (and a usage history), recording requests. */
async function openHome(page: Page, connection: Connection, history?: object) {
  await page.addInitScript(
    ([connection, history]) => {
      Object.defineProperty(Navigator.prototype, 'connection', {
        configurable: true,
        get: () => ({ ...connection, addEventListener() {}, removeEventListener() {} }),
      })
      if (history) localStorage.setItem('gladoffice-editor-use', JSON.stringify(history))
    },
    [connection, history] as const,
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
  return { requested, files, own }
}

const editorFile = (path: string) => /\.(?:js|css|wasm)$/.test(path)

test('Home on a metered first visit downloads no editor code', async ({ page }) => {
  const home = await openHome(page, { type: 'cellular', effectiveType: '4g' })
  // Home's template strip draws its previews with chunks the design and slides editors
  // share (PageThumbnail, PageRenderer…): let it settle, a preview drawn and the network
  // quiet for a second, before counting what comes later
  await expect(
    page.locator('.templates-section [data-card-frame] [dir="ltr"]').first(),
  ).toBeVisible({
    timeout: 30_000,
  })
  let seen = -1
  await expect
    .poll(
      () => {
        const was = seen
        seen = home.requested.length
        return seen === was
      },
      { intervals: [1000], timeout: 20_000 },
    )
    .toBe(true)
  const before = new Set(home.requested)
  // longer than the idle prefetch takes to start on an unmetered connection
  await page.waitForTimeout(10_000)
  const later = home.requested.filter((path) => !before.has(path) && editorFile(path))
  const allEditorFiles = new Set(
    ['docs', 'sheets', 'slides', 'pdf', 'code', 'music'].flatMap(home.files),
  )
  expect(later.filter((path) => allEditorFiles.has(path))).toEqual([])
  // over the whole visit: no file only one editor uses, and no spreadsheet engine
  for (const kind of ['docs', 'sheets', 'pdf', 'code'])
    expect(home.own(kind).filter((file) => home.requested.includes(file))).toEqual([])
  expect(home.requested.some((path) => path.endsWith('.wasm'))).toBe(false)
})

test('Home on a metered connection prefetches the editor used before', async ({ page }) => {
  const home = await openHome(page, { saveData: true }, { music: { n: 3, at: Date.now() } })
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

test('Home on an unmetered connection prefetches the editors', async ({ page }) => {
  const home = await openHome(page, { type: 'wifi', effectiveType: '4g', saveData: false })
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
