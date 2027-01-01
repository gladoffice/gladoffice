#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Post-deploy smoke test (docs/spec/quality.md, Release process): checks a deployed
 * GladOffice, the main site and its font, template and picture sites, with plain fetches
 * and a headless Chromium. Run it after every deploy:
 *
 *   node tools/smoke-deploy.mjs
 *
 * Defaults are the production sites (docs/spec/architecture.md, Build and hosting). Each
 * can be overridden by a flag or an environment variable; a local multi-server run
 * passes the ports the build was made for:
 *
 *   node tools/smoke-deploy.mjs --main http://127.0.0.1:4180/ \
 *     --tmpl http://127.0.0.1:4181/ --img http://127.0.0.1:4182/,http://127.0.0.1:4183/ \
 *     --font http://127.0.0.1:4184/
 *
 * Flags (environment variable in brackets):
 *   --main <url>   the main site [GLADOFFICE_SMOKE_MAIN] (https://gladoffice.com/)
 *   --font <url>   the font site [GLADOFFICE_SMOKE_FONT] (https://font0.gladoffice.com/)
 *   --tmpl <url>   the template site [GLADOFFICE_SMOKE_TMPL] (https://tmpl0.gladoffice.com/)
 *   --img <urls>   the picture sites in order, comma-separated [GLADOFFICE_SMOKE_IMG]
 *                  (https://img0.gladoffice.com/ to https://img3.gladoffice.com/)
 *   --usercontent <url>  the content origin [GLADOFFICE_SMOKE_USERCONTENT]
 *                  (https://usercontent.gladoffice.com/); its pages are read from dist-usercontent/
 *   --no-convert-open  skip opening a .doc through the converter (it downloads ~35 MB)
 *   --only <names>     run only these checks, comma-separated (see CHECKS below)
 *   --headed           show the browser
 *
 * Exit code 0 when every check passes, 1 otherwise. Each line says PASS or FAIL, the
 * check and what it saw. Nothing is changed on the sites.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { templateShardFile } from '../packages/templates/scripts/shards.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const PRODUCTION = {
  main: 'https://gladoffice.com/',
  font: 'https://font0.gladoffice.com/',
  tmpl: 'https://tmpl0.gladoffice.com/',
  img: 'https://img0.gladoffice.com/,https://img1.gladoffice.com/,https://img2.gladoffice.com/,https://img3.gladoffice.com/',
  usercontent: 'https://usercontent.gladoffice.com/',
}

/** One file of each kind and the editor it opens in (small fixtures from the repository). */
const FILES = [
  { name: 'simple.docx', path: 'fixtures/generated/simple.docx', kind: 'docs' },
  { name: 'blank.xlsx', path: 'fixtures/blank/blank.xlsx', kind: 'sheets' },
  { name: 'blank.pptx', path: 'fixtures/blank/blank.pptx', kind: 'slides' },
  { name: 'sample.pdf', path: 'e2e/web/fixtures/pdf/sample.pdf', kind: 'pdf' },
  {
    name: 'morning-light.gladmusic',
    path: 'fixtures/music/morning-light.gladmusic',
    kind: 'music',
  },
  { name: 'smoke.md', text: '# Smoke\n\nGladOffice opens Markdown.\n', kind: 'code' },
  {
    name: 'smoke.glad',
    // the shortest document that opens (apps/web/public/agents.md), saved as a .glad package
    doc: {
      name: 'Smoke',
      id: 'smoke',
      width: 1080,
      height: 1080,
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [
            { id: 't', type: 'text', x: 140, y: 480, width: 800, height: 120, text: 'Smoke' },
          ],
        },
      ],
    },
    kind: 'design',
  },
]
/**
 * A document as a .glad package (docs/spec/editors/design.md, The .glad file), by the app's own
 * writer
 * @param {object} doc
 */
async function gladBytes(doc) {
  await import('../packages/templates/tools/lib/ts-imports.mjs')
  const { writeGlad } = await import('../packages/artboard/src/export/glad-package.ts')
  return writeGlad(/** @type {any} */ (doc))
}
const LEGACY_DOC = 'packages/file-parse/tests/fixtures/legacy-sample.doc'
/** editors drawn in the page itself, not in a frame */
const PAGE_KINDS = new Set(['code', 'music'])

const { values: flags } = parseArgs({
  options: {
    main: { type: 'string' },
    font: { type: 'string' },
    tmpl: { type: 'string' },
    img: { type: 'string' },
    usercontent: { type: 'string' },
    'no-convert-open': { type: 'boolean', default: false },
    only: { type: 'string' },
    headed: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
})
if (flags.help) {
  const source = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  console.log(
    /** @type {RegExpExecArray} */ (/\/\*\*([\s\S]*?)\*\//.exec(source))[1].replace(/^ \* ?/gm, ''),
  )
  process.exit(0)
}

/** a site's base URL, ending with a slash */
const base = (url) => new URL(url.endsWith('/') ? url : `${url}/`).href
const sites = {
  main: base(flags.main ?? process.env.GLADOFFICE_SMOKE_MAIN ?? PRODUCTION.main),
  font: base(flags.font ?? process.env.GLADOFFICE_SMOKE_FONT ?? PRODUCTION.font),
  tmpl: base(flags.tmpl ?? process.env.GLADOFFICE_SMOKE_TMPL ?? PRODUCTION.tmpl),
  usercontent: base(
    flags.usercontent ?? process.env.GLADOFFICE_SMOKE_USERCONTENT ?? PRODUCTION.usercontent,
  ),
  img: (flags.img ?? process.env.GLADOFFICE_SMOKE_IMG ?? PRODUCTION.img)
    .split(',')
    .filter(Boolean)
    .map(base),
}
const origin = (url) => new URL(url).origin

// ── reporting ────────────────────────────────────────────────────────────────

const results = []
/** a failed expectation inside a check */
class Fail extends Error {}
/**
 * @param {unknown} ok
 * @param {string} message
 * @returns {asserts ok}
 */
function expect(ok, message) {
  if (!ok) throw new Fail(message)
}
async function check(name, run) {
  const started = Date.now()
  try {
    const detail = await run()
    results.push({ name, ok: true })
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''} (${Date.now() - started} ms)`)
  } catch (error) {
    results.push({ name, ok: false })
    const failure = /** @type {Error | undefined} */ (error)
    const message = error instanceof Fail ? error.message : (failure?.stack ?? String(error))
    console.log(`FAIL ${name} — ${message}`)
  }
}

// ── plain fetches ────────────────────────────────────────────────────────────

async function get(url, init = {}) {
  const response = await fetch(url, { redirect: 'follow', ...init })
  return { response, headers: response.headers, status: response.status, url: response.url }
}

function expectHeader(headers, name, test, where) {
  const value = headers.get(name)
  const ok = typeof test === 'string' ? value === test : value !== null && test.test(value)
  expect(
    ok,
    `${where}: ${name} is ${value === null ? 'missing' : JSON.stringify(value)}, expected ${test}`,
  )
  return value
}

/** a long-lived file: a year, immutable, and no joined no-cache (Cloudflare joins rules) */
function expectImmutable(headers, where) {
  const value = expectHeader(headers, 'cache-control', /max-age=31536000/, where)
  expect(/immutable/.test(value), `${where}: Cache-Control ${value} is not immutable`)
  expect(!/no-cache|no-store/.test(value), `${where}: Cache-Control ${value} also says no-cache`)
}

/** the CSP's directives as a map */
function directives(csp) {
  const map = new Map()
  for (const part of csp.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/)
    if (name) map.set(name, sources)
  }
  return map
}

/** the public headers every file of the font, template and picture sites carries */
function expectPublic(headers, where) {
  expectHeader(headers, 'access-control-allow-origin', '*', where)
  expectHeader(headers, 'cross-origin-resource-policy', 'cross-origin', where)
}

const CHECKS = {
  async 'main-headers'() {
    const { status, headers } = await get(sites.main)
    expect(status === 200, `${sites.main} answered ${status}`)
    const csp = expectHeader(headers, 'content-security-policy', /default-src 'self'/, '/')
    const d = directives(csp)
    for (const [name, value] of [
      ['form-action', "'none'"],
      ['object-src', "'none'"],
      ['base-uri', "'none'"],
      ['frame-ancestors', "'self'"],
    ])
      expect(d.get(name)?.join(' ') === value, `/: CSP ${name} is ${d.get(name)?.join(' ')}`)
    expect(
      d.get('font-src')?.includes(origin(sites.font)),
      `/: CSP font-src does not allow the font site ${origin(sites.font)}`,
    )
    for (const site of sites.img)
      expect(
        d.get('img-src')?.includes(origin(site)),
        `/: CSP img-src does not allow the picture site ${origin(site)}`,
      )
    expect(
      d.get('connect-src')?.includes('https:') ||
        sites.img.every((s) => d.get('connect-src')?.includes(origin(s))),
      '/: CSP connect-src allows neither https: nor the picture sites',
    )
    expectHeader(headers, 'cross-origin-opener-policy', 'same-origin', '/')
    expectHeader(headers, 'cross-origin-embedder-policy', 'require-corp', '/')
    expectHeader(headers, 'x-content-type-options', 'nosniff', '/')
    expectHeader(headers, 'referrer-policy', 'no-referrer', '/')
    expectHeader(headers, 'strict-transport-security', /max-age=\d+/, '/')
    expectHeader(headers, 'permissions-policy', /camera=\(self\)/, '/')
    expectHeader(headers, 'cache-control', /no-cache/, '/')
    // a hashed build file is cached for a year
    const html = await (await fetch(sites.main)).text()
    const script = /<script[^>]+src="([^"]*assets\/[^"]+\.js)"/.exec(html)?.[1]
    expect(script, '/: no assets/ script in the page')
    const asset = await get(new URL(script, sites.main))
    expect(asset.status === 200, `${script} answered ${asset.status}`)
    expectHeader(asset.headers, 'content-type', /javascript/, script)
    expectImmutable(asset.headers, script)
    const sw = await get(new URL('sw.js', sites.main))
    expect(sw.status === 200, `sw.js answered ${sw.status}`)
    expectHeader(sw.headers, 'cache-control', /no-cache/, 'sw.js')
    expectHeader(sw.headers, 'service-worker-allowed', '/', 'sw.js')
    return `CSP, COOP/COEP, nosniff, referrer, permissions; ${script} immutable; sw.js`
  },

  async 'content-site-headers'() {
    // the content origin (docs/spec/architecture.md, Outside content): the pages of this
    // build's dist-usercontent/, each with its own policy, an opaque origin and the app as
    // its only framer; nothing else is served there, and the app does not have these pages
    const pages = Object.keys(
      JSON.parse(readFileSync(resolve(repoRoot, 'dist-usercontent/desktop-headers.json'), 'utf8')),
    )
    for (const page of pages) {
      const { status, headers } = await get(new URL(page, sites.usercontent))
      expect(status === 200, `${page} answered ${status}`)
      expectHeader(headers, 'cross-origin-resource-policy', 'cross-origin', page)
      expectHeader(headers, 'x-content-type-options', 'nosniff', page)
      const csp = expectHeader(headers, 'content-security-policy', /default-src 'none'/, page)
      // its own scripts by hash, or (a page that runs its content's inline scripts) none
      expect(
        /script-src 'sha256-|script-src[^;]*'unsafe-inline'/.test(csp),
        `${page}: CSP script-src has no hash`,
      )
      expect(/;\s*sandbox allow-scripts\b/.test(csp), `${page}: CSP has no sandbox`)
      // the one named exception (docs/spec/architecture.md, Outside content): HTML to Word
      expect(
        page.startsWith('html2docx.') || !/allow-same-origin/.test(csp),
        `${page}: CSP sandbox allows the same origin`,
      )
      expect(
        csp.includes(`frame-ancestors ${origin(sites.main)}`),
        `${page}: framed by others than ${origin(sites.main)}`,
      )
    }
    const other = await get(new URL('other.html', sites.usercontent))
    expect(
      /frame-ancestors 'none'/.test(other.headers.get('content-security-policy') ?? ''),
      'the content site frames more than its pages',
    )
    for (const old of ['web-present.html', 'embed-frame.html']) {
      const { headers } = await get(new URL(old, sites.main))
      expect(
        !/sandbox allow-scripts/.test(headers.get('content-security-policy') ?? ''),
        `the app still serves /${old}`,
      )
    }
    return `${pages.length} pages on ${sites.usercontent}, each with its own policy`
  },

  async 'missing-chunk'() {
    // what a window on an older release gets for a chunk the release removed
    const path = `assets/smoke-missing-${Date.now().toString(16)}.js`
    const { status, headers } = await get(new URL(path, sites.main))
    const type = headers.get('content-type') ?? ''
    expect(!(status === 200 && /javascript/.test(type)), `/${path} answered 200 ${type}`)
    return `/${path} answered ${status} ${type || '(no type)'}; the app's reload covers it`
  },

  async 'new-links'() {
    const { response } = await get(new URL('new/doc', sites.main), { redirect: 'manual' })
    const location = response.headers.get('location') ?? ''
    expect(
      response.status >= 300 && response.status < 400 && /#\/new\/doc$/.test(location),
      `/new/doc answered ${response.status} ${location}`,
    )
    // Batch convert's and the Other viewers page's paths (docs/spec/shell.md, Batch convert page)
    const pages = []
    for (const name of ['convert', 'viewers']) {
      const page = (await get(new URL(name, sites.main), { redirect: 'manual' })).response
      const at = page.headers.get('location') ?? ''
      expect(
        page.status >= 300 && page.status < 400 && new RegExp(`#/${name}$`).test(at),
        `/${name} answered ${page.status} ${at}`,
      )
      pages.push(`/${name} → ${page.status} ${at}`)
    }
    return [`/new/doc → ${response.status} ${location}`, ...pages].join('; ')
  },

  async 'site-metadata'() {
    const seen = []
    for (const [path, type] of /** @type {[string, RegExp][]} */ ([
      ['llms.txt', /^text\/plain/],
      ['agents.md', /^text\/markdown/],
      ['schema/glad.json', /^application\/schema\+json/],
      ['schema/gladdoc.json', /^application\/schema\+json/],
      ['schema/gladsheet.json', /^application\/schema\+json/],
      ['schema/gladaudio.json', /^application\/schema\+json/],
      ['schema/gladsound.json', /^application\/schema\+json/],
      ['manifest.webmanifest', /manifest\+json|json/],
      ['robots.txt', /^text\/plain/],
      ['sitemap.xml', /xml/],
    ])) {
      const { status, headers } = await get(new URL(path, sites.main))
      expect(status === 200, `/${path} answered ${status}`)
      expectHeader(headers, 'content-type', type, `/${path}`)
      seen.push(path)
    }
    return seen.join(', ')
  },

  async 'font-site'() {
    const manifest = await get(new URL('manifest.json', sites.font))
    expect(manifest.status === 200, `font manifest.json answered ${manifest.status}`)
    expectPublic(manifest.headers, 'font manifest.json')
    expectHeader(manifest.headers, 'cache-control', /no-cache/, 'font manifest.json')
    const { families } = await manifest.response.json()
    const [family, { slug }] = Object.entries(families)[0]
    const faces = await get(new URL(`${slug}/faces.json`, sites.font))
    expect(faces.status === 200, `${slug}/faces.json answered ${faces.status}`)
    expectPublic(faces.headers, `${slug}/faces.json`)
    const file = (await faces.response.json()).faces[0].file
    const font = await get(new URL(`${slug}/${file}`, sites.font))
    expect(font.status === 200, `${slug}/${file} answered ${font.status}`)
    expectPublic(font.headers, `${slug}/${file}`)
    expectHeader(font.headers, 'content-type', /font\/woff2|octet-stream/, `${slug}/${file}`)
    expectImmutable(font.headers, `${slug}/${file}`)
    return `${family}: manifest.json, faces.json, ${file}`
  },

  async 'template-site'() {
    const { id, template, headers } = await sampleTemplate()
    const file = templateShardFile(id)
    expectPublic(headers, file)
    expectHeader(headers, 'cache-control', /no-cache/, file)
    expect(Array.isArray(template.pages) && template.pages.length > 0, `${id} has no pages`)
    const catalog = await get(new URL('catalog/presentation.json', sites.tmpl))
    expectPublic(catalog.headers, 'catalog/presentation.json')
    return `catalog/presentation.json, ${id} in ${file} (${template.pages.length} pages)`
  },

  async 'picture-sites'() {
    const pictures = await samplePictures()
    const seen = []
    for (const [n, site] of sites.img.entries()) {
      const name = pictures[n]
      expect(name, `no template in catalog/presentation.json uses a picture of site ${n}`)
      const where = `${origin(site)}/${name}`
      const { status, headers } = await get(new URL(name, site))
      expect(status === 200, `${where} answered ${status}`)
      expectPublic(headers, where)
      expectHeader(headers, 'x-content-type-options', 'nosniff', where)
      expectHeader(headers, 'content-type', /^image\//, where)
      seen.push(where)
    }
    return seen.join(', ')
  },

  async converter() {
    const manifest = await get(new URL('convert/manifest.json', sites.main))
    expect(manifest.status === 200, `convert/manifest.json answered ${manifest.status}`)
    expectHeader(manifest.headers, 'content-type', /json/, 'convert/manifest.json')
    const { modules } = await manifest.response.json()
    expect(modules && Object.keys(modules).length, 'convert/manifest.json lists no modules')
    const seen = []
    for (const [module, folder] of Object.entries(modules)) {
      // the folders are named from the site root, as the app reads them
      const at = new URL(folder, sites.main)
      const parts = await get(new URL('parts.json', at))
      expect(parts.status === 200, `${module} parts.json answered ${parts.status}`)
      const { wasm, data } = await parts.response.json()
      for (const piece of [wasm[0], data[0]]) {
        const { status, headers, response } = await get(new URL(piece, at), { method: 'HEAD' })
        expect(status === 200, `${module} ${piece} answered ${status}`)
        expectImmutable(headers, `${module} ${piece}`)
        await response.body?.cancel()
      }
      for (const file of ['runner.html', 'runner.js', 'soffice.js']) {
        const { status } = await get(new URL(file, at), { method: 'HEAD' })
        expect(status === 200, `${module} ${file} answered ${status}`)
      }
      seen.push(`${module} (${wasm.length + data.length} pieces)`)
    }
    return seen.join(', ')
  },

  async 'app-loads'() {
    return withPage({}, async (page, problems) => {
      await page.goto(sites.main)
      await page.getByRole('button', { name: 'Open or drop a file', exact: false }).waitFor()
      const worker = await page.evaluate(async () => {
        const ready = await Promise.race([
          navigator.serviceWorker.ready.then(() => true),
          new Promise((done) => setTimeout(() => done(false), 30_000)),
        ])
        return ready
      })
      expect(worker, 'the service worker never became ready')
      expect(!problems.length, problems.join('; '))
      return 'Home shows, the service worker is ready, no CSP violation or page error'
    })
  },

  async 'cross-origin-loads'() {
    const font = await sampleFontFile()
    const { id } = await sampleTemplate()
    const pictures = await samplePictures()
    return withPage({}, async (page, problems) => {
      await page.goto(sites.main)
      const seen = await page.evaluate(
        async ({ font, template, pictures }) => {
          const out = {}
          const face = new FontFace('SmokeFont', `url(${font})`)
          out.font = await face.load().then(
            () => 'loaded',
            (e) => `failed: ${e}`,
          )
          out.template = await fetch(template, { mode: 'cors', credentials: 'omit' }).then(
            (r) => (r.ok ? 'fetched' : `HTTP ${r.status}`),
            (e) => `failed: ${e}`,
          )
          out.pictures = await Promise.all(
            pictures.map(
              (src) =>
                new Promise((done) => {
                  const img = new Image()
                  img.crossOrigin = 'anonymous'
                  img.onload = () => done(img.naturalWidth > 0 ? 'loaded' : 'empty')
                  img.onerror = () => done(`failed: ${src}`)
                  img.src = src
                }),
            ),
          )
          return out
        },
        {
          font,
          template: new URL(templateShardFile(id), sites.tmpl).href,
          pictures: sites.img.map((site, n) => new URL(pictures[n], site).href),
        },
      )
      expect(seen.font === 'loaded', `font from the font site: ${seen.font}`)
      expect(seen.template === 'fetched', `template from the template site: ${seen.template}`)
      for (const [n, state] of seen.pictures.entries())
        expect(state === 'loaded', `picture from picture site ${n}: ${state}`)
      expect(!problems.length, problems.join('; '))
      return `a font, ${templateShardFile(id)} and ${seen.pictures.length} pictures load in the app's page`
    })
  },

  async 'files-open'() {
    return withPage({}, async (page, problems) => {
      await page.goto(sites.main)
      const opened = []
      for (const file of FILES) {
        const bytes = file.doc
          ? await gladBytes(file.doc)
          : file.text
            ? Buffer.from(file.text)
            : readFileSync(resolve(repoRoot, /** @type {string} */ (file.path)))
        await dropFile(page, file.name, bytes)
        await editorShown(page, file.kind, 120_000)
        opened.push(`${file.name} → ${file.kind}`)
      }
      expect(!problems.length, problems.join('; '))
      return opened.join(', ')
    })
  },

  async 'converter-open'() {
    if (flags['no-convert-open']) return 'skipped (--no-convert-open)'
    return withPage({}, async (page, problems) => {
      await page.goto(sites.main)
      await dropFile(page, 'legacy-sample.doc', readFileSync(resolve(repoRoot, LEGACY_DOC)))
      const docs = await editorShown(page, 'docs', 300_000)
      // the converted text is in the editor
      const body = docs.locator('[contenteditable="true"]').first()
      await body.waitFor({ timeout: 60_000 })
      const text = (await body.innerText()).trim()
      expect(text.length > 0, 'the converted document is empty')
      expect(!problems.length, problems.join('; '))
      return `legacy-sample.doc opens in Docs through the converter: "${text.replace(/\s+/g, ' ').slice(0, 40)}"`
    })
  },

  async 'template-opens'() {
    return withPage({}, async (page, problems) => {
      await page.goto(sites.main)
      const frame = await newWebsite(page)
      const library = await templateLibrary(frame)
      const card = library.getByTestId('template-card').first()
      await card.waitFor({ timeout: 60_000 })
      // the card's picture comes from a picture site
      const picture = await card
        .locator('img')
        .first()
        .evaluate(
          (img) =>
            new Promise((done) => {
              const report = () => done({ src: img.currentSrc || img.src, w: img.naturalWidth })
              if (img.complete) report()
              else img.addEventListener('load', report, { once: true })
              img.addEventListener('error', report, { once: true })
            }),
        )
      expect(picture.w > 0, `the first template card's picture did not load: ${picture.src}`)
      // the card opens its preview; an empty new document takes the template with Use
      await card.click()
      const use = library.locator('[data-template-choice="use"]')
      await use.waitFor({ timeout: 60_000 })
      await waitForAsync(() => use.isEnabled(), 30_000, 'the template never loaded')
      await use.click()
      await library.waitFor({ state: 'hidden', timeout: 30_000 })
      await frame.locator('[data-page-thumb][data-page-index="0"]').waitFor({ timeout: 60_000 })
      expect(!problems.length, problems.join('; '))
      return `a website template opens; its card picture came from ${origin(picture.src)}`
    })
  },

  async 'stale-chunk'() {
    // A window opened before a release asks for a chunk the release removed. The page's
    // Present chunk is asked for under a name the site does not have (the host answers
    // as it does for a removed chunk), and the host's app page names another entry script,
    // as after a release: with this build's entry still served, the failure is the editor's
    // own and nothing reloads (apps/web/src/stale-build.ts). The app must reload once.
    return withPage({ serviceWorkers: 'block' }, async (page) => {
      const gone = new URL(`assets/present-smoke${Date.now().toString(16)}.js`, sites.main).href
      let asked = 0
      await page.route(/\/assets\/present-[\w-]+\.js$/, (route) => {
        if (route.request().url() === gone) return route.continue()
        asked += 1
        return route.continue({ url: gone })
      })
      const released = /[?&]release=/
      await page.route(released, (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><script type="module" src="./assets/index-next-release.js"></script>',
        }),
      )
      let loads = -1
      page.on('load', () => (loads += 1))
      await page.goto(sites.main)
      let frame = await newWebsite(page)
      await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
      await waitFor(() => loads === 1, 60_000, 'the page did not reload after the missing chunk')
      expect(asked > 0, 'the Present chunk was never asked for')
      const claimed = await page.evaluate(() =>
        sessionStorage.getItem('gladoffice-stale-build-reload'),
      )
      expect(claimed, 'the reload was not claimed in sessionStorage')
      // the same build, now with its chunk: Present works after the reload
      await page.unroute(/\/assets\/present-[\w-]+\.js$/)
      await page.unroute(released)
      await page.getByRole('button', { name: 'GladOffice home' }).click()
      frame = await newWebsite(page)
      await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
      await frame.locator('[data-web-present="site"]').waitFor({ timeout: 60_000 })
      return `a missing Present chunk reloaded the page once (${asked} request), then Present worked`
    })
  },
}

// ── samples from the sites ───────────────────────────────────────────────────

let templates
/** the template site's presentations, in catalogue order, fetched as needed */
async function catalogue() {
  if (!templates) {
    const { status, response } = await get(new URL('catalog/presentation.json', sites.tmpl))
    expect(status === 200, `catalog/presentation.json answered ${status}`)
    templates = (await response.json()).map((t) => t.id)
  }
  return templates
}

const fetched = new Map()
/** a template from its shard, `template/<xxx>.json`, which holds several by id, as the app reads it */
async function template(id) {
  if (!fetched.has(id)) {
    const file = templateShardFile(id)
    const { status, headers, response } = await get(new URL(file, sites.tmpl))
    expect(status === 200, `${file} answered ${status}`)
    const shard = await response.json()
    expect(shard[id], `${file} does not hold ${id}`)
    fetched.set(id, { id, template: shard[id], headers })
  }
  return fetched.get(id)
}

async function sampleTemplate() {
  return template((await catalogue())[0])
}

let pictureSample
/** a picture of each picture site, from the first presentations that use one */
async function samplePictures() {
  if (pictureSample) return pictureSample
  const found = []
  // no template names a picture of img3, the offline thumbnails' site: one that packs.json pins
  const { files } = JSON.parse(readFileSync(resolve(repoRoot, 'packs.json'), 'utf8'))
  const offline = Object.keys(files).find((path) => path.includes('/img/offline-thumb/'))
  if (offline) found[3] = `thumb/${offline.split('/').pop()}`
  for (const id of (await catalogue()).slice(0, 80)) {
    const { template: t } = await template(id)
    for (const [, name] of JSON.stringify(t).matchAll(/"asset:([^"]+)"/g)) {
      const site = /^img([1-9]\d*)-/.exec(name)
      found[site ? Number(site[1]) : 0] ??= name
    }
    if (sites.img.every((_, n) => found[n])) break
  }
  return (pictureSample = found)
}

async function sampleFontFile() {
  const { families } = await (await fetch(new URL('manifest.json', sites.font))).json()
  const { slug } = Object.values(families)[0]
  const faces = await (await fetch(new URL(`${slug}/faces.json`, sites.font))).json()
  return new URL(`${slug}/${faces.faces[0].file}`, sites.font).href
}

// ── the browser ──────────────────────────────────────────────────────────────

/** @type {import('playwright').Browser | undefined} */
let browser
async function launch() {
  if (!browser) {
    const { chromium } = await import('@playwright/test')
    browser = await chromium.launch({ headless: !flags.headed })
  }
  return browser
}

/**
 * Runs `use` in a fresh page; `problems` collects CSP violations and page errors (console
 * errors are too noisy to fail on: an editor logs its own handled errors).
 */
async function withPage(options, use) {
  const context = await (
    await launch()
  ).newContext({
    viewport: { width: 1440, height: 900 },
    ...options,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const problems = []
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`))
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text()))
      problems.push(`CSP: ${message.text().slice(0, 300)}`)
  })
  // the real file input and download paths, as the E2E tests use (e2e/web/helpers.ts)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true })
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })
  })
  try {
    return await use(page, problems)
  } finally {
    await context.close()
  }
}

/** drops a file on the window, as a user does */
async function dropFile(page, name, bytes) {
  const data = await page.evaluateHandle(
    ({ name, bytes }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(bytes)], name))
      return transfer
    },
    { name, bytes: [...bytes] },
  )
  await page.dispatchEvent('body', 'drop', { dataTransfer: data }, { timeout: 30_000 })
  await data.dispose()
}

/** waits until the active tab shows `kind`'s editor with its File menu; its root */
async function editorShown(page, kind, timeout) {
  const host = PAGE_KINDS.has(kind) ? '.editor-page' : 'iframe'
  await page
    .locator(`.editor-panel:not([hidden]) ${host}[data-editor-kind="${kind}"]`)
    .last()
    .waitFor({ timeout })
  await page
    .locator('.editor-panel:not([hidden]) .editor-loading')
    .waitFor({ state: 'detached', timeout })
  const root = PAGE_KINDS.has(kind)
    ? page.locator(`.editor-panel:not([hidden]) .editor-page[data-editor-kind="${kind}"]`)
    : page.frameLocator(`.editor-panel:not([hidden]) iframe[data-editor-kind="${kind}"]`).last()
  await root.locator('.gladoffice-file-menu-trigger').first().waitFor({ timeout })
  return root
}

/** a new website from Home's Website & App card, a link whose name is its text and its action */
async function newWebsite(page) {
  await page.locator('.create-card.web').click()
  return editorShown(page, 'design', 120_000)
}

/** the editor's template library, opened from its rail; it loads on first use, so the press is repeated */
async function templateLibrary(frame) {
  const library = frame.locator('[data-template-library]')
  await waitForAsync(
    async () => {
      if (await library.isVisible()) return true
      await frame.locator('[data-command="panel.tab.templates"]:visible').first().click()
      return library.isVisible()
    },
    60_000,
    'the template library never opened',
  )
  return library
}

async function waitForAsync(ok, timeout, message) {
  const end = Date.now() + timeout
  while (!(await ok())) {
    expect(Date.now() < end, message)
    await new Promise((done) => setTimeout(done, 500))
  }
}

async function waitFor(ok, timeout, message) {
  const end = Date.now() + timeout
  while (!ok()) {
    expect(Date.now() < end, message)
    await new Promise((done) => setTimeout(done, 200))
  }
}

// ── run ──────────────────────────────────────────────────────────────────────

const only = flags.only?.split(',').map((name) => name.trim())
for (const name of only ?? []) if (!(name in CHECKS)) throw new Error(`No check named ${name}.`)
console.log(
  `Smoke test of ${sites.main} (fonts ${sites.font}, templates ${sites.tmpl}, pictures ${sites.img.join(' ')})`,
)
for (const [name, run] of Object.entries(CHECKS))
  if (!only || only.includes(name)) await check(name, run)
await browser?.close()
const failed = results.filter((r) => !r.ok)
console.log(
  failed.length
    ? `\n${failed.length} of ${results.length} checks failed: ${failed.map((r) => r.name).join(', ')}`
    : `\nAll ${results.length} checks passed.`,
)
process.exitCode = failed.length ? 1 : 0
