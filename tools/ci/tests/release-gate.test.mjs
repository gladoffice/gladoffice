// SPDX-License-Identifier: Apache-2.0
// The release gate (tools/ci/release-gate.mjs; docs/RELEASE.md; docs/testing/ci.md, Release
// gate), against a mocked GitHub API.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import test from 'node:test'
import {
  CONFIG,
  DESKTOP_SUITE,
  PUSH_WORKFLOWS,
  desktopSystemsOf,
  SUITES,
  isProduct,
  isSiteFile,
  parseRepo,
  releaseGate,
  suitesFor,
  tagKind,
} from '../release-gate.mjs'

const repo = 'gladoffice/gladoffice'
const sha = 'a'.repeat(40)
const old = 'b'.repeat(40)
const older = 'c'.repeat(40)
const api = 'https://api.github.test'
const server = 'https://github.test'
const root = new URL('../../../', import.meta.url)

let next = 1
/** a workflow run as the API lists it */
const run = (fields) => {
  const id = next++
  return {
    id,
    event: 'workflow_dispatch',
    status: 'completed',
    conclusion: 'success',
    head_sha: sha,
    html_url: `${server}/${repo}/actions/runs/${id}`,
    created_at: new Date(Date.UTC(2026, 10, 22, 0, id)).toISOString(),
    ...fields,
  }
}

/**
 * A fetch that answers the gate's requests: `runs` (workflow file -> runs), `compare`
 * (base commit -> { status, files } or an HTTP error status), `message` (the commit's message). Records the calls.
 */
function github({ runs = {}, compare = {}, message = 'A change' } = {}) {
  const calls = []
  const fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ method, url: String(url), init })
    const path = String(url).slice(api.length)
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
    let m
    if ((m = /^\/repos\/[^/]+\/[^/]+\/actions\/workflows\/([^/]+)\/runs\?(.*)$/.exec(path))) {
      const query = new URLSearchParams(m[2])
      const all = runs[m[1]] ?? []
      const head = query.get('head_sha')
      const list = head
        ? all.filter((r) => r.head_sha === head)
        : all.filter((r) => r.conclusion === 'success')
      return json({ total_count: list.length, workflow_runs: list })
    }
    if ((m = /^\/repos\/[^/]+\/[^/]+\/compare\/([0-9a-f]+)\.\.\.([0-9a-f]+)$/.exec(path))) {
      assert.equal(m[2], sha)
      const diff = compare[m[1]] ?? { status: 'diverged', files: [] }
      if (typeof diff === 'number') return json({ message: 'No common ancestor' }, diff)
      return json({
        status: diff.status,
        // a rename is `old -> new`, as the API gives `previous_filename` and `filename`
        files: diff.files.map((name) => {
          const [from, to] = name.split(' -> ')
          return to ? { filename: to, previous_filename: from } : { filename: from }
        }),
      })
    }
    if (/^\/repos\/[^/]+\/[^/]+\/commits\/[0-9a-f]{40}$/.test(path))
      return json({ sha, commit: { message } })
    return json({ message: 'Not Found' }, 404)
  }
  return { fetch, calls }
}

const push = () => ({ 'ci.yml': [run({ event: 'push' })], 'web.yml': [run({ event: 'push' })] })
const gate = (fetch, options = {}) =>
  releaseGate({ sha, repo, tag: 'v1.0.0', token: 't0ken', fetch, api, ...options })
const failLine = (result) => result.lines.find((l) => l.startsWith('FAIL')) ?? ''

test('the push tier is ci.yml and web.yml and the release suites full, lite and sites, all of them workflows started by hand', () => {
  assert.deepEqual(PUSH_WORKFLOWS, ['ci.yml', 'web.yml'])
  assert.deepEqual(
    Object.values(SUITES).map((s) => s.workflow),
    ['full.yml', 'release-lite.yml', 'release-sites.yml'],
  )
  for (const name of [...PUSH_WORKFLOWS, ...Object.values(SUITES).map((s) => s.workflow)]) {
    const file = new URL(`.github/workflows/${name}`, root)
    assert.ok(existsSync(file), name)
    assert.match(readFileSync(file, 'utf8'), /workflow_dispatch:/, name)
  }
})

test('a formal release needs the full suite, a patch or a tester build full or lite', () => {
  for (const tag of [undefined, 'v1.0.0', 'v1.1.0', 'v2.0.0', 'v1.0.0-beta.3'])
    assert.equal(tagKind(tag), 'formal', tag)
  for (const tag of ['v1.0.0-alpha.1', 'v1.1.0-alpha.12']) assert.equal(tagKind(tag), 'alpha', tag)
  for (const tag of ['v1.0.1', 'v1.2.10']) assert.equal(tagKind(tag), 'patch', tag)
  for (const tag of ['v1.0.0-rc.1', 'v1.0.0-alpha.1.test.2', 'v1.0.1-beta.1'])
    assert.equal(tagKind(tag), 'prerelease', tag)
  assert.throws(() => tagKind('release-1'), /not a version tag/)
  assert.deepEqual(suitesFor('formal'), [SUITES.full])
  assert.deepEqual(suitesFor('alpha'), [SUITES.full, SUITES.lite])
  assert.deepEqual(suitesFor('patch'), [SUITES.full, SUITES.lite])
  assert.deepEqual(suitesFor('prerelease'), [SUITES.full, SUITES.lite])
})

test('an Alpha takes a lite record; a Beta and a minor release still need full', async () => {
  const runs = { ...push(), 'release-lite.yml': [run({})] }
  const alpha = await gate(github({ runs }).fetch, { tag: 'v1.0.0-alpha.1' })
  assert.equal(alpha.ok, true, alpha.lines.join('\n'))
  assert.match(alpha.lines.at(-1), /^PASS Release suite \(lite\)/)
  for (const tag of ['v1.0.0-beta.1', 'v1.1.0']) {
    const result = await gate(github({ runs }).fetch, { tag })
    assert.equal(result.ok, false, tag)
    assert.match(
      failLine(result),
      /no green Release suite \(full\) record covers .* \(formal\)/,
      tag,
    )
  }
})

test('only product files invalidate a record: code, config, data and tests, not documentation', () => {
  for (const path of [
    'apps/web/src/App.svelte',
    'packages/templates/translations/de/x.json',
    'packages/music-library/library/a.gladmusic',
    'packages/stylepick/ai/en/dense.md',
    'skills/gladoffice/SKILL.md',
    'e2e/web/home.spec.ts',
    'fixtures/docx/a.docx',
    'tools/check-web-build.mjs',
    '.github/workflows/web.yml',
    'package.json',
    'bun.lock',
    // bun.lock names a patch without its hash
    'patches/@univerjs%2Fsheets-formula-ui@0.25.1.patch',
    'wrangler.toml',
    'vitest.config.ts',
    '.nvmrc',
  ])
    assert.ok(isProduct(path), path)
  for (const path of [
    'docs/spec/quality.md',
    'docs/assets/screen.png',
    'docs/RELEASE.md',
    'TODO.md',
    'README.md',
    'AGENTS.md',
    'apps/web/README.md',
    'packages/cli/CHANGELOG.md',
    '.status/now.js',
    'NOTICE.md',
  ])
    assert.ok(!isProduct(path), path)
  // the sites' own paths, and nothing the app also builds from
  for (const path of [
    'apps/styles-site/src/help/content/en/apps/doc.json',
    'apps/styles-site/src/docs/lib/model.ts',
    'e2e/styles-site/help.spec.ts',
    'wrangler.styles.toml',
    'wrangler.help.toml',
    'wrangler.docs.toml',
  ])
    assert.ok(isSiteFile(path), path)
  for (const path of ['apps/web/src/topbar.ts', 'packages/ui/src/tokens.css', 'wrangler.toml'])
    assert.ok(!isSiteFile(path), path)
  for (const prefix of CONFIG.sitesPaths) assert.ok(isProduct(prefix.replace(/\/$/, '/x.ts')))
})

test('a Markdown file the app or the CLI ships is product: every ?raw import and the public folder', () => {
  const hits = execFileSync(
    'git',
    ['grep', '-oE', "'\\.[^']+\\.md\\?raw'", '--', 'apps', 'packages'],
    { cwd: root, encoding: 'utf8' },
  )
  const files = [...hits.matchAll(/^([^:]+):'(.+)\?raw'$/gm)].map((m) =>
    posix.join(posix.dirname(m[1]), m[2]),
  )
  assert.ok(files.length > 10)
  for (const file of files) assert.ok(isProduct(file), `${file} would not invalidate a record`)
  assert.ok(isProduct('apps/web/public/agents.md'))
})

test('every tracked file type in the product folders is product unless it is documentation', () => {
  const files = execFileSync('git', ['ls-files', ...CONFIG.productFolders], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\n')
    .filter(Boolean)
  assert.ok(files.length > 1000)
  for (const file of files)
    if (!file.endsWith('.md')) assert.ok(isProduct(file), `${file} would not invalidate a record`)
})

test('a commit message never skips the suite, not even one quoting the old marker', async () => {
  const message = 'Do not use [release-gate: skip] for this release\n\n[release-gate: skip]'
  const result = await gate(github({ runs: push(), message }).fetch)
  assert.equal(result.ok, false, result.lines.join('\n'))
  assert.equal(result.skipped, false)
  assert.ok(!('skipKeyword' in CONFIG))
})

test('a commit with a green full run and push tier is released, by reading runs only', async () => {
  const { fetch, calls } = github({ runs: { ...push(), 'full.yml': [run({})] } })
  const result = await gate(fetch)
  assert.equal(result.ok, true, result.lines.join('\n'))
  assert.equal(result.skipped, false)
  assert.equal(result.lines.filter((l) => l.startsWith('PASS')).length, 3)
  assert.match(result.lines.at(-1), /^PASS Release suite \(full\) .*runs\/\d+ on aaaaaaaaaa$/)
  assert.ok(calls.every((call) => call.method === 'GET'))
  for (const call of calls) assert.equal(call.init.headers.authorization, 'Bearer t0ken')
})

test('a formal release refuses a lite record; a patch takes it', async () => {
  const runs = { ...push(), 'release-lite.yml': [run({})] }
  const formal = await gate(github({ runs }).fetch)
  assert.equal(formal.ok, false)
  assert.match(
    failLine(formal),
    /no green Release suite \(full\) record covers .* v1\.0\.0 \(formal\); trigger Release suite \(full\) .*gh workflow run full\.yml --ref main/,
  )
  const patch = await gate(github({ runs }).fetch, { tag: 'v1.0.1' })
  assert.equal(patch.ok, true, patch.lines.join('\n'))
  assert.match(patch.lines.at(-1), /^PASS Release suite \(lite\)/)
  const tester = await gate(github({ runs: push() }).fetch, { tag: 'v1.0.0-rc.1' })
  assert.match(
    failLine(tester),
    /Release suite \(full\) or Release suite \(lite\).*trigger Release suite \(lite\)/,
  )
})

test('a green record on an ancestor covers the commit when only documentation changed since', async () => {
  const runs = { ...push(), 'full.yml': [run({ head_sha: old })] }
  const compare = { [old]: { status: 'ahead', files: ['docs/RELEASE.md', 'TODO.md'] } }
  const result = await gate(github({ runs, compare }).fetch)
  assert.equal(result.ok, true, result.lines.join('\n'))
  assert.match(result.lines.at(-1), /on bbbbbbbbbb, no product file changed since$/)
})

test('a product change since the newest record needs a new run', async () => {
  const runs = { ...push(), 'full.yml': [run({ head_sha: older }), run({ head_sha: old })] }
  const compare = {
    [old]: { status: 'ahead', files: ['docs/x.md', 'apps/web/src/App.svelte'] },
    [older]: { status: 'ahead', files: ['docs/x.md'] },
  }
  const { fetch, calls } = github({ runs, compare })
  const result = await gate(fetch)
  assert.equal(result.ok, false)
  assert.match(
    failLine(result),
    /older than product changes: apps\/web\/src\/App\.svelte; trigger Release suite \(full\)/,
  )
  // the older record is not looked at: it has every change the newer one has
  assert.ok(!calls.some((call) => call.url.includes(`/compare/${older}`)))
})

test('a file moved out of the product since the record is a product change', async () => {
  const runs = { ...push(), 'full.yml': [run({ head_sha: old })] }
  const compare = {
    [old]: { status: 'ahead', files: ['apps/web/public/logo.svg -> docs/assets/logo.svg'] },
  }
  const result = await gate(github({ runs, compare }).fetch)
  assert.equal(result.ok, false)
  assert.match(failLine(result), /older than product changes: apps\/web\/public\/logo\.svg/)
})

test('a record on a commit that is not an ancestor does not count', async () => {
  const runs = { ...push(), 'full.yml': [run({ head_sha: old })] }
  const compare = { [old]: { status: 'diverged', files: [] } }
  const result = await gate(github({ runs, compare }).fetch)
  assert.match(failLine(result), /no green Release suite \(full\) record covers/)
})

test('a record on a commit GitHub no longer has does not count, and the next one is tried', async () => {
  const runs = { ...push(), 'full.yml': [run({ head_sha: older }), run({ head_sha: old })] }
  const compare = { [old]: 404, [older]: { status: 'ahead', files: [] } }
  const result = await gate(github({ runs, compare }).fetch)
  assert.equal(result.ok, true, result.lines.join('\n'))
  await assert.rejects(gate(github({ runs, compare: { [old]: 500 } }).fetch), /compare.*500/)
})

test('a full diff too long to list counts as a product change', async () => {
  const runs = { ...push(), 'full.yml': [run({ head_sha: old })] }
  const files = Array.from({ length: 300 }, (_, i) => `docs/${i}.md`)
  const result = await gate(github({ runs, compare: { [old]: { status: 'ahead', files } } }).fetch)
  assert.match(failLine(result), /300 or more files changed/)
})

test('site-only changes since the full record are covered by a later green sites record', async () => {
  const mid = 'd'.repeat(40)
  const runs = {
    ...push(),
    'full.yml': [run({ head_sha: old })],
    'release-sites.yml': [run({ head_sha: mid })],
  }
  const site = 'apps/styles-site/src/help/content/en/apps/doc.json'
  const compare = {
    [old]: { status: 'ahead', files: [site, 'docs/x.md'] },
    [mid]: { status: 'ahead', files: ['TODO.md'] },
  }
  const result = await gate(github({ runs, compare }).fetch)
  assert.equal(result.ok, true, result.lines.join('\n'))
  assert.match(
    result.lines.at(-2),
    /^PASS Release suite \(full\) .* 1 site file\(s\) changed since$/,
  )
  assert.match(result.lines.at(-1), /^PASS Release suite \(sites\) .* on dddddddddd/)
  // without the sites record, the gate says what to trigger
  delete runs['release-sites.yml']
  const missing = await gate(github({ runs, compare }).fetch)
  assert.match(
    failLine(missing),
    /site files changed since bbbbbbbbbb \(apps\/styles-site\/.*trigger Release suite \(sites\) .*release-sites\.yml/,
  )
  // a sites record older than the site change does not cover it
  runs['release-sites.yml'] = [run({ head_sha: older })]
  compare[older] = { status: 'ahead', files: [site] }
  assert.equal((await gate(github({ runs, compare }).fetch)).ok, false)
})

test('a site change beside an app change needs the full suite again', async () => {
  const runs = { ...push(), 'full.yml': [run({ head_sha: old })], 'release-sites.yml': [run({})] }
  const compare = {
    [old]: { status: 'ahead', files: ['apps/styles-site/src/x.ts', 'packages/ui/src/tokens.css'] },
  }
  const result = await gate(github({ runs, compare }).fetch)
  assert.match(failLine(result), /older than product changes: .*packages\/ui\/src\/tokens\.css/)
})

test('a suite run on the commit still going or failed is reported, with what to do', async () => {
  for (const [fields, words] of [
    [
      { status: 'in_progress', conclusion: null },
      'still running on .*; run the gate again when it passes',
    ],
    [{ conclusion: 'failure' }, 'failed on .*; fix it, then trigger Release suite \\(full\\)'],
  ]) {
    const result = await gate(github({ runs: { ...push(), 'full.yml': [run(fields)] } }).fetch)
    assert.equal(result.ok, false)
    assert.match(failLine(result), new RegExp(words))
  }
  // one green run is enough, even beside a failed one
  const both = { ...push(), 'full.yml': [run({ conclusion: 'failure' }), run({})] }
  assert.equal((await gate(github({ runs: both }).fetch)).ok, true)
})

test('a macOS run that failed, still runs or never started leaves the gate open, and the gate never asks for one', async () => {
  for (const [suite, tag] of [
    ['full.yml', 'v1.0.0-beta.1'],
    ['release-lite.yml', 'v1.0.0-alpha.0.dev.4'],
  ])
    for (const macos of [
      [run({ conclusion: 'failure' })],
      [run({ conclusion: 'cancelled' })],
      [run({ status: 'queued', conclusion: null })],
      [],
    ]) {
      const { fetch, calls } = github({
        runs: { ...push(), [suite]: [run({})], 'release-macos.yml': macos },
      })
      const result = await gate(fetch, { tag })
      assert.equal(result.ok, true, result.lines.join('\n'))
      assert.ok(calls.every((call) => !call.url.includes('release-macos.yml')))
    }
  // Linux and Windows still block: their suite's failure closes the gate
  const red = { ...push(), 'release-lite.yml': [run({ conclusion: 'failure' })] }
  const result = await gate(github({ runs: red }).fetch, { tag: 'v1.0.0-alpha.0.dev.4' })
  assert.equal(result.ok, false)
})

test('a web release needs no desktop run:the desktop packages are the Desktop suite, apart from the web suites (owner’s release order, 2026-12-14)', async () => {
  assert.equal(DESKTOP_SUITE.workflow, 'desktop-suite.yml')
  const desktopSuite = readFileSync(new URL('.github/workflows/desktop-suite.yml', root), 'utf8')
  assert.match(desktopSuite, /^on:\n {2}workflow_dispatch:\n/m)
  assert.doesNotMatch(desktopSuite, /^ {2}(push|pull_request|workflow_run|schedule|release):/m)
  // its run name carries the systems it built, which the gate reads back
  assert.match(
    desktopSuite,
    /^run-name: Desktop suite \(\$\{\{ inputs\.new-packages == 'none' && inputs\.systems /m,
  )
  assert.deepEqual(desktopSystemsOf('Desktop suite (linux,windows,macos)'), [
    'linux',
    'windows',
    'macos',
  ])
  assert.deepEqual(desktopSystemsOf('Desktop suite (linux)'), ['linux'])
  for (const title of [
    'Desktop suite',
    'Release suite (full)',
    undefined,
    'Desktop suite (linux) x',
    // packages no release carries yet, which build no system (desktop-suite.yml, new-packages)
    'Desktop suite (new packages rpm,macos-x64)',
  ])
    assert.deepEqual(desktopSystemsOf(title), [], String(title))
  // the web suites build no desktop package
  const suite = readFileSync(new URL('.github/workflows/release-suite.yml', root), 'utf8')
  assert.doesNotMatch(suite, /^ {2}desktop:/m)
  assert.doesNotMatch(suite, /electron-builder|scripts\/package\.mjs|--project=electron/)
  // a web release passes with a failed desktop run on the commit, and never asks for one
  const { fetch, calls } = github({
    runs: {
      ...push(),
      'full.yml': [run({})],
      'desktop-suite.yml': [run({ conclusion: 'failure', display_title: 'Desktop suite (linux)' })],
    },
  })
  assert.equal((await gate(fetch)).ok, true)
  assert.ok(calls.every((call) => !call.url.includes('desktop-suite.yml')))
  // wiring: only desktop-release.yml passes its systems to the gate
  const gateYml = readFileSync(new URL('.github/workflows/release-gate.yml', root), 'utf8')
  assert.match(gateYml, /DESKTOP: \$\{\{ inputs\.desktop-systems \}\}/)
  assert.match(gateYml, /args\+=\(--desktop "\$DESKTOP"\)/)
  const desktopRelease = readFileSync(
    new URL('.github/workflows/desktop-release.yml', root),
    'utf8',
  )
  assert.match(desktopRelease, /desktop-systems: \$\{\{ inputs\.systems \}\}/)
  const web = readFileSync(new URL('.github/workflows/release-web.yml', root), 'utf8')
  assert.doesNotMatch(web, /desktop-systems/)
})

test('a desktop release needs a green Desktop suite run on the commit itself that built every system it publishes', async () => {
  const desktopRun = (systems, fields = {}) =>
    run({ display_title: `Desktop suite (${systems})`, ...fields })
  const release = (desktopRuns, desktop = ['linux']) =>
    gate(
      github({ runs: { ...push(), 'full.yml': [run({})], 'desktop-suite.yml': desktopRuns } })
        .fetch,
      { desktop },
    )
  // none, or only runs of other systems or another commit
  for (const runs of [
    [],
    [desktopRun('windows')],
    [desktopRun('linux', { head_sha: old })],
    [run({ display_title: 'Desktop suite' })],
  ]) {
    const result = await release(runs)
    assert.equal(result.ok, false)
    assert.match(
      failLine(result),
      /^FAIL no Desktop suite run with linux on a{40}; trigger Desktop suite .*-f systems=/,
    )
  }
  // green with the systems released, or more
  for (const systems of ['linux', 'linux,windows,macos']) {
    const result = await release([desktopRun(systems)])
    assert.equal(result.ok, true, result.lines.join('\n'))
    assert.match(result.lines.at(-1), /^PASS Desktop suite \(linux\) .*runs\/\d+$/)
  }
  // two systems need one run that built both
  assert.equal(
    (await release([desktopRun('linux'), desktopRun('windows')], ['linux', 'windows'])).ok,
    false,
  )
  assert.equal((await release([desktopRun('linux,windows')], ['linux', 'windows'])).ok, true)
  // failed or still going
  for (const [fields, words] of [
    [{ conclusion: 'failure' }, 'failed on .*; fix it, then trigger Desktop suite'],
    [{ status: 'in_progress', conclusion: null }, 'still running on .*; run the gate again'],
  ]) {
    const result = await release([desktopRun('linux', fields)])
    assert.equal(result.ok, false)
    assert.match(failLine(result), new RegExp(`^FAIL Desktop suite \\(linux\\) ${words}`))
  }
  // the web suite's record is still needed
  const noRecord = await gate(
    github({ runs: { ...push(), 'desktop-suite.yml': [desktopRun('linux')] } }).fetch,
    { desktop: ['linux'] },
  )
  assert.equal(noRecord.ok, false)
  // the owner's skip, from the release's own input, skips this run too, loudly
  const skipped = await gate(github({ runs: push() }).fetch, {
    desktop: ['linux'],
    ownerSkip: true,
  })
  assert.equal(skipped.ok, true)
  assert.match(skipped.lines.at(-1), /nor a Desktop suite run$/)
})

test('the owner’s skip comes from the release input, passes without a record, loudly, but not without the push tier', async () => {
  const result = await gate(github({ runs: push() }).fetch, { ownerSkip: true })
  assert.equal(result.ok, true, result.lines.join('\n'))
  assert.equal(result.skipped, true)
  assert.match(
    result.lines.at(-1),
    /^WARNING release suite skipped by owner: RELEASE_GATE_OWNER_SKIP/,
  )
  const noPush = await gate(github({ runs: { 'ci.yml': push()['ci.yml'] } }).fetch, {
    ownerSkip: true,
  })
  assert.equal(noPush.ok, false)
  // on GitHub only a dispatch input of the release workflow sets it, never a tag push: the
  // desktop release has no other trigger (the owner's release order, 2026-12-14)
  const gateYml = readFileSync(new URL('.github/workflows/release-gate.yml', root), 'utf8')
  assert.match(gateYml, /RELEASE_GATE_OWNER_SKIP: \$\{\{ inputs\.owner-skip && '1' \|\| '' \}\}/)
  const desktop = readFileSync(new URL('.github/workflows/desktop-release.yml', root), 'utf8')
  assert.match(desktop, /owner-skip: \$\{\{ inputs\.skip-release-suite \}\}/)
  assert.match(desktop, /^on:\n {2}workflow_dispatch:\n/m)
  assert.doesNotMatch(desktop, /^ {2}(push|pull_request|workflow_run|schedule|release):/m)
})

test('the push tier must have passed on the commit itself: pull-request runs and runs by hand do not count', async () => {
  for (const [name, runsOf, words] of [
    ['missing', [], 'has no run'],
    ['pull request only', [run({ event: 'pull_request' })], 'has no run'],
    // a run by hand may be of another branch
    [
      'a run by hand after a failed push',
      [
        run({ event: 'push', conclusion: 'failure', created_at: '2026-01-01T00:00:00Z' }),
        run({ event: 'workflow_dispatch', created_at: '2026-01-02T00:00:00Z' }),
      ],
      'failed',
    ],
    ['by hand only', [run({ event: 'workflow_dispatch' })], 'has no run'],
    ['failed', [run({ event: 'push', conclusion: 'failure' })], 'failed'],
    ['running', [run({ event: 'push', status: 'in_progress', conclusion: null })], 'still running'],
  ]) {
    const runs = { ...push(), 'full.yml': [run({})], 'web.yml': runsOf }
    const result = await gate(github({ runs }).fetch)
    assert.equal(result.ok, false, name)
    assert.ok(
      result.lines.some((l) => l.startsWith('FAIL push tier web.yml') && l.includes(words)),
      `${name}: ${result.lines.join('\n')}`,
    )
  }
})

test('an API error stops the gate with its status', async () => {
  const fetch = async () => new Response('{"message":"Bad credentials"}', { status: 401 })
  await assert.rejects(gate(fetch), /401.*Bad credentials/)
})

test('the gate wants a full commit hash, a repository and a version tag', async () => {
  const { fetch } = github({ runs: push() })
  await assert.rejects(gate(fetch, { sha: 'abc123' }), /full 40-character hash/)
  await assert.rejects(gate(fetch, { repo: '' }), /repository/)
  await assert.rejects(gate(fetch, { tag: 'latest' }), /not a version tag/)
})

test('the repository is read from a GitHub remote URL', () => {
  assert.equal(parseRepo('https://github.com/gladoffice/gladoffice.git'), repo)
  assert.equal(parseRepo('https://github.com/gladoffice/gladoffice'), repo)
  assert.equal(parseRepo('git@github.com:gladoffice/gladoffice.git'), repo)
  assert.equal(parseRepo('ssh://git@github.com/gladoffice/gladoffice.git'), repo)
  assert.equal(parseRepo('/home/someone/repo'), undefined)
})
