// SPDX-License-Identifier: Apache-2.0
// The release's file manifest and its check (docs/RELEASE.md, The web build's manifest and
// provenance): tools/release-manifest.mjs writes the SHA-256 of every deployed file and
// compares a live site or a local copy with it. Nothing here touches the network: a site is
// a fake `fetch`.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { readSiteWorkers, workerFor } from '../../apps/web/config/site-workers.ts'
import {
  DEPLOYED_FOLDERS,
  MANIFEST_NAME,
  SECTIONS,
  SITES,
  carryOver,
  checkManifest,
  formatManifest,
  main,
  manifestOf,
  parseManifest,
} from '../release-manifest.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TOOL = join(ROOT, 'tools', 'release-manifest.mjs')
const sha = (text) => createHash('sha256').update(text).digest('hex')

/** a temporary folder with `files` (path → text) inside it; `run(root)` may be async */
async function withFiles(files, run) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-manifest-'))
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, dirname(path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    return await run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const FILES = {
  'dist/index.html': '<html>home</html>',
  'dist/assets/app-1a2b3c.js': 'console.log(1)',
  'dist/.vite/manifest.json': '{}',
  'dist/_headers': '/*\n  X-Test: 1\n',
  'dist/B.js': 'upper',
  'dist/a.js': 'a',
  'dist/a b.js': 'a with a space',
  'dist/é.js': 'accent',
  'dist-tmpl/templates/one.json': '{"one":1}',
}

test('the manifest has one line for every file of every folder: its SHA-256 and its path, sorted by bytes', async () => {
  await withFiles(FILES, async (root) => {
    const text = formatManifest(await manifestOf(root, ['dist', 'dist-tmpl']))
    // '-' sorts before '/', a capital before '_' before a lower-case letter, a space before '.', é last
    const order = [
      'dist-tmpl/templates/one.json',
      'dist/.vite/manifest.json',
      'dist/B.js',
      'dist/_headers',
      'dist/a b.js',
      'dist/a.js',
      'dist/assets/app-1a2b3c.js',
      'dist/index.html',
      'dist/é.js',
    ]
    assert.equal(text, order.map((path) => `${sha(FILES[path])}  ${path}\n`).join(''))
  })
})

test('sha256sum reads the manifest', async (t) => {
  if (spawnSync('sha256sum', ['--version']).status !== 0) return t.skip('no sha256sum here')
  await withFiles(FILES, async (root) => {
    writeFileSync(join(root, 'manifest.txt'), formatManifest(await manifestOf(root, ['dist'])))
    const result = spawnSync('sha256sum', ['--check', '--strict', 'manifest.txt'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stdout + result.stderr)
  })
})

test('the manifest does not depend on the order files are read or the folder they are in', async () => {
  const names = Object.keys(FILES)
  const first = await withFiles(FILES, async (root) => manifestOf(root, ['dist', 'dist-tmpl']))
  const reversed = Object.fromEntries(names.reverse().map((name) => [name, FILES[name]]))
  const second = await withFiles(reversed, async (root) =>
    manifestOf(root, ['dist-tmpl', 'dist'], { concurrency: 1 }),
  )
  assert.equal(formatManifest(second), formatManifest(first))
  assert.equal(formatManifest([...first].reverse()), formatManifest(first))
})

test('a missing deployed folder, a symbolic link and a file name with a line break are refused', async () => {
  await withFiles(FILES, async (root) => {
    await assert.rejects(manifestOf(root, ['dist', 'dist-font']), /dist-font/)
    // no folder named: every deployed folder must be there
    await assert.rejects(manifestOf(root), /dist-styles/)
    try {
      symlinkSync(join(root, 'dist', 'a.js'), join(root, 'dist', 'link.js'))
      await assert.rejects(manifestOf(root, ['dist']), /symbolic link/)
      unlinkSync(join(root, 'dist', 'link.js'))
    } catch (error) {
      if (error?.code !== 'EPERM') throw error // Windows without the privilege
    }
    try {
      writeFileSync(join(root, 'dist', 'two\nlines.js'), 'x')
    } catch {
      return // a file system that cannot hold such a name
    }
    await assert.rejects(manifestOf(root, ['dist']), /line break/)
  })
})

test('a manifest is parsed back, and a malformed, duplicate or unsorted line is refused', async () => {
  const entries = await withFiles(FILES, (root) => manifestOf(root, ['dist']))
  assert.deepEqual(parseManifest(formatManifest(entries)), entries)
  const [a, b] = entries
  const line = (entry) => `${entry.hash}  ${entry.path}`
  const bad = (text, pattern) => assert.throws(() => parseManifest(text), pattern)
  bad('', /no files/)
  bad(`${line(a)}`, /line break|end/)
  bad(`${a.hash.toUpperCase()}  ${a.path}\n`, /line 1/)
  bad(`${a.hash} ${a.path}\n`, /line 1/)
  bad(`${a.hash}  \n`, /line 1/)
  bad(`${a.hash}  index.html\n`, /line 1/) // a path needs its folder
  bad(`${a.hash}  /dist/index.html\n`, /line 1/)
  bad(`${a.hash}  dist/../etc/passwd\n`, /line 1/)
  bad(`${line(a)}\n\n${line(b)}\n`, /line 2/)
  bad(`${line(a)}\n${line(a)}\n`, /line 2.*sorted|duplicate/)
  bad(`${line(b)}\n${line(a)}\n`, /line 2.*sorted|duplicate/)
})

test('a local copy that matches passes, one that changed, lacks or adds a file fails', async () => {
  await withFiles(FILES, async (root) => {
    const entries = await manifestOf(root, ['dist', 'dist-tmpl'])
    const ok = await checkManifest(entries, root)
    assert.deepEqual(ok.problems, [])
    assert.equal(ok.checked, entries.length)
    assert.deepEqual(ok.notChecked, [])

    writeFileSync(join(root, 'dist', 'a.js'), 'changed')
    writeFileSync(join(root, 'dist', '_headers'), 'changed too')
    unlinkSync(join(root, 'dist-tmpl', 'templates', 'one.json'))
    writeFileSync(join(root, 'dist', 'assets', 'new.js'), 'extra')
    writeFileSync(join(root, 'elsewhere.txt'), 'not in a deployed folder')
    const bad = await checkManifest(entries, root)
    const found = bad.problems.map(({ kind, path }) => `${kind} ${path}`).sort()
    assert.deepEqual(found, [
      'differs dist/_headers',
      'differs dist/a.js',
      'extra dist/assets/new.js',
      'missing dist-tmpl/templates/one.json',
    ])
    assert.match(bad.problems.find((p) => p.path === 'dist/a.js').detail, /expected [0-9a-f]{12}/)
  })
})

test('a folder that is not unpacked is named and not checked', async () => {
  const entries = [
    entryOf('dist/index.html', FILES['dist/index.html']),
    entryOf('dist-tmpl/templates/one.json', FILES['dist-tmpl/templates/one.json']),
  ]
  await withFiles({ 'dist/index.html': FILES['dist/index.html'] }, async (root) => {
    const report = await checkManifest(entries, root)
    assert.deepEqual(report.problems, [])
    assert.deepEqual(report.folders, ['dist'])
    assert.deepEqual(report.notChecked, ['dist-tmpl'])
    assert.equal(report.checked, 1)
    await assert.rejects(checkManifest(entries.slice(1), root), /none of the folders/)
  })
  // --folder says the directory is that folder, whatever it is called
  await withFiles({ 'index.html': FILES['dist/index.html'] }, async (root) => {
    const report = await checkManifest(entries, root, { folders: ['dist'] })
    assert.deepEqual(report.problems, [])
    assert.equal(report.checked, 1)
  })
})

/** a manifest entry for a file with this body */
const entryOf = (path, body) => ({ hash: sha(body), path })

/** a fake server: `site` maps a URL to its body, a status, an error or a function of the request count */
function fakeFetch(site, requests = []) {
  return async (url, init) => {
    requests.push({ url, init })
    const answer = site[url]
    if (typeof answer === 'function') return answer(requests.filter((r) => r.url === url).length)
    if (answer instanceof Error) throw answer
    if (answer === undefined) return new Response('Not here', { status: 404 })
    if (typeof answer === 'number') return new Response('no', { status: answer })
    return new Response(answer, { status: 200 })
  }
}

const TMPL = 'https://tmpl0.gladoffice.com/'

test('a site is checked file by file, with redirects followed and special characters in a path escaped', async () => {
  const entries = [
    entryOf('dist-tmpl/index.json', 'index'),
    entryOf('dist-tmpl/templates/a b.json', 'space'),
    entryOf('dist-tmpl/templates/q?x#y%.json', 'marks'),
    entryOf('dist-tmpl/templates/é.json', 'accent'),
  ]
  const requests = []
  const site = {
    [`${TMPL}index.json`]: 'index',
    [`${TMPL}templates/a%20b.json`]: 'space',
    [`${TMPL}templates/q%3Fx%23y%25.json`]: 'marks',
    [`${TMPL}templates/%C3%A9.json`]: 'accent',
  }
  const report = await checkManifest(entries, TMPL, { fetch: fakeFetch(site, requests) })
  assert.deepEqual(report.problems, [])
  assert.equal(report.checked, 4)
  assert.deepEqual(report.folders, ['dist-tmpl'])
  assert.deepEqual(requests.map((r) => r.url).sort(), Object.keys(site).sort())
  assert.ok(requests.every((r) => r.init.redirect === 'follow'))
  // an address without its closing slash is the same site
  const again = await checkManifest(entries, 'https://tmpl0.gladoffice.com', {
    fetch: fakeFetch(site),
  })
  assert.deepEqual(again.problems, [])
})

test('a live site that sends NEL or Report-To fails the check, once for the site', async () => {
  const entries = [entryOf('dist-tmpl/a.json', 'a'), entryOf('dist-tmpl/b.json', 'b')]
  const nel = { NEL: '{"report_to":"cf-nel"}', 'Report-To': '{"group":"cf-nel"}' }
  const site = {
    [`${TMPL}a.json`]: () => new Response('a', { headers: nel }),
    [`${TMPL}b.json`]: () => new Response('b', { headers: { 'Report-To': nel['Report-To'] } }),
  }
  const report = await checkManifest(entries, TMPL, { fetch: fakeFetch(site) })
  assert.equal(report.problems.length, 1)
  assert.equal(report.problems[0].kind, 'reports')
  assert.match(report.problems[0].detail, /^2 files sent nel and report-to/)
  const clean = await checkManifest(entries, TMPL, {
    fetch: fakeFetch({ [`${TMPL}a.json`]: 'a', [`${TMPL}b.json`]: 'b' }),
  })
  assert.deepEqual(clean.problems, [])
})

test("a content page whose final answer lacks its own headers fails a site's check", async () => {
  const policy = "default-src 'none'; frame-ancestors https://gladoffice.com; sandbox allow-scripts"
  const list = JSON.stringify({
    'show.a.html': ['! Content-Security-Policy', `Content-Security-Policy: ${policy}`],
  })
  const entries = [
    entryOf('dist-usercontent/page-headers.0a.json', list),
    entryOf('dist-usercontent/show.a.html', 'page a'),
  ]
  // the host: /show.a.html → /show.a, each address with the headers of its own rules
  const check = async (final, options = {}) => {
    const server = createServer((request, response) => {
      if (request.url === '/show.a.html')
        response.writeHead(308, { Location: '/show.a', 'Content-Security-Policy': policy }).end()
      else if (request.url === '/show.a')
        response.writeHead(200, { 'Content-Security-Policy': final }).end('page a')
      else response.end(list)
    })
    await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)))
    try {
      const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
      return await checkManifest(entries, `http://127.0.0.1:${port}/`, {
        folders: ['dist-usercontent'],
        ...options,
      })
    } finally {
      server.close()
    }
  }
  assert.deepEqual((await check(policy)).problems, [])
  // a sample reads the list of rules too
  for (const options of [{}, { sample: 1 }]) {
    const { problems } = await check("default-src 'none'; frame-ancestors 'none'", options)
    assert.deepEqual(
      problems.map((p) => [p.kind, p.path]),
      [['headers', 'dist-usercontent/show.a.html']],
    )
    assert.match(
      problems[0].detail,
      /\/show\.a answered.*Content-Security-Policy.*frame-ancestors 'none'/,
    )
  }
})

test('a changed file, a 404 and a failing server are found on a site; a flaky one is tried again', async () => {
  const names = ['same', 'changed', 'gone', 'broken', 'flaky', 'dropped']
  const entries = names.map((n) => entryOf(`dist-tmpl/${n}.json`, n))
  const requests = []
  const site = {
    [`${TMPL}same.json`]: 'same',
    [`${TMPL}changed.json`]: 'another',
    // gone.json: 404
    [`${TMPL}broken.json`]: 500,
    [`${TMPL}flaky.json`]: (n) =>
      n < 2 ? new Response('busy', { status: 503 }) : new Response('flaky'),
    [`${TMPL}dropped.json`]: (n) => {
      if (n < 3) throw new TypeError('fetch failed')
      return new Response('dropped')
    },
  }
  const report = await checkManifest(entries, TMPL, {
    fetch: fakeFetch(site, requests),
    retryDelayMs: 0,
  })
  const found = Object.fromEntries(report.problems.map((p) => [p.path, p.kind]))
  assert.deepEqual(found, {
    'dist-tmpl/changed.json': 'differs',
    'dist-tmpl/gone.json': 'missing',
    'dist-tmpl/broken.json': 'error',
  })
  assert.match(report.problems.find((p) => p.kind === 'error').detail, /HTTP 500/)
  const count = (name) => requests.filter((r) => r.url === `${TMPL}${name}.json`).length
  assert.equal(count('broken'), 3, 'tried again twice')
  assert.equal(count('flaky'), 2)
  assert.equal(count('dropped'), 3)
  assert.equal(count('gone'), 1, 'a 404 is an answer')
})

test('a site does not serve _headers and _redirects', async () => {
  const entries = [
    entryOf('dist-tmpl/_headers', '/*\n  X: 1\n'),
    entryOf('dist-tmpl/_redirects', '/a /b 301\n'),
    entryOf('dist-tmpl/index.json', 'index'),
    entryOf('dist-tmpl/nested/_headers', 'is a file like any other'),
  ]
  const requests = []
  const site = {
    [`${TMPL}index.json`]: 'index',
    [`${TMPL}nested/_headers`]: 'is a file like any other',
  }
  const report = await checkManifest(entries, TMPL, { fetch: fakeFetch(site, requests) })
  assert.deepEqual(report.problems, [])
  assert.equal(report.skipped, 2)
  assert.equal(report.checked, 2)
  assert.deepEqual(requests.map((r) => r.url).sort(), Object.keys(site).sort())
})

/**
 * gladoffice.com as the four Workers serve it: the route of each wrangler file picks the
 * folder, `html_handling` "auto-trailing-slash" maps `/a` to `a.html` and `/a/` to
 * `a/index.html` (a `.html` address is redirected there, and fetch follows), and a missing
 * path answers the folder's nearest `404.html` with status 404. `files` maps
 * `<folder>/<path>` to its body.
 */
function workersFetch(files, requests = []) {
  const workers = readSiteWorkers(ROOT)
  return async (url, init) => {
    requests.push({ url, init })
    const { pathname } = new URL(url)
    const worker = workerFor(decodeURIComponent(pathname), workers)
    if (!worker) return new Response('no route', { status: 522 })
    const folder = worker.directory
    const path = decodeURIComponent(pathname)
      .slice(1)
      .replace(/\.html$/, '')
    for (const candidate of path === '' || path.endsWith('/')
      ? [`${path}index.html`]
      : [path, `${path}.html`, `${path}/index.html`]) {
      const body = files[`${folder}/${candidate}`]
      if (body !== undefined) return new Response(body, { status: 200 })
    }
    const parts = path.split('/')
    for (let n = parts.length - 1; n >= 0; n--) {
      const page = files[`${folder}/${[...parts.slice(0, n), '404.html'].join('/')}`]
      if (page !== undefined) return new Response(page, { status: 404 })
    }
    return new Response('', { status: 404 })
  }
}

test("a section Worker's pages are read on its own routes and its not-found page through a missing path", async () => {
  const files = {
    'dist/index.html': 'home',
    'dist/404.html': 'app not found',
    'dist/about.html': 'about',
    'dist-help/help.html': 'help',
    'dist-help/de/help.html': 'hilfe',
    'dist-help/help/apps.html': 'apps',
    'dist-help/404.html': 'help not found',
    'dist-help/sitemap-help-en.xml': '<urlset/>',
    'dist-docs/docs.html': 'docs',
    'dist-docs/docs/mcp.html': 'mcp',
    'dist-docs/404.html': 'docs not found',
    'dist-styles/styles/index.html': 'styles',
    'dist-styles/zh-TW/styles/index.html': 'styles zh-TW',
    'dist-styles/styles/404.html': 'styles not found',
    'dist-styles/styles/_astro/a.css': 'css',
  }
  // each folder's build record, which only the deploy guard reads: a section's is reached by
  // no route of its Worker and is not looked for there
  const records = ['dist', 'dist-help', 'dist-docs', 'dist-styles'].map(
    (folder) => `${folder}/gladoffice-build.json`,
  )
  for (const record of records) files[record] = '{"clean":true}'
  const entries = Object.entries(files)
    .map(([path, body]) => entryOf(path, body))
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)))
  const requests = []
  const report = await checkManifest(entries, 'https://gladoffice.com/', {
    fetch: workersFetch(files, requests),
    retryDelayMs: 0,
  })
  assert.deepEqual(report.problems, [])
  assert.equal(report.checked, entries.length - 3)
  assert.deepEqual(
    requests.map((r) => new URL(r.url).pathname).filter((path) => path.endsWith('build.json')),
    ['/gladoffice-build.json'],
  )
  const asked = requests.map((r) => new URL(r.url).pathname)
  assert.ok(asked.includes('/help') && asked.includes('/de/help') && asked.includes('/docs'))
  assert.ok(!asked.some((path) => /^\/(?:[a-z]{2}\/)?(?:help|docs)\.html$/.test(path)), asked)
  assert.ok(asked.some((path) => /^\/help\/./.test(path) && !path.endsWith('.html')))

  // a not-found page that the Worker does not serve, and a page no route of its Worker takes
  const wrong = await checkManifest(
    [
      ...entries.filter((e) => e.path !== 'dist-help/404.html'),
      entryOf('dist-help/404.html', 'an older not-found page'),
      entryOf('dist-help/stray.html', 'stray'),
    ].sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path))),
    'https://gladoffice.com/',
    { fetch: workersFetch({ ...files, 'dist-help/stray.html': 'stray' }), retryDelayMs: 0 },
  )
  assert.deepEqual(
    wrong.problems.map((p) => `${p.kind} ${p.path}`),
    ['differs dist-help/404.html', 'error dist-help/stray.html'],
  )
  assert.match(wrong.problems[1].detail, /route/)
})

test('a known site names its folders, an unknown one needs --folder', async () => {
  const entries = [
    entryOf('dist/index.html', 'home'),
    entryOf('dist-help/help.html', 'help'),
    entryOf('dist-docs/docs.html', 'docs'),
    entryOf('dist-styles/styles/index.html', 'styles'),
    entryOf('dist-tmpl/index.json', 'index'),
  ]
  const requests = []
  const site = {
    'https://gladoffice.com/index.html': 'home',
    'https://gladoffice.com/styles/': 'styles',
    'https://gladoffice.com/help': 'help',
    'https://gladoffice.com/docs': 'docs',
  }
  const main = await checkManifest(entries, 'https://gladoffice.com/', {
    fetch: fakeFetch(site, requests),
  })
  assert.deepEqual(main.problems, [])
  assert.deepEqual(main.folders, ['dist', 'dist-docs', 'dist-help', 'dist-styles'])
  assert.equal(requests.length, 4, 'nothing of the template site is asked of the main site')

  const local = 'http://127.0.0.1:4179/'
  await assert.rejects(checkManifest(entries, local, { fetch: fakeFetch({}) }), /--folder/)
  const preview = await checkManifest(entries, local, {
    folders: ['dist'],
    fetch: fakeFetch({ [`${local}index.html`]: 'home' }),
  })
  assert.deepEqual(preview.problems, [])
  assert.equal(preview.checked, 1)
  await assert.rejects(
    checkManifest(entries, local, { folders: ['dist-nothing'], fetch: fakeFetch({}) }),
    /dist-nothing/,
  )
  await assert.rejects(
    checkManifest(entries, join(tmpdir(), 'gladoffice-no-such-folder')),
    /neither a directory nor an http/,
  )
})

test('--sample checks every n-th file of the sorted list', async () => {
  const entries = Array.from({ length: 10 }, (_, n) => entryOf(`dist-tmpl/f${n}.json`, `body ${n}`))
  const site = Object.fromEntries(entries.map((e, n) => [`${TMPL}f${n}.json`, `body ${n}`]))
  const requests = []
  const report = await checkManifest(entries, TMPL, { sample: 3, fetch: fakeFetch(site, requests) })
  assert.deepEqual(report.problems, [])
  assert.equal(report.checked, 3)
  assert.deepEqual(requests.map((r) => r.url).sort(), [
    `${TMPL}f0.json`,
    `${TMPL}f4.json`,
    `${TMPL}f8.json`,
  ])
})

const USER = 'https://usercontent.gladoffice.com/'
/** the previous release's content pages: a page the new build writes again, three it does not, one folder and a file nobody serves */
const PREVIOUS_PAGES = {
  'show.a.html': 'page a',
  'show.b.html': 'page b',
  'embed.c.html': 'page c',
  'sub/present.d.html': 'page d',
}
const previousEntries = () => [
  ...Object.entries(PREVIOUS_PAGES).map(([name, body]) =>
    entryOf(`dist-usercontent/${name}`, body),
  ),
  entryOf('dist-usercontent/_headers', 'the previous rules'),
  entryOf('dist/index.html', 'the previous app'),
]

test("the previous release's pages that the new build does not write are carried over, verified against its manifest", async () => {
  await withFiles(
    {
      'dist-usercontent/show.a.html': 'page a, this build',
      'dist-usercontent/_headers': 'the new rules',
    },
    async (root) => {
      const requests = []
      const site = {
        [`${USER}show.b.html`]: 'page b',
        [`${USER}sub/present.d.html`]: 'page d',
        // embed.c.html: not on the site (the previous deploy never reached it)
      }
      const report = await carryOver(previousEntries(), 'dist-usercontent', root, {
        from: USER,
        fetch: fakeFetch(site, requests),
      })
      assert.deepEqual(report.carried, [
        'dist-usercontent/show.b.html',
        'dist-usercontent/sub/present.d.html',
      ])
      assert.deepEqual(report.absent, ['dist-usercontent/embed.c.html'])
      // only what the new build lacks is asked for: not its own page, not the rules, not the app
      assert.deepEqual(requests.map((r) => r.url).sort(), [
        `${USER}embed.c.html`,
        `${USER}show.b.html`,
        `${USER}sub/present.d.html`,
      ])
      const text = (path) => readFileSync(join(root, 'dist-usercontent', path), 'utf8')
      assert.equal(text('show.b.html'), 'page b')
      assert.equal(text('sub/present.d.html'), 'page d')
      assert.equal(text('show.a.html'), 'page a, this build')
      assert.equal(text('_headers'), 'the new rules')
      assert.throws(() => text('embed.c.html'), /ENOENT/)
    },
  )
})

test("a carried page keeps its own header rules, from the previous release's content-named page-headers file checked against its manifest", async () => {
  const rules = JSON.stringify({
    'show.a.html': ['! Content-Security-Policy', 'Content-Security-Policy: old a'],
    'show.b.html': ['! Content-Security-Policy', 'Content-Security-Policy: framed b'],
  })
  const entries = () =>
    [...previousEntries(), entryOf('dist-usercontent/page-headers.0ld.json', rules)].sort((a, b) =>
      Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)),
    )
  // after a deploy that stopped once this folder was up, the site holds both lists, so the
  // retry still finds the previous release's (the live check of that deploy never passed)
  const site = {
    [`${USER}show.b.html`]: 'page b',
    [`${USER}embed.c.html`]: 'page c',
    [`${USER}sub/present.d.html`]: 'page d',
    [`${USER}page-headers.0ld.json`]: rules,
    [`${USER}page-headers.new.json`]: '{}',
  }
  const files = {
    'dist-usercontent/show.a.html': 'page a, this build',
    'dist-usercontent/page-headers.new.json': '{}',
    'dist-usercontent/_headers': '/*\n  X: new\n',
  }
  await withFiles(files, async (root) => {
    const report = await carryOver(entries(), 'dist-usercontent', root, {
      from: USER,
      fetch: fakeFetch(site),
    })
    // the pages and the list of their rules, which stays on the site for the next retry
    assert.ok(report.carried.includes('dist-usercontent/page-headers.0ld.json'))
    assert.equal(report.carried.length, 4)
    assert.equal(
      readFileSync(join(root, 'dist-usercontent', '_headers'), 'utf8'),
      '/*\n  X: new\n' +
        '/show.b.html\n  ! Content-Security-Policy\n  Content-Security-Policy: framed b\n' +
        // the address Cloudflare Pages redirects the page to
        '/show.b\n  ! Content-Security-Policy\n  Content-Security-Policy: framed b\n',
    )
    assert.equal(
      readFileSync(join(root, 'dist-usercontent', 'page-headers.new.json'), 'utf8'),
      '{}',
    )
  })
  // unchanged rules: the new build wrote the same file, which is read from the folder
  await withFiles({ ...files, 'dist-usercontent/page-headers.0ld.json': rules }, async (root) => {
    const { [`${USER}page-headers.0ld.json`]: _, ...rest } = site
    await carryOver(entries(), 'dist-usercontent', root, { from: USER, fetch: fakeFetch(rest) })
    assert.match(readFileSync(join(root, 'dist-usercontent', '_headers'), 'utf8'), /framed b/)
  })
  // rules that are not the attested ones, or gone from the site: nothing is written
  for (const answer of ['{"show.b.html":["X: 1"]}', undefined])
    await withFiles(files, async (root) => {
      await assert.rejects(
        carryOver(entries(), 'dist-usercontent', root, {
          from: USER,
          fetch: fakeFetch({ ...site, [`${USER}page-headers.0ld.json`]: answer }),
          retryDelayMs: 0,
        }),
        /page-headers\.0ld\.json/,
      )
      assert.deepEqual(readdirSync(join(root, 'dist-usercontent')).sort(), [
        '_headers',
        'page-headers.new.json',
        'show.a.html',
      ])
    })
})

test('a page that differs from the previous manifest or cannot be read is not carried over, and nothing is written', async () => {
  await withFiles({ 'dist-usercontent/show.a.html': 'page a, this build' }, async (root) => {
    const options = (site) => ({ from: USER, fetch: fakeFetch(site), retryDelayMs: 0 })
    const good = { [`${USER}show.b.html`]: 'page b', [`${USER}sub/present.d.html`]: 'page d' }
    await assert.rejects(
      carryOver(
        previousEntries(),
        'dist-usercontent',
        root,
        options({ ...good, [`${USER}show.b.html`]: 'tampered' }),
      ),
      /show\.b\.html/,
    )
    await assert.rejects(
      carryOver(
        previousEntries(),
        'dist-usercontent',
        root,
        options({ ...good, [`${USER}sub/present.d.html`]: 500 }),
      ),
      /present\.d\.html.*HTTP 500/,
    )
    // the good pages were not written either: all or none
    assert.deepEqual(readdirSync(join(root, 'dist-usercontent')), ['show.a.html'])
    // a folder the previous manifest does not list has nothing to carry
    const none = await carryOver(previousEntries(), 'dist-img', root, options({}))
    assert.deepEqual(none, { carried: [], absent: [], clashes: [] })
  })
})

test("an earlier release's files under one path come from the site or a copy on disk, which must hold them all", async () => {
  const entries = [
    entryOf('dist/assets/codec-OLD1.js', 'codec'),
    entryOf('dist/assets/shared-SAME.js', 'shared'),
    entryOf('dist/index.html', 'the old page'),
    entryOf('dist/other.js', 'other'),
  ]
  const files = {
    'dist/assets/shared-SAME.js': 'shared',
    'dist/index.html': 'the new page',
    'copy/dist/assets/codec-OLD1.js': 'codec',
  }
  const site = { [`${SITES.dist}assets/codec-OLD1.js`]: 'codec' }
  for (const source of ['site', 'copy'])
    await withFiles(files, async (root) => {
      const requests = []
      const report = await carryOver(entries, 'dist', root, {
        under: 'assets/',
        from: source === 'copy' ? join(root, 'copy') : undefined,
        fetch: fakeFetch(site, requests),
      })
      // neither the page nor the file outside assets/, which the new build has or lacks
      assert.deepEqual(report, { carried: ['dist/assets/codec-OLD1.js'], absent: [], clashes: [] })
      assert.equal(requests.length, source === 'site' ? 1 : 0)
      assert.equal(readFileSync(join(root, 'dist/assets/codec-OLD1.js'), 'utf8'), 'codec')
      assert.equal(readFileSync(join(root, 'dist/index.html'), 'utf8'), 'the new page')
    })
  // one name with other content: named, and this build's file stays
  await withFiles({ ...files, 'dist/assets/shared-SAME.js': 'changed' }, async (root) => {
    const options = { under: 'assets/', from: join(root, 'copy') }
    const report = await carryOver(entries, 'dist', root, options)
    assert.deepEqual(report.clashes, ['dist/assets/shared-SAME.js'])
    assert.equal(readFileSync(join(root, 'dist/assets/shared-SAME.js'), 'utf8'), 'changed')
  })
  // a copy with a changed file, or without one, is not that release's: nothing is written
  for (const [copy, message] of [
    [{ 'copy/dist/assets/codec-OLD1.js': 'tampered' }, /codec-OLD1\.js is not the file/],
    [{ 'copy/dist/assets/codec-OLD1.js': undefined }, /codec-OLD1\.js is not in /],
  ]) {
    const { 'copy/dist/assets/codec-OLD1.js': body, ...rest } = { ...files, ...copy }
    const changed = body === undefined ? rest : { ...rest, 'copy/dist/assets/codec-OLD1.js': body }
    await withFiles(changed, async (root) => {
      const options = { under: 'assets/', from: join(root, 'copy') }
      await assert.rejects(carryOver(entries, 'dist', root, options), message)
      assert.deepEqual(readdirSync(join(root, 'dist/assets')), ['shared-SAME.js'])
    })
  }
})

test("the command line carries over the previous release's pages from the site and exits 1 on a page that differs", async () => {
  const live = { '/show.b.html': 'page b', '/sub/present.d.html': 'page d' }
  const server = createServer((request, response) => {
    const body = live[request.url]
    response.statusCode = body === undefined ? 404 : 200
    response.end(body ?? 'not here')
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const from = `http://127.0.0.1:${server.address().port}/`
  try {
    await withFiles(
      {
        'dist-usercontent/show.a.html': 'page a, this build',
        'previous.txt': formatManifest(previousEntries()),
      },
      async (root) => {
        const run = async (...args) => {
          const out = []
          const err = []
          const code = await main(args, {
            out: { write: (text) => out.push(text) },
            err: { write: (text) => err.push(text) },
          })
          return { code, out: out.join(''), err: err.join('') }
        }
        const carry = ['--carry-over', join(root, 'previous.txt'), '--root', root]
        const done = await run(...carry, '--folder', 'dist-usercontent', '--from', from)
        assert.equal(done.code, 0, done.err)
        assert.match(done.out, /carried over 2 files of dist-usercontent/)
        assert.match(done.out, /NOT ON THE SITE dist-usercontent\/embed\.c\.html/)
        assert.equal(readFileSync(join(root, 'dist-usercontent', 'show.b.html'), 'utf8'), 'page b')

        live['/show.b.html'] = 'tampered'
        rmSync(join(root, 'dist-usercontent', 'show.b.html'))
        const bad = await run(...carry, '--folder', 'dist-usercontent', '--from', from)
        assert.equal(bad.code, 1)
        assert.match(bad.err, /show\.b\.html/)

        // one folder, named
        assert.match((await run(...carry)).err, /--folder/)
        assert.match(
          (await run(...carry, '--folder', 'dist-usercontent', '--folder', 'dist')).err,
          /--folder/,
        )
      },
    )
  } finally {
    server.close()
  }
})

test("the tool's table of deployed folders is the runbook's and the Workers'", () => {
  const runbook = readFileSync(join(ROOT, 'docs', 'deploy-cloudflare.md'), 'utf8')
  const rows = [
    ...runbook.matchAll(/^\| `(dist[a-z0-9-]*)\/`\s*\|\s*([a-z0-9]+(?:\.[a-z0-9-]+)+)/gm),
  ]
  assert.equal(rows.length, 13, 'the table of step 5 lists thirteen folders')
  const documented = Object.fromEntries(rows.map((row) => [row[1], `https://${row[2]}/`]))
  assert.deepEqual(SITES, documented)
  assert.deepEqual(DEPLOYED_FOLDERS, Object.keys(SITES))
  for (const worker of readSiteWorkers(ROOT)) {
    assert.equal(SITES[worker.directory], 'https://gladoffice.com/')
    // the tool's own copy of the section Workers (it imports nothing of the repository)
    if (worker.site === 'app') assert.equal(SECTIONS[worker.directory], undefined)
    else {
      assert.equal(SECTIONS[worker.directory], worker.site)
      // the route shapes the tool assumes for a section
      const s = worker.site
      for (const route of worker.routes)
        assert.match(
          route,
          new RegExp(
            `^gladoffice\\.com/(?:sitemap-${s}-\\*|(?:[a-z]{2}(?:-[A-Z]{2})?/)?${s}(?:/\\*)?)$`,
          ),
          worker.config,
        )
    }
  }
  assert.equal(Object.keys(SECTIONS).length, 3)
  assert.equal(MANIFEST_NAME, 'gladoffice-web-manifest.txt')
})

test('the command line writes and checks a manifest and exits 1 on a difference', async () => {
  await withFiles(FILES, async (root) => {
    const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' })
    const out = join(root, MANIFEST_NAME)
    const written = run('--root', root, '--out', out, 'dist', 'dist-tmpl')
    assert.equal(written.status, 0, written.stderr)
    assert.match(written.stderr, /9 files in 2 folders/)
    const expected = formatManifest(await manifestOf(root, ['dist', 'dist-tmpl']))
    assert.equal(readFileSync(out, 'utf8'), expected)
    // to standard output when no file is named
    assert.equal(run('--root', root, 'dist', 'dist-tmpl').stdout, expected)
    // without folder names the twelve must exist
    const all = run('--root', root, '--out', out)
    assert.equal(all.status, 1)
    assert.match(all.stderr, /dist-styles/)

    const good = run('--check', root, '--manifest', out)
    assert.equal(good.status, 0, good.stdout + good.stderr)
    assert.match(good.stdout, /9 files/)
    writeFileSync(join(root, 'dist', 'a.js'), 'changed')
    const bad = run('--check', root, '--manifest', out)
    assert.equal(bad.status, 1)
    assert.match(bad.stdout, /DIFFERS dist\/a\.js/)
    assert.match(bad.stdout, /1 problem/)
  })
})
