// SPDX-License-Identifier: Apache-2.0
// A window opened before a release asks for a lazy chunk the release removed
// (docs/spec/architecture.md, Build and hosting › A release removes the previous
// release's lazy chunks). A server in the test plays the host: it serves the web build,
// answers a missing path with index.html as Cloudflare Pages does, and "releases" a new
// build by renaming the JavaScript chunks (and every reference) and the worker's
// version, without touching dist/ on disk.
//
// Needs a production build (`bun run build:web`). Serves on GLADOFFICE_TEST_STALE_PORT
// (default: the lane's preview port + 20, docs/testing/e2e.md, Ports); run with
// GLADOFFICE_TEST_URL set so Playwright starts no preview of its own.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { isViewer } from '../../apps/web/src/file-kind'
import { homeCardRegistry } from '../../apps/web/src/shell-registry'
import { headersForPath, parseStaticHeaders } from '../../apps/web/config/static-headers'
import {
  dropFile,
  editor,
  fallbackFileApis,
  lanePort,
  repoRoot,
  savedSession,
  saveDownload,
} from './helpers'

const port = Number(process.env.GLADOFFICE_TEST_STALE_PORT ?? lanePort(20))
const origin = `http://127.0.0.1:${port}`
const root = resolve(process.env.GLADOFFICE_TEST_DIST ?? join(repoRoot, 'dist'))

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
}
const textual = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest'])

/** a file of the build the host does not answer, as when a visit ends before it was fetched */
let unreachable: RegExp | undefined

/** what the host serves: the build as built, or after a release */
type Release =
  | { kind: 'built' }
  /** the chunk is renamed everywhere and the worker has a new version */
  | { kind: 'renamed' }
  /** the chunk is simply gone, nothing else changed */
  | { kind: 'missing' }
  /** the chunk loads but throws while it runs: a fault in this build, not a release */
  | { kind: 'throwing' }

function findPresentChunk(): string | undefined {
  try {
    return readdirSync(join(root, 'assets')).find((name) => /^present-[\w-]+\.js$/.test(name))
  } catch {
    return undefined
  }
}
const presentChunk = findPresentChunk()
// Rewriting imports changes their parent chunks too. Give those new URLs, as a real
// content-hashed build does, rather than reusing WebKit's loaded module identities.
const renamedChunks = new Map(
  presentChunk
    ? readdirSync(join(root, 'assets'))
        .filter((name) => name.endsWith('.js'))
        .map((name) => [name, name.replace(/\.js$/, '-next.js')])
    : [],
)
const originalChunks = new Map([...renamedChunks].map(([old, next]) => [next, old]))
let release: Release = { kind: 'built' }
let server: Server | undefined

function file(pathname: string): Buffer | undefined {
  const path = resolve(root, `.${decodeURIComponent(pathname)}`)
  if (!path.startsWith(root + sep)) return undefined
  try {
    return statSync(path).isFile() ? readFileSync(path) : undefined
  } catch {
    return undefined
  }
}

function serve(pathname: string): { body: Buffer; type: string } {
  let path = pathname.endsWith('/') ? `${pathname}index.html` : pathname
  const gone = `/assets/${presentChunk}`
  if (release.kind === 'throwing' && path === gone)
    return { body: Buffer.from("throw new Error('broken lazy module')\n"), type: types['.js']! }
  if (release.kind !== 'built' && path === gone) path = '/missing'
  if (release.kind === 'renamed' && path.startsWith('/assets/')) {
    const name = path.slice('/assets/'.length)
    const original = originalChunks.get(name)
    if (original) path = `/assets/${original}`
    else if (renamedChunks.has(name)) path = '/missing'
  }
  let body = file(path)
  // the host's single-page fallback for a missing path
  if (!body) return { body: file('/index.html')!, type: types['.html']! }
  const extension = extname(path)
  if (release.kind === 'renamed' && textual.has(extension)) {
    let text = body
      .toString('utf8')
      .replace(/[\w.-]+\.js\b/g, (name) => renamedChunks.get(name) ?? name)
    if (path === '/sw.js')
      text = text.replace(/const VERSION = "([^"]+)"/, 'const VERSION = "$1-next"')
    body = Buffer.from(text)
  }
  return { body, type: types[extension] ?? 'application/octet-stream' }
}

test.skip(!presentChunk, 'needs a production build with the Present chunk')
test.use({ baseURL: origin, viewport: { width: 1440, height: 900 } })

test.beforeAll(async () => {
  const rules = parseStaticHeaders(readFileSync(join(root, '_headers'), 'utf8'))
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', origin)
    if (unreachable?.test(pathname)) return void response.writeHead(503).end()
    const { body, type } = serve(pathname)
    for (const [name, value] of Object.entries(headersForPath(rules, pathname)))
      response.setHeader(name, value)
    // A release must be seen at once; the browser's HTTP cache would hide it.
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Type', type)
    response.writeHead(200).end(request.method === 'HEAD' ? undefined : body)
  })
  await new Promise<void>((done) => server!.listen(port, '127.0.0.1', done))
})

test.afterAll(async () => {
  await new Promise((done) => server?.close(done))
})

test.beforeEach(async ({ page }) => {
  release = { kind: 'built' }
  unreachable = undefined
  await fallbackFileApis(page)
})

/** counts the page's own loads after the first */
function reloads(page: Page) {
  const seen = { count: -1 }
  page.on('load', () => (seen.count += 1))
  return seen
}

async function controlledShell(page: Page) {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((done) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => done(), {
          once: true,
        }),
      )
  })
}

async function newWebsite(page: Page) {
  // the Website & App card (its name starts with its visible text: accessibility.md, Label in name)
  await page.locator('.create-card.web').click()
  return editor(page, 'design')
}

/** A clean new document need not have a recovery copy yet; create one after reload. */
async function presentAfterReload(page: Page) {
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  return present(page)
}

/**
 * Present in a new website. `then` is the release that happens while the editor is
 * open: its frame already holds the old release's code, as a window open across a
 * release does. A release before the editor opens would load the new release's code.
 */
async function present(page: Page, then?: Release) {
  const frame = await newWebsite(page)
  if (then) release = then
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  return frame
}

// the stale-chunk notice, or the worker's "Update ready" offer when that came first: one
// release is one notice (docs/spec/shell.md, Notices)
const notice = (page: Page) =>
  page
    .locator('#notices')
    .getByText(/^A new version of GladOffice is available\. Reload to (continue|use it)\.$/)

test('a chunk gone after a release reloads the page once and Present then works', async ({
  page,
}) => {
  test.slow()
  const loads = reloads(page)
  await controlledShell(page)
  await present(page, { kind: 'renamed' })
  await expect.poll(() => loads.count).toBe(1)
  // the new release's worker answers now, and its shell finds the renamed chunk
  const frame = await presentAfterReload(page)
  await expect(frame.locator('[data-web-present="site"]')).toBeVisible()
  await expect(frame.locator('[data-web-present-frame]')).toHaveAttribute(
    'data-web-present-frame',
    /\.html$/,
  )
  await expect(notice(page)).toHaveCount(0)
  expect(loads.count).toBe(1)
})

test('with unsaved changes a gone chunk shows the reload notice and does not reload', async ({
  page,
}) => {
  test.slow()
  const loads = reloads(page)
  await controlledShell(page)
  await dropFile(page, 'draft.md', Buffer.from('# Draft\n'), 'text/markdown')
  const code = await editor(page, 'code')
  await code.locator('.cm-line').last().click()
  await page.keyboard.type(' unsaved')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await present(page, { kind: 'renamed' })
  await expect(notice(page)).toBeVisible()
  expect(loads.count).toBe(0)
  // Reload asks first, keeps the recovery copy and reloads into the new release
  await page.locator('#notices').getByRole('button', { name: 'Reload', exact: true }).click()
  await page.locator('#confirm-dialog button[value="confirm"]').click()
  await expect.poll(() => loads.count).toBe(1)
  const frame = await presentAfterReload(page)
  await expect(frame.locator('[data-web-present="site"]')).toBeVisible()
})

test('a chunk missing from the build the host still serves neither reloads nor offers a reload', async ({
  page,
}) => {
  // the host's page still loads this page's entry script: no release, so a reload would
  // only bring the same failure back
  const loads = reloads(page)
  await controlledShell(page)
  await present(page, { kind: 'missing' })
  // give the reload or the notice time to happen, if it would
  await page.waitForTimeout(3000)
  expect(loads.count).toBe(0)
  await expect(notice(page)).toHaveCount(0)
  expect(
    await page.evaluate(() => sessionStorage.getItem('gladoffice-stale-build-reload')),
  ).toBeNull()
})

test('a lazy chunk that throws while it runs neither reloads nor offers a reload', async ({
  page,
}) => {
  const loads = reloads(page)
  await controlledShell(page)
  await present(page, { kind: 'throwing' })
  // give the reload or the notice time to happen, if it would
  await page.waitForTimeout(3000)
  expect(loads.count).toBe(0)
  await expect(notice(page)).toHaveCount(0)
  expect(
    await page.evaluate(() => sessionStorage.getItem('gladoffice-stale-build-reload')),
  ).toBeNull()
})

/** the kinds that hold work, each with the address of a new one (a viewer only converts) */
const editable = homeCardRegistry
  .filter(({ kind }, i, all) => !isViewer(kind) && all.findIndex((c) => c.kind === kind) === i)
  .map(({ kind, newTypes }) => ({ kind, type: newTypes[0]![0] }))

/**
 * What the first edit asks for (src/prefetch.ts, `work`): every file `editor-preload.json` lists
 * for `kind` but the encoders of rare formats; none for a kind switched off in this build.
 */
const saveCode = (page: Page, kind: string): Promise<string[]> =>
  page.evaluate(async (kind) => {
    const { editors } = await (await fetch('editor-preload.json')).json()
    const files: string[] = editors[kind] ?? []
    return files.filter((file) => !/\/(?:avif_enc|fdk_aac)-/.test(file))
  }, kind)

/** whether the browser's caches hold every one of `files` */
const stored = (page: Page, files: string[]) =>
  page.evaluate(async (files) => {
    for (const file of files)
      if (!(await caches.match(new URL(file, document.baseURI)))) return false
    return true
  }, files)

/**
 * The host drops every file of the window's release. The work still gets its recovery copy and
 * is saved, from the stored files alone and with no reload.
 */
async function savedAfterRelease(page: Page, testInfo: TestInfo, kind: string) {
  const loads = reloads(page)
  release = { kind: 'renamed' }
  await expect
    .poll(async () => (await savedSession(page)).tabs.map((tab) => tab.kind), { timeout: 60_000 })
    .toEqual([kind])
  const { bytes } = await saveDownload(page, testInfo, 'kept')
  // a new text file is empty
  if (kind !== 'code') expect(bytes.length).toBeGreaterThan(0)
  expect(loads.count).toBe(-1)
}

for (const { kind, type } of editable)
  test(`after a release, work begun in a ${kind} window is recovered and saved`, async ({
    page,
  }, testInfo) => {
    test.slow()
    await controlledShell(page)
    const files = await saveCode(page, kind)
    test.skip(!files.length, `${kind} is not in this build`)
    await page.goto(`/#/new/${type}`)
    await editor(page, kind)
    // as the first edit does (the picture test below makes a real one)
    await page.evaluate(async (files) => {
      for (const file of files) await (await fetch(file)).arrayBuffer()
    }, files)
    await expect.poll(() => stored(page, files)).toBe(true)
    await savedAfterRelease(page, testInfo, kind)
  })

test("a picture's first edit stores its save code, which a release then cannot take away", async ({
  page,
}, testInfo) => {
  test.slow()
  await controlledShell(page)
  await page.locator('.create-card.image').click()
  const root = await editor(page, 'image')
  const files = await saveCode(page, 'image')
  expect(await stored(page, files)).toBe(false)
  await root.locator('[data-pe-new-layer]').click()
  await expect.poll(() => stored(page, files), { timeout: 60_000 }).toBe(true)
  await savedAfterRelease(page, testInfo, 'image')
})

test('Reload with a recovery copy that cannot be made asks, and the work stays', async ({
  page,
}) => {
  test.slow()
  await controlledShell(page)
  // neither the last visit nor this one got the encoder, and the host has it no more
  unreachable = /\/assets\/codec-[^/]+\.js$/
  await page.locator('.create-card.image').click()
  const root = await editor(page, 'image')
  await root.locator('[data-pe-new-layer]').click()
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  release = { kind: 'renamed' }
  const loads = reloads(page)
  await expect(notice(page)).toBeVisible({ timeout: 60_000 })
  await page.locator('#notices').getByRole('button', { name: 'Reload', exact: true }).click()
  await page.locator('#confirm-dialog button[value="confirm"]').click()
  const lost = page.locator('#confirm-dialog', { hasText: 'No recovery copy' })
  await expect(lost).toBeVisible({ timeout: 60_000 })
  await lost.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(lost).toBeHidden()
  // the offer stays
  await expect(notice(page)).toBeVisible()
  expect(loads.count).toBe(-1)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
})
