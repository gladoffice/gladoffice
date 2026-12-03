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
import { readSiteWorkers } from '../../apps/web/config/site-workers.ts'
import {
  DEPLOYED_FOLDERS,
  MANIFEST_NAME,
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
    'https://gladoffice.com/styles/index.html': 'styles',
    'https://gladoffice.com/help.html': 'help',
    'https://gladoffice.com/docs.html': 'docs',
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
    assert.deepEqual(none, { carried: [], absent: [] })
  })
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
  for (const worker of readSiteWorkers(ROOT))
    assert.equal(SITES[worker.directory], 'https://gladoffice.com/')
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
