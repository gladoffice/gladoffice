// SPDX-License-Identifier: Apache-2.0
// The specs each CI browser run leaves out (e2e/web/ci-specs.ts; docs/testing/ci.md).
import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  LOAD_SENSITIVE,
  MANUAL,
  NEEDS_BASELINES,
  NEEDS_PICTURES,
  NEEDS_SERVERS,
  NIGHTLY,
  SLOW,
  ignoredSpecs,
} from '../../e2e/web/ci-specs.ts'
import { MAX_QUARANTINED, QUARANTINED, quarantineGrep } from '../../e2e/web/quarantine.ts'
import { NEW_FONT_SITE } from '../../packages/fonts/src/sites.mjs'
import { NEW_PICTURE_SITE } from '../../packages/templates/scripts/picture-sites.mjs'
import { FOLDERS, LIST } from '../ci/web-dist-files.mjs'
import { GROUP_NAMES, OPTIONAL_GROUPS } from '../packs/packs-lib.mjs'

const repo = new URL('../../', import.meta.url)
const workflow = (name) => readFileSync(new URL(`.github/workflows/${name}`, repo), 'utf8')
const globs = (specs) => specs.map((spec) => `**/${spec}`)
/** a job's text: from its `  name:` line to the next job */
const job = (text, name) =>
  text.split(new RegExp(`^ {2}${name}:\\s*$`, 'm'))[1]?.split(/^ {2}\S/m)[0] ?? ''
/** the release suites' jobs, which full.yml, release-lite.yml and release-sites.yml call */
const suite = () => workflow('release-suite.yml')
/** a job's `fromJSON(inputs.level == 'full' && '[…]' || '[…]')` matrix: [full, lite] */
const levelMatrix = (text) => [...text.matchAll(/'(\[[^']*\])'/g)].map((m) => JSON.parse(m[1]))

test('every spec the CI runs leave out exists', () => {
  for (const spec of [
    ...NEEDS_PICTURES,
    ...NEEDS_SERVERS,
    ...NEEDS_BASELINES,
    ...SLOW,
    ...LOAD_SENSITIVE,
  ])
    assert.ok(existsSync(new URL(`e2e/web/${spec}`, repo)), spec)
})

test('every spec that loads the render harness is a server spec', () => {
  const dir = new URL('e2e/web/', repo)
  const harness = readdirSync(dir).filter(
    (name) =>
      name.endsWith('.spec.ts') &&
      readFileSync(new URL(name, dir), 'utf8').includes('GLADOFFICE_RENDER_URL'),
  )
  assert.ok(harness.length > 0)
  for (const spec of harness) assert.ok(NEEDS_SERVERS.includes(spec), spec)
})

test('no spec of the style and Help sites waits for a live site: each takes `test` from guard.ts', () => {
  const dir = new URL('e2e/styles-site/', repo)
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.spec.ts'))) {
    const text = readFileSync(new URL(name, dir), 'utf8')
    const taken = (from) =>
      [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']*)'/g)].some(
        ([, names, source]) => source === from && /(?:^|,)\s*test\b/.test(names),
      )
    assert.ok(!taken('@playwright/test') && taken('./guard'), name)
  }
})

test('every spec that mocks the AI provider blocks the service worker', () => {
  // WebKit routes no request of a page the app's service worker controls through page.route,
  // so a mocked provider request would go to the real provider (docs/testing/e2e.md)
  const dir = new URL('e2e/web/', repo)
  const mocking = readdirSync(dir).filter(
    (name) =>
      name.endsWith('.spec.ts') &&
      /configureProvider|mockMessages|passConnectionTest|\.route\(\s*['"`]https:\/\/api\./.test(
        readFileSync(new URL(name, dir), 'utf8'),
      ),
  )
  assert.ok(mocking.length > 0)
  const open = mocking.filter(
    (spec) => !/serviceWorkers: 'block'/.test(readFileSync(new URL(spec, dir), 'utf8')),
  )
  assert.deepEqual(open, [])
})

test('a push run leaves out the picture, server, baseline and slow specs, the full run the server, baseline and load-sensitive specs', () => {
  assert.deepEqual(ignoredSpecs('push'), [
    ...globs([...NEEDS_PICTURES, ...NEEDS_SERVERS, ...NEEDS_BASELINES, ...SLOW, ...MANUAL]),
    ...NIGHTLY,
  ])
  assert.deepEqual(
    ignoredSpecs('full'),
    globs([...NEEDS_SERVERS, ...NEEDS_BASELINES, ...LOAD_SENSITIVE, ...MANUAL]),
  )
  // local runs and the full tier's own jobs, which name their spec files
  assert.deepEqual(ignoredSpecs(undefined), [])
  assert.deepEqual(ignoredSpecs(''), [])
  assert.throws(() => ignoredSpecs('nightly'), /GLADOFFICE_E2E_SET is push or full, not nightly/)
  assert.throws(() => ignoredSpecs('constructor'), /not constructor/)
})

test('the UI-consistency spec stays in the push set', () => {
  for (const list of [NEEDS_PICTURES, NEEDS_SERVERS, NEEDS_BASELINES, SLOW, LOAD_SENSITIVE])
    assert.ok(!list.includes('ui-consistency.spec.ts'))
  assert.ok(!ignoredSpecs('push').includes('**/ui-consistency.spec.ts'))
})

test('the slow list names each spec once and none the other lists name', () => {
  assert.equal(new Set(SLOW).size, SLOW.length)
  for (const spec of SLOW)
    assert.ok(![...NEEDS_PICTURES, ...NEEDS_SERVERS, ...NEEDS_BASELINES].includes(spec), spec)
})

test('the quarantine holds at most five live entries, each a test of a spec, kept seven days', () => {
  assert.ok(QUARANTINED.length <= MAX_QUARANTINED, `more than ${MAX_QUARANTINED} quarantined`)
  const today = new Date().toISOString().slice(0, 10)
  const day = 86_400_000
  for (const entry of QUARANTINED) {
    const name = `${entry.spec}: ${entry.title}`
    for (const key of ['spec', 'title', 'reason', 'date', 'owner', 'expires'])
      assert.ok(entry[key], `${name} has no ${key}`)
    const spec = new URL(`e2e/web/${entry.spec}`, repo)
    assert.ok(existsSync(spec), `${name}: no such spec`)
    assert.ok(readFileSync(spec, 'utf8').includes(entry.title), `${name}: no such test`)
    assert.equal(
      Date.parse(entry.expires) - Date.parse(entry.date),
      7 * day,
      `${name}: date + 7 days`,
    )
    assert.ok(entry.expires >= today, `${name} expired on ${entry.expires}`)
  }
})

test('the push shards skip the quarantined tests and one job runs only them, allowed to fail', () => {
  const sample = [
    { spec: 'a.spec.ts', title: 'a (b) c?', reason: 'r', date: '', owner: '', expires: '' },
  ]
  const grep = quarantineGrep(sample)
  for (const name of [
    'chromium a.spec.ts a (b) c?',
    'chromium a.spec.ts phone a (b) c?',
    'chromium a.spec.ts a (b) c? @slow',
  ])
    assert.ok(grep.test(name), name)
  // the same title in another spec, and a longer title in the same one, keep running
  for (const name of [
    'chromium b.spec.ts a (b) c?',
    'chromium ba.spec.ts a (b) c?',
    'chromium a.spec.ts a (b) c? twice',
  ])
    assert.ok(!grep.test(name), name)
  assert.equal(quarantineGrep([]), undefined)
  const quarantine = job(workflow('web.yml'), 'e2e-quarantine')
  assert.match(quarantine, /continue-on-error: true/)
  assert.match(quarantine, /GLADOFFICE_E2E_QUARANTINE: '1'/)
  assert.match(quarantine, /--pass-with-no-tests/)
  assert.match(job(workflow('web.yml'), 'report'), /needs: \[e2e, e2e-quarantine\]/)
})

test('the push workflow runs set push on Chromium in as many shards as its matrix lists', () => {
  const web = workflow('web.yml')
  assert.match(web, /GLADOFFICE_E2E_SET: push/)
  assert.doesNotMatch(web, /GLADOFFICE_E2E_SET: full/)
  assert.doesNotMatch(web, /--project=(firefox|webkit)|schedule:/)
  const shards = Number(web.match(/^ {2}SHARDS: (\d+)$/m)?.[1])
  assert.equal(shards, 16)
  assert.match(
    web,
    new RegExp(`shard: \\[${[...Array(shards).keys()].map((n) => n + 1).join(', ')}\\]`),
  )
  assert.match(web, /--shard=\$\{\{ matrix\.shard \}\}\/\$\{\{ env\.SHARDS \}\}/)
})

test('no test runs on a schedule: the release suites are started by hand and share one reusable workflow', () => {
  // the one scheduled workflow is the advisory scan, which only reports (docs/testing/ci.md,
  // Supply chain; tools/tests/release-web-workflow.test.mjs checks it)
  for (const name of readdirSync(new URL('.github/workflows/', repo)))
    if (name !== 'advisories.yml') assert.doesNotMatch(workflow(name), /^\s*schedule:|cron:/m, name)
  for (const [name, level] of [
    ['full.yml', 'full'],
    ['release-lite.yml', 'lite'],
    ['release-sites.yml', 'sites'],
  ]) {
    const text = workflow(name)
    assert.match(text, /^on:\s+workflow_dispatch:/m, name)
    assert.doesNotMatch(text, /^\s+(push|pull_request|release|workflow_run):/m, name)
    assert.match(text, /uses: \.\/\.github\/workflows\/release-suite\.yml/, name)
    assert.match(text, new RegExp(`level: ${level}$`, 'm'), name)
    // the suite's jobs live in release-suite.yml alone
    assert.doesNotMatch(text, /runs-on:/, name)
  }
  assert.match(suite(), /^on:\s+workflow_call:/m)
  // record-visual-baselines reaches the visual diff from both suites that run it
  for (const name of ['full.yml', 'release-lite.yml'])
    assert.match(
      workflow(name),
      /record-visual-baselines: \$\{\{ inputs\.record-visual-baselines \}\}/,
    )
})

test('the full suite runs set full in its shards and every server spec in the harness job', () => {
  const full = suite()
  assert.equal(full.match(/GLADOFFICE_E2E_SET: full/g)?.length, 2)
  // every shard of its total has a job; tools/ci/e2e-shard.mjs deals the spec files out by their
  // measured times (that no file is lost: tools/ci/tests/test-shard.test.mjs), and a step whose
  // list fails stops there (bash -e), so Playwright never runs without one
  const upTo = (count) => `[${[...Array(count).keys()].map((n) => n + 1).join(', ')}]`
  const linux = job(full, 'linux')
  assert.ok(linux.includes(`shard: ${upTo(10)}\n`))
  for (const [browser, count] of Object.entries({ chromium: 6, firefox: 8, webkit: 10 })) {
    assert.ok(linux.includes(`- { browser: ${browser}, shards: ${count} }\n`), browser)
    assert.deepEqual(
      [...linux.matchAll(new RegExp(`- \\{ browser: ${browser}, shard: (\\d+) \\}`, 'g'))].map(
        (m) => +m[1],
      ),
      [7, 8, 9, 10].filter((n) => n > count),
    )
  }
  assert.match(full, /^ {2}OS_SHARDS: 8$/m)
  for (const name of ['macos-shards', 'windows-shards'])
    assert.ok(job(full, name).includes(`shard: ${upTo(8)}\n`), name)
  assert.doesNotMatch(full, /--shard=/)
  const flat = full.replace(/\s*\\\n\s*/g, ' ')
  for (const list of [
    'linux ${{ matrix.browser }} ${{ matrix.shard }}/${{ matrix.shards }})\n',
    '${{ matrix.target.name }} ${{ matrix.target.browser }} ${{ matrix.shard }}/${{ env.OS_SHARDS }})\n',
  ])
    assert.ok(flat.includes(`specs=$(node tools/ci/e2e-shard.mjs ${list}`), list)
  assert.equal(flat.match(/playwright test [^\n]* \$specs --reporter=list,blob/g)?.length, 2)
  // the report job puts the shards' files in one folder, so each has a name of its own
  assert.equal(
    flat.match(/BLOB_OUTPUT_NAME: .*browser \}\}-\$\{\{ matrix\.shard \}\}\.zip/g)?.length,
    2,
  )
  const harness = job(full, 'render-harness')
  assert.match(harness, /GLADOFFICE_RENDER_URL: http:\/\/127\.0\.0\.1:4400\//)
  for (const spec of NEEDS_SERVERS) assert.match(harness, new RegExp(`e2e/web/${spec}`))
  // the picture and slow specs run in the full shards (not left out by set full), but for
  // the load-sensitive ones, which run alone in their own job
  for (const spec of [...NEEDS_PICTURES, ...SLOW].filter((spec) => !LOAD_SENSITIVE.includes(spec)))
    assert.ok(!ignoredSpecs('full').includes(`**/${spec}`), spec)
  // the visual-diff harness has its own job, against baselines the suites keep
  const visual = job(full, 'visual-diff')
  for (const spec of NEEDS_BASELINES) assert.match(visual, new RegExp(`e2e/web/${spec}`))
  assert.match(visual, /GLADOFFICE_VISUAL_BASELINES:/)
  // missing baselines fail the job: only a run asked to record writes any, and they are kept
  // as an artifact, since a cache can be evicted between two suites
  assert.match(visual, /last-artifact\.sh visual-baselines "\$GITHUB_SHA"\)"\n/)
  assert.doesNotMatch(visual, /actions\/cache|-d visual-baselines/)
  assert.match(visual, /if \[ -z "\$run" \]; then\s+echo "::error::[^\n]+\s+exit 1/)
  assert.match(visual, /update=none\s+if \[ "\$RECORD" = "true" \]; then update=all; fi/)
  assert.match(visual, /name: visual-baselines\s+path: visual-baselines\s+retention-days: 90/)
  // a called workflow's job gets no more than its caller grants, even where it is skipped
  for (const name of ['full.yml', 'release-lite.yml', 'release-sites.yml'])
    assert.match(workflow(name), /actions: write/, name)
})

test('the visual baselines come from the newest run whose commit is in the history of the tested one', (t) => {
  if (process.platform === 'win32') return t.skip('the job runs on Linux')
  const script = fileURLToPath(new URL('tools/ci/last-artifact.sh', repo))
  assert.match(readFileSync(script, 'utf8'), /head_repository_id == \.workflow_run\.repository_id/)
  const dir = mkdtempSync(join(tmpdir(), 'last-artifact-'))
  try {
    // the runs, newest first, then what the compare API answers for each commit
    const stub = `#!/bin/sh
case "$2" in
  *artifacts*) printf '4 dropped d4\\n3 rewritten c3\\n2 old b2\\n1 older a1\\n' ;;
  *d4...*) echo diverged ;;
  *c3...*) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
  *b2...head) echo ahead ;;
  *b2...b2) echo identical ;;
  *b2...down) echo 'HTTP 502' >&2; exit 1 ;;
  *) echo behind ;;
esac
`
    writeFileSync(join(dir, 'gh'), stub, { mode: 0o755 })
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r' }
    const last = (...args) => spawnSync('bash', [script, 'x', ...args], { env, encoding: 'utf8' })
    for (const commit of ['head', 'b2']) {
      const { stdout, stderr } = last(commit)
      assert.equal(stdout, '2\n')
      assert.match(
        stderr,
        /Skipped x of run 4, branch dropped.*\nSkipped x of run 3.*\nx of run 2, /,
      )
    }
    const none = last('other')
    assert.deepEqual([none.status, none.stdout], [0, ''])
    assert.equal(none.stderr.match(/^Skipped/gm)?.length, 4)
    assert.equal(last('down').status, 1, 'an API error is no answer')
    // the style renders: the newest, whatever its commit
    assert.equal(last().stdout, '4\n')
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('the full set leaves out the load-sensitive specs, and a serial job runs each alone after the shards', () => {
  assert.ok(LOAD_SENSITIVE.length > 0)
  assert.equal(new Set(LOAD_SENSITIVE).size, LOAD_SENSITIVE.length)
  assert.ok(LOAD_SENSITIVE.includes('sheets-large-csv.spec.ts'))
  for (const spec of LOAD_SENSITIVE) {
    assert.ok(ignoredSpecs('full').includes(`**/${spec}`), spec)
    // the push tier keeps leaving them out as slow specs, no more and no less
    assert.ok(SLOW.includes(spec), spec)
    assert.ok(!NEEDS_SERVERS.includes(spec) && !NEEDS_BASELINES.includes(spec), spec)
  }
  assert.equal(new Set(ignoredSpecs('push')).size, ignoredSpecs('push').length)
  const serial = job(suite(), 'load-sensitive')
  // after the parallel shards, even when one failed
  assert.match(serial, /^ {4}needs: \[linux, macos-shards, windows-shards\]$/m)
  assert.match(serial, /^ {4}if: \$\{\{ !cancelled\(\) && inputs\.level != 'sites' && /m)
  // full, with its macOS half: every system and browser the shards cover, each in its own job
  const [macos, full] = levelMatrix(serial)
  assert.deepEqual(
    [...full.slice(0, 3), ...macos, ...full.slice(3)].map((t) => `${t.os} ${t.browser}`),
    [
      ...['ubuntu-latest', 'macos-latest'].flatMap((os) =>
        ['chromium', 'firefox', 'webkit'].map((browser) => `${os} ${browser}`),
      ),
      'windows-latest chromium',
      'windows-latest firefox',
    ],
  )
  // without a set, one worker, no shard, the named spec files only
  assert.doesNotMatch(serial, /GLADOFFICE_E2E_SET|--shard/)
  for (const spec of LOAD_SENSITIVE) assert.match(serial, new RegExp(`e2e/web/${spec}`))
  const csv =
    serial
      .split('      - name: Sheets 40 MB CSV round trip (serial)\n')[1]
      ?.split(/^ {6}- name:/m)[0] ?? ''
  assert.match(csv, /--project=\$\{\{ matrix\.target\.browser \}\}/)
  assert.match(csv, /--workers=1/)
  assert.deepEqual(csv.match(/e2e\/web\/[^\s]+\.spec\.ts/g), ['e2e/web/sheets-large-csv.spec.ts'])
  assert.doesNotMatch(csv, /vite preview/)
})

test('no suite runs WebKit on Windows, where Safari does not exist', () => {
  assert.doesNotMatch(suite(), /"name": "windows", "browser": "webkit"/)
})

test('the lite suite runs Linux on three browsers, WebKit on macOS and Chromium on Windows, and the load-sensitive specs on Linux only', () => {
  const text = suite()
  assert.match(job(text, 'linux'), /browser: \[chromium, firefox, webkit\]/)
  for (const [name, browsers, lite] of [
    ['macos', ['chromium', 'firefox', 'webkit'], 'webkit'],
    ['windows', ['chromium', 'firefox'], 'chromium'],
  ]) {
    const [fullOs, liteOs] = levelMatrix(job(text, `${name}-shards`).split('steps:')[0])
    assert.deepEqual(
      fullOs.map((t) => `${t.os} ${t.name} ${t.browser}`),
      browsers.map((browser) => `${name}-latest ${name} ${browser}`),
    )
    assert.deepEqual(liteOs, [{ os: `${name}-latest`, name, browser: lite }])
  }
  const [, , liteSerial] = levelMatrix(job(text, 'load-sensitive'))
  assert.deepEqual(
    liteSerial.map((t) => `${t.name} ${t.browser}`),
    ['linux chromium', 'linux firefox', 'linux webkit'],
  )
  // the condition picks the first list for full only
  assert.match(job(text, 'macos-shards'), /fromJSON\(inputs\.level == 'macos-full' && '\[/)
  assert.match(job(text, 'windows-shards'), /fromJSON\(inputs\.level == 'full' && '\[/)
  assert.match(
    job(text, 'load-sensitive'),
    /fromJSON\(inputs\.level == 'macos-full' && '\[[^']*\]' \|\| inputs\.level == 'full' && '\[/,
  )
})

test('macOS never holds up a release: its jobs run in a run of their own, which the suite starts and does not wait for', () => {
  const text = suite()
  // no job of the suites themselves needs a Mac
  for (const name of ['macos-shards', 'os-build-macos'])
    assert.match(job(text, name), /^ {4}if: .*startsWith\(inputs\.level, 'macos-'\)/m, name)
  const [mac, ...others] = levelMatrix(job(text, 'load-sensitive'))
  assert.ok(mac.every((t) => t.name === 'macos'))
  assert.ok(others.flat().every((t) => t.name !== 'macos'))
  assert.match(job(text, 'report'), /'macos-'\) && '\["macos"\]' \|\| '\["linux", "windows"\]'/)
  // starting it is one call that cannot fail the suite, with the suite's own build and commit
  const start = job(text, 'start-macos')
  assert.match(start, /if run=\$\(gh workflow run release-macos\.yml --ref "\$GITHUB_REF"/)
  assert.match(start, /-f build-run="\$GITHUB_RUN_ID" -f commit="\$GITHUB_SHA"/)
  assert.match(start, /else\s+echo "::warning::macOS was not started/)
  assert.equal(text.match(/actions: write/g)?.length, 1)
  const macos = workflow('release-macos.yml')
  assert.match(macos, /^on:\s+workflow_dispatch:/m)
  assert.match(macos, /level: macos-\$\{\{ inputs\.level \}\}$/m)
  // a job without a Mac hides even a red one from failure(): the issue's job always runs there
  // and reads the jobs
  assert.match(
    job(text, 'notify'),
    /failure\(\) \|\| \(!cancelled\(\) && startsWith\(inputs\.level, 'macos-'\)\)/,
  )
  assert.match(
    job(text, 'notify'),
    /if \[ -z "\$jobs" \]; then echo "Every job passed"; exit 0; fi/,
  )
})

test('the suite never asks GitHub for more than three macOS runners at once', () => {
  const text = suite()
  // the shards three at a time; every other macOS job after them, and after each other
  assert.match(job(text, 'macos-shards'), /^ {6}max-parallel: 3$/m)
  assert.match(job(text, 'load-sensitive'), /^ {4}needs: \[.*macos-shards.*\]$/m)
  assert.match(job(text, 'os-build-macos'), /^ {4}needs: \[macos-shards, load-sensitive\]$/m)
  const names = [...text.split(/^jobs:$/m)[1].matchAll(/^ {2}([a-z0-9-]+):\s*$/gm)].map((m) => m[1])
  assert.deepEqual(
    names.filter((name) => job(text, name).includes('macos-latest')),
    ['macos-shards', 'load-sensitive', 'os-build-macos'],
  )
})

test('Firefox on a Linux runner gets a silent sound output, since it never starts audio without one', () => {
  const setup = readFileSync(new URL('.github/actions/web-setup/action.yml', repo), 'utf8')
  const step = setup.split(/^ {4}- name: /m).find((s) => /module-null-sink/.test(s)) ?? ''
  assert.match(step, /if: runner\.os == 'Linux' && contains\(inputs\.browsers, 'firefox'\)/)
  assert.match(step, /apt-get install[^\n]* pulseaudio/)
  // the Playwright step's apt-get update comes first
  assert.ok(setup.indexOf('playwright install --with-deps') < setup.indexOf(step))
  // every Linux Firefox run sets up through web-setup with Firefox in its browsers
  const text = suite()
  for (const name of ['linux', 'load-sensitive'])
    assert.match(job(text, name), /browsers: \$\{\{ matrix\.(browser|target\.browser) \}\}/, name)
})

test('Firefox on a Windows runner gets a virtual sound device, as those runners have none', () => {
  const setup = readFileSync(new URL('.github/actions/web-setup/action.yml', repo), 'utf8')
  const step = setup.split(/^ {4}- name: /m).find((s) => /sound-ci-helpers/.test(s)) ?? ''
  assert.match(step, /if: runner\.os == 'Windows' && contains\(inputs\.browsers, 'firefox'\)/)
  assert.match(step, /uses: LABSN\/sound-ci-helpers@[0-9a-f]{40}\b/)
  // a driver that does not install fails the sound tests, not the whole shard
  assert.match(step, /continue-on-error: true/)
})

test('only the full suite runs the UI sweep, the app Lighthouse and the axe-core scan; the sites run in every level, and the sites level runs nothing else', () => {
  const text = suite()
  const jobs = [...text.split(/^jobs:$/m)[1].matchAll(/^ {2}([a-z0-9-]+):\s*$/gm)].map((m) => m[1])
  for (const name of ['ui-sweep', 'lighthouse', 'a11y'])
    assert.match(job(text, name), /^ {4}if: inputs\.level == 'full'$/m, name)
  // the macOS half apart, which is no level a person starts
  assert.match(job(text, 'sites'), /^ {4}if: \$\{\{ !startsWith\(inputs\.level, 'macos-'\) \}\}$/m)
  // every other job is off for the sites level, by its own condition or through build
  for (const name of jobs.filter((n) => !['sites', 'notify'].includes(n))) {
    const body = job(text, name)
    assert.ok(
      /inputs\.level (!= 'sites'|== 'full')|\bstartsWith\(inputs\.level, 'macos-'\)/.test(
        body.split('runs-on:')[0],
      ) || /^ {4}needs: build$/m.test(body),
      name,
    )
  }
  // the sites job builds and tests the sites, Lighthouse on their pages but in lite
  const sites = job(text, 'sites')
  assert.match(sites, /bun run build:styles-site/)
  assert.match(sites, /build-help\.mjs --local-assets/)
  assert.match(sites, /build-docs\.mjs/)
  assert.match(sites, /-c e2e\/styles-site\/playwright\.config\.ts/)
  assert.match(sites, /-c e2e\/styles-site\/help\.config\.ts/)
  // the three builds come before every test, and a red test stops none of the later ones
  const steps = sites.split(/^ {6}- name: /m)
  const at = (text) => steps.findIndex((step) => step.includes(text))
  const built = at('scripts/build-docs.mjs')
  assert.match(steps[built], /^ {8}id: built$/m)
  for (const text of ['build:styles-site', 'build-help.mjs']) assert.ok(at(text) < built, text)
  for (const [text, level] of [
    ['tests/build.test.ts', ''],
    ['playwright test -c e2e/styles-site/playwright.config.ts', ''],
    ['playwright test -c e2e/styles-site/help.config.ts', ''],
    ['check:a11y-sites', " && inputs.level != 'lite'"],
    ['lighthouse-pages.mjs', " && inputs.level != 'lite'"],
  ]) {
    const step = steps[at(text)] ?? ''
    assert.ok(at(text) > built, text)
    assert.ok(
      step.includes(`if: \${{ !cancelled() && steps.built.outcome == 'success'${level} }}`),
      text,
    )
  }
  assert.equal(sites.match(/lighthouse-pages\.mjs .*--runs 3/g)?.length, 2)
})

test('the full suite holds Lighthouse to 95 on every page in four categories over three runs, and runs the axe-core scan when the commit has it', () => {
  const lighthouse = job(suite(), 'lighthouse')
  assert.match(
    lighthouse,
    /node tools\/lighthouse-pages\.mjs http:\/\/127\.0\.0\.1:4174 --runs 3 --out lighthouse/,
  )
  assert.doesNotMatch(lighthouse, /--only|--presets/)
  assert.match(lighthouse, /check-web-performance\.mjs/)
  // Alpha: performance is report-only in the app's and the sites' Lighthouse (owner,
  // 2026-11-22); Beta removes the flag to restore the performance gate
  assert.match(lighthouse, /--perf-report-only/)
  const sites = job(suite(), 'sites')
  assert.equal(sites.match(/lighthouse-pages\.mjs[^\n]*--perf-report-only/g)?.length, 5)
  assert.equal(sites.match(/lighthouse-pages\.mjs/g)?.length, 5)
  // axe-core, the keyboard and 320 px on every site: the small pages where the app's build is
  assert.match(
    sites,
    /check:a11y-sites --project=styles --project=help --project=docs\n\s+--global-timeout/,
  )
  assert.match(lighthouse, /exit "\$status"/)
  const a11y = job(suite(), 'a11y')
  assert.match(a11y, /scripts\['check:a11y'\]/)
  assert.match(a11y, /::warning::.*axe-core scan was skipped/)
  assert.match(a11y, /bun run check:a11y \|\|/)
  assert.match(a11y, /bun run check:a11y-sites --project=small/)
  assert.match(a11y, /GLADOFFICE_A11Y_REPORT:/)
})

test('the full suite runs the UI sweep against the served build and keeps its report', () => {
  const sweep = job(suite(), 'ui-sweep')
  assert.match(sweep, /bun run sweep:ui/)
  assert.match(sweep, /GLADOFFICE_SWEEP_OUT: ui-sweep/)
  assert.match(sweep, /GLADOFFICE_TEST_URL: http:\/\/127\.0\.0\.1:4174/)
  assert.match(sweep, /vite preview --config apps\/web\/vite\.config\.ts --port 4174/)
  assert.match(sweep, /path: ui-sweep/)
})

test('a failed release suite opens or updates one issue per level, and only that job may write issues', () => {
  const full = suite()
  assert.match(full, /^permissions:\s+contents: read\s*$/m)
  assert.equal(full.match(/issues: write/g)?.length, 1)
  // each caller grants it once, for the suite's notify job
  for (const name of ['full.yml', 'release-lite.yml', 'release-sites.yml', 'release-macos.yml'])
    assert.equal(workflow(name).match(/issues: write/g)?.length, 1, name)
  const notify = job(full, 'notify')
  // with the failed tests by name, from the reports
  assert.match(job(full, 'report'), /node tools\/ci\/failed-tests\.mjs report\.json/)
  assert.match(notify, /pattern: failed-tests-\*/)
  assert.match(notify, /TITLE: Release suite \(\$\{\{ inputs\.level \}\}\) failing/)
  assert.match(notify, /issues: write/)
  assert.match(notify, /if: \$\{\{ failure\(\) /)
  assert.match(notify, /gh issue list --label "\$LABEL" --state open/)
  assert.match(notify, /gh issue comment/)
  assert.match(notify, /gh issue create --title "\$TITLE" --label "\$LABEL"/)
  // it waits for every other job
  const others = [...full.split(/^jobs:$/m)[1].matchAll(/^ {2}([a-z0-9-]+):\s*$/gm)]
    .map((m) => m[1])
    .filter((name) => name !== 'notify')
  for (const name of others) assert.match(notify.split('runs-on:')[0], new RegExp(`\\b${name}\\b`))
})

test('no work runs twice across the push tier, and nothing slow is left in it', () => {
  const ci = workflow('ci.yml')
  const web = workflow('web.yml')
  for (const text of [ci, web]) {
    assert.match(text, /pull_request:\s+branches: \[main\]/)
    assert.doesNotMatch(text, /schedule:|tauri build|macos-|windows-|lighthouse/)
  }
  // the unit tests and typecheck each once (test:all and typecheck:all include cutout);
  // test:all in shards that split its commands (tools/ci/test-shard.mjs)
  const all = ci + web
  assert.equal(all.match(/bun run test:all/g)?.length ?? 0, 0)
  assert.equal(all.match(/node tools\/ci\/test-shard\.mjs/g)?.length, 1)
  assert.equal(all.match(/test:web:unit/g)?.length ?? 0, 0)
  assert.equal(all.match(/bun run typecheck:all/g)?.length, 1)
  assert.doesNotMatch(all, /--filter @gladoffice\/cutout/)
  assert.equal(all.match(/--filter @gladoffice\/sheets fixtures/g)?.length ?? 0, 0)
  assert.equal(all.match(/cargo test --locked --manifest-path tools\/mp3-wasm/g)?.length, 1)
  assert.match(ci, /- name: Test Music MP3 wrapper\s+if: matrix\.shard == 1/)
  assert.match(ci, /- name: Sheets compatibility gate\s+if: matrix\.shard == 1/)
  assert.equal(all.match(/bun run build:web/g)?.length, 1)
  assert.equal(suite().match(/cross-platform|e2e-nightly/g), null)
  assert.ok(!existsSync(new URL('.github/workflows/cross-platform.yml', repo)))
  assert.ok(!existsSync(new URL('.github/workflows/e2e-nightly.yml', repo)))
})

test("a pull request of Dependabot's runs the checks its change needs, never the browser suite", () => {
  const ci = workflow('ci.yml')
  const notItself = "if: github.event.pull_request.user.login != 'dependabot[bot]'\n"
  // every other job of web.yml comes after the build
  assert.ok(job(workflow('web.yml'), 'build').includes(notItself))
  for (const name of ['e2e', 'e2e-quarantine'])
    assert.match(job(workflow('web.yml'), name), /^ {4}needs: build$/m, name)
  assert.ok(job(ci, 'typecheck').includes(notItself))
  assert.match(
    job(ci, 'cli-native'),
    /user\.login != 'dependabot\[bot\]'\s+\|\| startsWith\(github\.head_ref, 'dependabot\/cargo\/'\)/,
  )
  const unit = job(ci, 'test')
  assert.match(
    unit,
    /user\.login == 'dependabot\[bot\]'\s+&& '\["affected"\]' \|\| '\[1, 2, 3, 4\]'\)/,
  )
  assert.match(
    unit,
    /if: matrix\.shard == 'affected'\n\s+run: bun run test:affected -- --run --base HEAD\^1\n/,
  )
  assert.doesNotMatch(job(ci, 'checks'), /dependabot/)
})

test('*.nightly.spec.ts files run in the release suites only, never on push', () => {
  assert.deepEqual(NIGHTLY, ['**/*.nightly.spec.ts'])
  assert.ok(ignoredSpecs('push').includes('**/*.nightly.spec.ts'))
  assert.ok(!ignoredSpecs('full').some((glob) => glob.includes('nightly')))
  // Playwright's own matching: every nightly spec matches the push glob, no other spec does
  const specs = globSync('e2e/web/**/*.spec.ts', { cwd: fileURLToPath(repo) })
  const nightly = globSync('e2e/web/**/*.nightly.spec.ts', { cwd: fileURLToPath(repo) })
  assert.ok(nightly.length > 0)
  for (const spec of specs)
    assert.equal(
      spec.endsWith('.nightly.spec.ts'),
      nightly.includes(spec),
      `${spec} is in the push set only if it is not a nightly spec`,
    )
})

test('the push tier checks the feature coverage map', () => {
  const checks = job(workflow('ci.yml'), 'checks')
  assert.match(checks, /^\s+run: bun run check:coverage-map$/m)
})

test('the changed-file checks compare a push with the last green push, never with the previous one', () => {
  const ci = workflow('ci.yml')
  assert.doesNotMatch(ci, /github\.event\.before/)
  for (const name of ['checks', 'test']) {
    assert.match(job(ci, name), /BASE=\$\(tools\/ci\/last-green-push\.sh\)/, name)
    assert.match(job(ci, name), /^ {6}actions: read$/m, name)
  }
  const script = readFileSync(new URL('tools/ci/last-green-push.sh', repo), 'utf8')
  assert.match(script, /ci\.yml\/runs\?event=push&branch=main&status=success/)
})

test('with no green push before this commit the changed-file checks warn and compare with HEAD^1', (t) => {
  const bin = mkdtempSync(join(tmpdir(), 'last-green-'))
  t.after(() => rmSync(bin, { recursive: true, force: true }))
  // GitHub's answers: the newest green push, then its merge base with HEAD
  writeFileSync(
    join(bin, 'gh'),
    '#!/bin/sh\ncase "$2" in\n*/runs*) echo "$GREEN" ;;\n*) echo "$MERGE_BASE"; [ -z "$FAILS" ] ;;\nesac\n',
    { mode: 0o755 },
  )
  const rev = (name) =>
    // a shallow checkout has no HEAD^1: empty then, as in the script
    spawnSync('git', ['rev-parse', '-q', '--verify', name], {
      cwd: repo,
      encoding: 'utf8',
    }).stdout.trim()
  const [head, parent, green] = [rev('HEAD'), rev('HEAD^1'), 'a'.repeat(40)]
  const run = (env) =>
    spawnSync('bash', ['tools/ci/last-green-push.sh'], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', ...env },
    })
  const found = run({ GREEN: green, MERGE_BASE: green })
  assert.deepEqual([found.stdout, found.stderr], [`${green}\n`, ''])
  for (const env of [
    { GREEN: '' },
    { GREEN: green, MERGE_BASE: 'gh: Not Found (HTTP 404)', FAILS: '1' },
    { GREEN: green, MERGE_BASE: head },
  ]) {
    const { stdout, stderr } = run(env)
    assert.equal(stdout, `${parent}\n`)
    assert.match(stderr, /^::warning::/)
  }
  const fork = { GREEN: green, MERGE_BASE: 'b'.repeat(40) }
  assert.equal(
    run({ ...fork, GITHUB_EVENT_NAME: 'workflow_dispatch' }).stdout,
    `${fork.MERGE_BASE}\n`,
  )
  const rewritten = run({ ...fork, GITHUB_EVENT_NAME: 'push' })
  assert.equal(rewritten.stdout, `${parent}\n`)
  assert.match(rewritten.stderr, /^::warning::/)
  // any other API error fails the step
  assert.equal(run({ GREEN: green, MERGE_BASE: 'gh: HTTP 502', FAILS: '1' }).status, 1)
})

test('the picture-site mode serves every picture site up to the one new pictures go to', () => {
  const mode = suite().split('- mode: picture-site')[1]?.split('- mode:')[0] ?? ''
  const sites = NEW_PICTURE_SITE + 1
  for (const name of ['GLADOFFICE_IMAGES_URL', 'GLADOFFICE_TEST_IMAGES_URL']) {
    const urls = new RegExp(`${name}=(\\S+)`).exec(mode)?.[1].split(',') ?? []
    assert.equal(urls.length, sites, name)
  }
  for (let n = 0; n < sites; n++)
    assert.match(
      mode,
      new RegExp(`serve-static\\.mjs dist-img${n || ''} \\d`),
      `dist-img${n || ''}`,
    )
})

test('the font-site mode serves every font site up to the one new families go to', () => {
  const mode = suite().split('- mode: font-site')[1]?.split('\n    steps:')[0] ?? ''
  const sites = NEW_FONT_SITE + 1
  const urls = /GLADOFFICE_FONTS_URL=(\S+)/.exec(mode)?.[1].split(',') ?? []
  assert.equal(urls.length, sites)
  for (let n = 0; n < sites; n++) {
    const port = new URL(urls[n]).port
    assert.match(mode, new RegExp(`serve-static\\.mjs dist-font${n || ''} ${port}\\b`), `font${n}`)
    assert.match(mode, new RegExp(`waits: [^\\n]*${urls[n].replaceAll('.', '\\.')}`), `font${n}`)
  }
})

const action = (name) => readFileSync(new URL(`.github/actions/${name}/action.yml`, repo), 'utf8')

test('the unit tests and the Linux shards have the programs their tests skip without, and a missing one fails the job', () => {
  for (const [text, run] of [
    [job(workflow('ci.yml'), 'test'), 'tools/ci/test-shard.mjs'],
    [job(suite(), 'linux'), 'playwright test'],
  ]) {
    const at = text.indexOf('uses: ./.github/actions/test-tools\n')
    assert.ok(at > 0 && at < text.indexOf(run), run)
  }
  const tools = action('test-tools')
  assert.match(tools, /apt-get install [^\n]*libxml2-utils poppler-utils ffmpeg$/m)
  assert.match(
    tools,
    /set -euo pipefail[\s\S]*for tool in xmllint pdftotext pdftoppm ffmpeg ffprobe; do command -v "\$tool"; done/,
  )
})

/** the paths the upload of `artifact` in a workflow or an action lists */
const uploadPaths = (text, artifact) =>
  (text.split(new RegExp(`name: ${artifact}\n +path: \\|`))[1] ?? '')
    .split('include-hidden-files')[0]
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

test("the full build carries every file the shards' specs read from disk: the push build's, and the template pictures the picture specs open", () => {
  assert.match(job(suite(), 'build'), /uses: \.\/\.github\/actions\/web-build$/m)
  const full = uploadPaths(action('web-build'), 'web-dist-full')
  const push = uploadPaths(workflow('web.yml'), 'web-dist')
  assert.ok(push.length > 0)
  for (const path of push) assert.ok(full.includes(path), path)
  // the shards fetch no packs: the files the NEEDS_PICTURES specs read beside the build, not
  // the 7 GB pack (the build's own copy is in dist/)
  for (const spec of NEEDS_PICTURES) {
    const text = readFileSync(new URL(`e2e/web/${spec}`, repo), 'utf8')
    for (const [path] of text.matchAll(/packages\/templates\/assets\/img\/[\w./-]+/g))
      assert.ok(full.includes(path), `${spec}: ${path}`)
  }
  // template-site.spec.ts lists the style pictures' thumbnails
  assert.ok(full.includes('packages/templates/assets/img/thumb'))
  // video-map.spec.ts skips without the geo pack, which both builds ship
  assert.ok(push.includes('packages/geo/files'))
})

test('the push build fetches every pack group a build refuses to go without, but the template pictures', () => {
  const packs = /build: 'true'\n\s+packs: (\S+)/.exec(job(workflow('web.yml'), 'build'))[1]
  const fetched = packs.split(',')
  for (const group of GROUP_NAMES)
    if (group !== 'img' && !OPTIONAL_GROUPS.includes(group))
      assert.ok(fetched.includes(group), `web.yml's build fetches ${group}`)
})

test('every job that takes the full build checks that all of it arrived', () => {
  const text = suite()
  // the action alone downloads it: again when files are missing, and it fails when they still are
  assert.doesNotMatch(text, /download-artifact@[^\n]*\n\s+with:\n\s+name: web-dist-full/)
  for (const name of ['linux', 'macos-shards', 'load-sensitive', 'render-harness', 'visual-diff'])
    assert.match(job(text, name), /uses: \.\/\.github\/actions\/web-dist$|^ +- \*the-build$/m, name)
  // the macOS half takes the build of the suite that started it
  assert.match(
    job(text, 'macos-shards'),
    /web-dist\n +with:\n +run-id: \$\{\{ inputs\.build-run \}\}/,
  )
  const listed = uploadPaths(action('web-build'), 'web-dist-full')
  for (const path of [LIST, ...FOLDERS]) assert.ok(listed.includes(path), path)
  const root = mkdtempSync(join(tmpdir(), 'web-dist-'))
  try {
    for (const folder of FOLDERS) {
      mkdirSync(join(root, folder, 'deep'), { recursive: true })
      writeFileSync(join(root, folder, 'deep', '.file'), '')
    }
    // as the workflow runs it, in the checkout's root
    const script = fileURLToPath(new URL('tools/ci/web-dist-files.mjs', repo))
    const run = (command) =>
      spawnSync(process.execPath, [script, command], { cwd: root, encoding: 'utf8' })
    assert.equal(run('check').status, 1, 'no list')
    assert.equal(run('write').status, 0)
    assert.deepEqual(
      readFileSync(join(root, LIST), 'utf8').split('\n'),
      FOLDERS.map((folder) => `${folder}/deep/.file`),
    )
    assert.equal(run('check').status, 0)
    rmSync(join(root, 'dist-usercontent'), { recursive: true })
    const short = run('check')
    assert.equal(short.status, 1)
    assert.match(short.stdout, /1 file\(s\)[^\n]*dist-usercontent\/deep\/\.file/)
  } finally {
    rmSync(root, { recursive: true })
  }
})

test("the sites job keeps the style site's renders between runs as an artifact, apart from the deploy's", () => {
  const sites = job(suite(), 'sites')
  // the renders read the template pictures; the docs build runs the CLI, which needs the WASM
  assert.match(sites, /build: 'true'\n\s+packs: all\n/)
  // it starts from the last suite's renders, from any branch, else the deploy's cache; it saves
  // an artifact, which no eviction takes and the deploy never reads, so a suite run never hands
  // a deploy its renders
  assert.match(sites, /last-artifact\.sh suite-styles-renders\)"\n/)
  assert.match(
    sites,
    /if: steps\.renders\.outputs\.found != 'true'\n\s+uses: actions\/cache\/restore@[^\n]*\n\s+with:\n\s+path: apps\/styles-site\/\.cache\n\s+key: styles-renders-none\n\s+restore-keys: styles-renders-\n/,
  )
  assert.doesNotMatch(sites, /actions\/cache\/save/)
  assert.doesNotMatch(workflow('release-web.yml'), /suite-styles-renders/)
  assert.match(
    workflow('release-web.yml'),
    /path: apps\/styles-site\/\.cache\n\s+key: styles-renders-\$\{\{ github\.run_id \}\}\n\s+restore-keys: styles-renders-\n/,
  )
  // saved even when a later step fails, so the next run renders only what changed
  assert.match(
    sites,
    /if: \$\{\{ !cancelled\(\) \}\}\n\s+uses: actions\/upload-artifact@[^\n]*\n\s+with:\n\s+name: suite-styles-renders\n/,
  )
  const kept = sites.indexOf('actions/upload-artifact')
  assert.ok(kept > sites.indexOf('build:styles-site'))
  assert.ok(kept < sites.indexOf('Style site round trips'))
})

test('every shared web build carries the content site and the CLI build inputs, and a server the tests wait for fails the step when it never answers', () => {
  // the preview refuses to start without dist-usercontent/_headers (apps/web/config/usercontent-site.ts)
  for (const [name, paths] of [
    ['web-dist', uploadPaths(workflow('web.yml'), 'web-dist')],
    ['web-dist-full', uploadPaths(action('web-build'), 'web-dist-full')],
  ])
    for (const path of [
      'dist-usercontent',
      // the specs that run the real CLI build its bundle from these (packages/cli/build.mjs)
      'packages/fonts/hosted/**/*.json',
      'packages/xlsx-wasm/generated',
      'packages/trace-wasm/generated',
      'packages/templates/src/search/lexicon.*.json',
      'apps/pdf/assets/fonts',
      // the pieces and templates the specs open from disk (the data is in packs)
      'packages/music-library/library/pieces/classical-pachelbel-canon.gladmusic',
      'packages/templates/templates/thessaloniki-shelter-friends-astra150.json',
      'packages/templates/templates/website-cairo-horizon-journey-notes-g4527.json',
      'packages/templates/templates/mobile-video-hollis-grill-route-g3351.json',
    ])
      assert.ok(paths.includes(path), `${name}: ${path}`)
  // the CLI's build bundles the PDF fonts and the search words
  assert.match(workflow('cli-native.yml'), /packs: fonts,pdf,templates\n/)
  // the sparse build reads the template data, the music library and the PDF editor's files
  assert.match(workflow('web.yml'), /packs: [\w,-]*\btemplates,music,pdf\n/)
  for (const name of readdirSync(new URL('.github/workflows/', repo))) {
    const text = workflow(name)
    // a bare wait loop goes on to the tests when the server never started
    assert.doesNotMatch(text, /curl -fsS[^\n]*&& (?:break|exit 0)/, name)
    for (const step of text
      .split(/\n\s+- name: /)
      .filter((s) => /vite preview|serve-static\.mjs [^\n]*&$/m.test(s)))
      assert.match(step, /tools\/ci\/wait-for-url\.sh /, `${name}: ${step.split('\n')[0]}`)
  }
})

test('a server that answers at all is up, a 404 for a folder included; one that never answers fails with its log', async (t) => {
  if (spawnSync('bash', ['-c', 'command -v curl']).status !== 0) return t.skip('no bash and curl')
  const script = fileURLToPath(new URL('tools/ci/wait-for-url.sh', repo))
  // a static server without --pages answers 404 for `/` (tools/serve-static.mjs)
  const server = createServer((_, response) => response.writeHead(404).end()).listen(0)
  await once(server, 'listening')
  const run = (url) =>
    new Promise((done) =>
      execFile(
        'bash',
        [script, '/dev/null', url],
        { env: { ...process.env, WAIT_SECONDS: '2' } },
        (error, stdout) => done({ code: error?.code ?? 0, stdout }),
      ),
    )
  const url = `http://127.0.0.1:${server.address().port}/`
  try {
    assert.equal((await run(url)).code, 0)
  } finally {
    server.close()
  }
  await once(server, 'close')
  const closed = await run(url)
  assert.equal(closed.code, 1)
  assert.match(closed.stdout, /did not answer within 2 s/)
})
