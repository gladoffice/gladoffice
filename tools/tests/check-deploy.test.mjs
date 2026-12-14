// SPDX-License-Identifier: Apache-2.0
// The deploy guard (docs/deploy-cloudflare.md, step 8; docs/spec/architecture.md, Build and
// hosting): `bun run deploy` deploys the four Workers' folders only after
// tools/check-deploy.mjs accepts them.
// Nothing here runs wrangler or the real build check.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { readSiteWorkers } from '../../apps/web/config/site-workers.ts'
import {
  deployRefusal,
  docsSiteRefusal,
  helpSiteRefusal,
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
/** the record of a full build with every Alpha model */
const FULL = { sparse: false, denoise: true }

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

const workers = readSiteWorkers(new URL('../../', import.meta.url).pathname)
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
const STYLES = {
  _headers: HEADERS,
  'styles/index.html': 'x',
  'de/styles/index.html': 'x',
  'sitemap-styles-en.xml': 'x',
}
const HELP = { _headers: HEADERS, 'help.html': 'x', 'de/help/apps/pdf.html': 'x' }
const DOCS = {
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
    assert.equal(workerRefusal(worker('help'), workers, root), null),
  )
  // a page left at the Help site's old root addresses (owner, 2026-12-01) is the app's path
  for (const stray of ['about.html', 'apps/pdf.html', 'de/apps/pdf.html', 'knowledge.html'])
    withSite('dist-help', { ...HELP, [stray]: 'x' }, (root) =>
      assert.match(workerRefusal(worker('help'), workers, root), /another Worker's routes/, stray),
    )
  withSite('dist-docs', DOCS, (root) =>
    assert.equal(workerRefusal(worker('docs'), workers, root), null),
  )
  withSite('dist-docs', { ...DOCS, 'cli.html': 'x' }, (root) =>
    assert.match(workerRefusal(worker('docs'), workers, root), /another Worker's routes/),
  )
  withSite('dist-styles', STYLES, (root) =>
    assert.equal(workerRefusal(worker('styles'), workers, root), null),
  )
  withSite('dist-styles', { ...STYLES, 'styles-old/x.html': 'x' }, (root) =>
    assert.match(workerRefusal(worker('styles'), workers, root), /another Worker's routes/),
  )
  // the app's folder goes through deployRefusal and its build check
  withSite('dist', { 'gladoffice-build.json': '{"sparse":true}' }, (root) =>
    assert.match(workerRefusal(worker('app'), workers, root, passes), /sparse/),
  )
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
