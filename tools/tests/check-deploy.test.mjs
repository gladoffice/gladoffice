// SPDX-License-Identifier: Apache-2.0
// The deploy guard (docs/deploy-cloudflare.md, step 8; docs/spec/architecture.md, Build and
// hosting): `bun run deploy` deploys the four Workers' folders only after
// tools/check-deploy.mjs accepts them.
// Nothing here runs wrangler or the real build check.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { readSiteWorkers } from '../../apps/web/config/site-workers.ts'
import { buildSource, writeSourceRecord } from '../build-source.mjs'
import {
  deployRefusal,
  docsSiteRefusal,
  helpSiteRefusal,
  sourceRefusal,
  styleSiteRefusal,
  workerRefusal,
} from '../check-deploy.mjs'

/** a dist/ with `record` as its gladoffice-build.json (none when undefined) */
function withDist(record, run) {
  const dist = mkdtempSync(join(tmpdir(), 'gladoffice-deploy-'))
  try {
    if (record !== undefined)
      writeFileSync(join(dist, 'gladoffice-build.json'), JSON.stringify(record))
    return run(dist)
  } finally {
    rmSync(dist, { recursive: true, force: true })
  }
}
const passes = () => true
const fails = () => false
const HEAD = 'a'.repeat(40)
/** what every build records of its source: HEAD, on a clean tree */
const SOURCE = { commit: HEAD, clean: true }
/** the record of a full build with every Alpha model */
const FULL = { sparse: false, denoise: true, ...SOURCE }

test('a sparse dist is never deployed', () => {
  let checked = false
  const refusal = withDist({ sparse: true }, (dist) => deployRefusal(dist, () => (checked = true)))
  assert.match(refusal, /sparse/)
  assert.equal(checked, false)
})

test('a dist without its build record is never deployed', () => {
  assert.match(
    withDist(undefined, (dist) => deployRefusal(dist, passes)),
    /gladoffice-build\.json/,
  )
  assert.match(
    deployRefusal(join(tmpdir(), 'gladoffice-no-such-dist'), passes),
    /gladoffice-build\.json/,
  )
})

test('a dist built without Smart Denoise is never deployed', () => {
  for (const record of [{ sparse: false, denoise: false }, { sparse: false }]) {
    let checked = false
    const refusal = withDist(record, (dist) => deployRefusal(dist, () => (checked = true)))
    assert.match(refusal, /Smart Denoise/)
    assert.match(refusal, /denoise pack/)
    assert.equal(checked, false)
  }
  assert.equal(
    withDist(FULL, (dist) => deployRefusal(dist, passes)),
    null,
  )
})

test('a dist that fails the build check is never deployed', () => {
  assert.match(
    withDist(FULL, (dist) => deployRefusal(dist, fails)),
    /check-web-build/,
  )
  // the check is given the dist it guards
  let given
  const refusal = withDist(
    FULL,
    (dist) =>
      deployRefusal(dist, (checked) => {
        given = checked
        return true
      }) ?? dist,
  )
  assert.equal(given, refusal)
})

const workers = readSiteWorkers(fileURLToPath(new URL('../../', import.meta.url)))
const worker = (name) => workers.find((w) => w.site === name)

/** a folder with `files` (path → text) in a new temporary root, as `dir` */
function withSite(dir, files, run) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-deploy-'))
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, dir, path)), { recursive: true })
      writeFileSync(join(root, dir, path), text)
    }
    return run(root, join(root, dir))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
const HEADERS = '/*\n  X-Content-Type-Options: nosniff\n'
const RECORD = JSON.stringify(SOURCE)
const STYLES = {
  'gladoffice-build.json': RECORD,
  _headers: HEADERS,
  'styles/index.html': 'x',
  'de/styles/index.html': 'x',
  'sitemap-styles-en.xml': 'x',
}
const HELP = {
  'gladoffice-build.json': RECORD,
  _headers: HEADERS,
  'help.html': 'x',
  'de/help/apps/pdf.html': 'x',
}
const DOCS = {
  'gladoffice-build.json': RECORD,
  _headers: HEADERS,
  'docs.html': 'x',
  'docs/cli.html': 'x',
  'sitemap-docs-en.xml': 'x',
}

test('a style site without its thumbnail or preview site is refused', () => {
  withSite('dist-styles', STYLES, (_, dir) => assert.equal(styleSiteRefusal(dir), null))
  for (const [folder, variable] of [
    ['thumb', 'GLADOFFICE_STYLES_THUMBS_URL'],
    ['preview', 'GLADOFFICE_STYLES_PREVIEWS_URL'],
  ])
    withSite('dist-styles', { ...STYLES, [`styles/${folder}/a.webp`]: 'x' }, (_, dir) =>
      assert.match(styleSiteRefusal(dir), new RegExp(variable)),
    )
  // none built yet
  withSite('dist-styles', { _headers: HEADERS }, (_, dir) =>
    assert.match(styleSiteRefusal(dir), /build:site/),
  )
})

test('a style or Help site built for local review is never deployed', () => {
  for (const name of ['_img', '_font'])
    withSite('dist-styles', { ...STYLES, [`styles/${name}/a`]: 'x' }, (_, dir) =>
      assert.match(styleSiteRefusal(dir), /--local-assets/),
    )
  withSite('dist-help', HELP, (_, dir) => assert.equal(helpSiteRefusal(dir), null))
  withSite('dist-help', { ...HELP, 'help/_assets/_font/a.woff2': 'x' }, (_, dir) =>
    assert.match(helpSiteRefusal(dir), /--local-assets/),
  )
  withSite('dist-help', { _headers: HEADERS }, (_, dir) =>
    assert.match(helpSiteRefusal(dir), /build:site/),
  )
  withSite('dist-docs', DOCS, (_, dir) => assert.equal(docsSiteRefusal(dir), null))
  withSite('dist-docs', { _headers: HEADERS }, (_, dir) =>
    assert.match(docsSiteRefusal(dir), /build:site/),
  )
})

test("a file at another Worker's address is never deployed", () => {
  withSite('dist-help', HELP, (root) =>
    assert.equal(workerRefusal(worker('help'), workers, root, passes, HEAD), null),
  )
  // a page left at the Help site's old root addresses (owner, 2026-12-01) is the app's path
  for (const stray of ['about.html', 'apps/pdf.html', 'de/apps/pdf.html', 'knowledge.html'])
    withSite('dist-help', { ...HELP, [stray]: 'x' }, (root) =>
      assert.match(
        workerRefusal(worker('help'), workers, root, passes, HEAD),
        /another Worker's routes/,
        stray,
      ),
    )
  withSite('dist-docs', DOCS, (root) =>
    assert.equal(workerRefusal(worker('docs'), workers, root, passes, HEAD), null),
  )
  withSite('dist-docs', { ...DOCS, 'cli.html': 'x' }, (root) =>
    assert.match(
      workerRefusal(worker('docs'), workers, root, passes, HEAD),
      /another Worker's routes/,
    ),
  )
  withSite('dist-styles', STYLES, (root) =>
    assert.equal(workerRefusal(worker('styles'), workers, root, passes, HEAD), null),
  )
  withSite('dist-styles', { ...STYLES, 'styles-old/x.html': 'x' }, (root) =>
    assert.match(
      workerRefusal(worker('styles'), workers, root, passes, HEAD),
      /another Worker's routes/,
    ),
  )
  // the app's folder goes through deployRefusal and its build check
  withSite(
    'dist',
    { 'gladoffice-build.json': JSON.stringify({ ...SOURCE, sparse: true }) },
    (root) => assert.match(workerRefusal(worker('app'), workers, root, passes, HEAD), /sparse/),
  )
})

const FOLDERS = {
  app: { 'gladoffice-build.json': JSON.stringify(FULL) },
  styles: STYLES,
  help: HELP,
  docs: DOCS,
}
/** workerRefusal for each Worker's folder, its build record changed by `source`, at `head` */
function refusals(source, head = HEAD) {
  return workers.map(({ site, directory }) => {
    let checked = false
    const record = { ...JSON.parse(FOLDERS[site]['gladoffice-build.json']), ...source }
    const files = { ...FOLDERS[site], 'gladoffice-build.json': JSON.stringify(record) }
    const refusal = withSite(directory, files, (root) =>
      workerRefusal(worker(site), workers, root, () => (checked = true), head),
    )
    // a folder of another source never reaches the app's build check
    if (refusal) assert.equal(checked, false, site)
    return refusal
  })
}

test('a folder built from another commit is never deployed', () => {
  assert.deepEqual(refusals({}), [null, null, null, null])
  for (const refusal of refusals({ commit: 'b'.repeat(40) })) assert.match(refusal, /not from HEAD/)
  for (const refusal of refusals({ commit: null })) assert.match(refusal, /an unknown commit/)
  for (const refusal of refusals({ commit: undefined })) assert.match(refusal, /an unknown commit/)
  // outside a git checkout there is no HEAD to match, even for a record without a commit
  for (const refusal of refusals({ commit: null }, null)) assert.match(refusal, /git checkout/)
})

test('a folder built from a tree with changes is never deployed', () => {
  for (const clean of [false, undefined])
    for (const refusal of refusals({ clean })) assert.match(refusal, /uncommitted or untracked/)
})

test('a build records its commit and whether the tree was clean', () => {
  const repo = mkdtempSync(join(tmpdir(), 'gladoffice-source-'))
  const git = (...args) =>
    spawnSync(
      'git',
      [
        '-C',
        repo,
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@t',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { encoding: 'utf8' },
    ).stdout.trim()
  try {
    // no checkout above the temporary folder either, wherever TMPDIR points
    const ceiling = process.env.GIT_CEILING_DIRECTORIES
    process.env.GIT_CEILING_DIRECTORIES = dirname(repo)
    try {
      assert.deepEqual(buildSource(repo), { commit: null, clean: false })
    } finally {
      if (ceiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES
      else process.env.GIT_CEILING_DIRECTORIES = ceiling
    }
    git('init', '-q')
    writeFileSync(join(repo, '.gitignore'), 'dist/\n')
    writeFileSync(join(repo, 'a.txt'), 'a')
    git('add', '.')
    git('commit', '-q', '-m', 'a')
    const commit = git('rev-parse', 'HEAD')
    assert.match(commit, /^[0-9a-f]{40,64}$/)
    assert.deepEqual(buildSource(repo), { commit, clean: true })
    // an ignored file is no change: the build's own output, its record among it, is ignored
    mkdirSync(join(repo, 'dist'))
    writeSourceRecord(join(repo, 'dist'), buildSource(repo))
    assert.deepEqual(
      JSON.parse(readFileSync(join(repo, 'dist', 'gladoffice-build.json'), 'utf8')),
      { commit, clean: true },
    )
    assert.equal(sourceRefusal(join(repo, 'dist'), commit), null)
    assert.deepEqual(buildSource(repo), { commit, clean: true })
    writeFileSync(join(repo, 'b.txt'), 'b')
    assert.deepEqual(buildSource(repo), { commit, clean: false })
    rmSync(join(repo, 'b.txt'))
    writeFileSync(join(repo, 'a.txt'), 'changed')
    assert.deepEqual(buildSource(repo), { commit, clean: false })
    // template data being edited is ignored by git, so git calls that tree clean
    writeFileSync(join(repo, '.gitignore'), 'dist/\n.cache/\n')
    const pin = { pack: 'templates-1.tar.zst', files: 0 }
    writeFileSync(join(repo, 'packs.json'), JSON.stringify({ snapshots: { templates: pin } }))
    git('add', '.')
    git('commit', '-q', '-m', 'pin')
    const stamp = (text) => {
      mkdirSync(join(repo, '.cache', 'snapshots'), { recursive: true })
      writeFileSync(join(repo, '.cache', 'snapshots', 'templates'), text)
    }
    assert.equal(buildSource(repo).clean, false)
    stamp('templates-1.tar.zst\n')
    assert.equal(buildSource(repo).clean, true)
    stamp('edit abc\n')
    assert.equal(buildSource(repo).clean, false)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('the deploy script runs the release gate and the check before wrangler', () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  )
  const steps = (script) => script.split('&&').map((step) => step.trim())
  // the app's deploys first look up the release-suite record (docs/RELEASE.md), then all
  // four Workers after one check of all four folders
  const gate = 'node tools/ci/release-gate.mjs'
  const all = steps(scripts.deploy)
  assert.deepEqual(all.slice(0, 2), [gate, 'node tools/check-deploy.mjs'])
  // wrangler is not a dependency of the workspace: `bun run wrangler` runs the one locked in
  // tools/deploy, as release-web.yml does (tools/tests/release-web-workflow.test.mjs)
  const wrangler = 'bun run wrangler'
  assert.deepEqual(
    all.slice(2).sort(),
    workers.map(({ config }) => `${wrangler} deploy -c ${config}`).sort(),
  )
  // one script per Worker, each checking its own folder first; the app's after the gate
  for (const { site, config } of workers)
    assert.deepEqual(steps(scripts[`deploy:${site}`]), [
      ...(site === 'app' ? [gate] : []),
      `node tools/check-deploy.mjs ${site}`,
      `${wrangler} deploy -c ${config}`,
    ])
  // no other script deploys
  for (const [name, script] of Object.entries(scripts))
    if (name !== 'deploy' && !name.startsWith('deploy:'))
      assert.ok(!/wrangler\s+deploy/.test(script), name)
})
