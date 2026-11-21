// SPDX-License-Identifier: Apache-2.0
// The specs each CI browser run leaves out (e2e/web/ci-specs.ts; docs/testing/ci.md).
import assert from 'node:assert/strict'
import { existsSync, globSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import {
  LOAD_SENSITIVE,
  NEEDS_BASELINES,
  NEEDS_PICTURES,
  NEEDS_SERVERS,
  NIGHTLY,
  SLOW,
  ignoredSpecs,
} from '../../e2e/web/ci-specs.ts'
import { NEW_PICTURE_SITE } from '../../packages/templates/scripts/picture-sites.mjs'

const repo = new URL('../../', import.meta.url)
const workflow = (name) => readFileSync(new URL(`.github/workflows/${name}`, repo), 'utf8')
const globs = (specs) => specs.map((spec) => `**/${spec}`)
/** a job's text: from its `  name:` line to the next job */
const job = (text, name) =>
  text.split(new RegExp(`^ {2}${name}:\\s*$`, 'm'))[1]?.split(/^ {2}\S/m)[0] ?? ''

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

test('a push run leaves out the picture, server, baseline and slow specs, the full run the server, baseline and load-sensitive specs', () => {
  assert.deepEqual(ignoredSpecs('push'), [
    ...globs([...NEEDS_PICTURES, ...NEEDS_SERVERS, ...NEEDS_BASELINES, ...SLOW]),
    ...NIGHTLY,
  ])
  assert.deepEqual(
    ignoredSpecs('full'),
    globs([...NEEDS_SERVERS, ...NEEDS_BASELINES, ...LOAD_SENSITIVE]),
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

test('the full workflow runs set full in its shards and every server spec in the harness job', () => {
  const full = workflow('full.yml')
  assert.match(full, /schedule:\s+(#.*\s+)?- cron:/)
  assert.match(full, /workflow_dispatch:/)
  assert.equal(full.match(/GLADOFFICE_E2E_SET: full/g)?.length, 2)
  for (const [name, count] of [
    ['LINUX_SHARDS', 8],
    ['OS_SHARDS', 8],
  ]) {
    assert.equal(Number(full.match(new RegExp(`^ {2}${name}: (\\d+)$`, 'm'))?.[1]), count)
    const list = [...Array(count).keys()].map((n) => n + 1).join(', ')
    assert.match(full, new RegExp(`shard: \\[${list}\\]`), name)
    assert.match(
      full,
      new RegExp(`--shard=\\$\\{\\{ matrix\\.shard \\}\\}/\\$\\{\\{ env\\.${name} \\}\\}`),
    )
  }
  const harness = job(full, 'render-harness')
  assert.match(harness, /GLADOFFICE_RENDER_URL: http:\/\/127\.0\.0\.1:4400\//)
  for (const spec of NEEDS_SERVERS) assert.match(harness, new RegExp(`e2e/web/${spec}`))
  // the picture and slow specs run in the full shards (not left out by set full), but for
  // the load-sensitive ones, which run alone in their own job
  for (const spec of [...NEEDS_PICTURES, ...SLOW].filter((spec) => !LOAD_SENSITIVE.includes(spec)))
    assert.ok(!ignoredSpecs('full').includes(`**/${spec}`), spec)
  // the visual-diff harness has its own job, against baselines the full tier keeps
  const visual = job(full, 'visual-diff')
  for (const spec of NEEDS_BASELINES) assert.match(visual, new RegExp(`e2e/web/${spec}`))
  assert.match(visual, /GLADOFFICE_VISUAL_BASELINES:/)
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
  const full = workflow('full.yml')
  const serial = job(full, 'load-sensitive')
  // after the parallel shards, even when one failed
  assert.match(serial, /^ {4}needs: \[linux, other-os\]$/m)
  assert.match(serial, /^ {4}if: \$\{\{ !cancelled\(\) \}\}$/m)
  // every system and browser the shards cover, each in its own job
  for (const os of ['ubuntu-latest', 'macos-latest', 'windows-latest'])
    for (const browser of ['chromium', 'firefox', 'webkit'])
      assert.match(serial, new RegExp(`os: ${os}, name: \\w+, browser: ${browser} \\}`))
  // without a set, one worker, no shard, the named spec files only
  assert.doesNotMatch(serial, /GLADOFFICE_E2E_SET|--shard/)
  assert.match(serial, /--project=\$\{\{ matrix\.target\.browser \}\}/)
  assert.match(serial, /--workers=1/)
  for (const spec of LOAD_SENSITIVE) assert.match(serial, new RegExp(`e2e/web/${spec}`))
})

test('the full workflow runs the UI sweep against the served build and keeps its report', () => {
  const sweep = job(workflow('full.yml'), 'ui-sweep')
  assert.match(sweep, /bun run sweep:ui/)
  assert.match(sweep, /GLADOFFICE_SWEEP_OUT: ui-sweep/)
  assert.match(sweep, /GLADOFFICE_TEST_URL: http:\/\/127\.0\.0\.1:4174/)
  assert.match(sweep, /vite preview --config apps\/web\/vite\.config\.ts --port 4174/)
  assert.match(sweep, /path: ui-sweep/)
})

test('a failed full run opens or updates one issue, and only that job may write issues', () => {
  const full = workflow('full.yml')
  assert.match(full, /^permissions:\s+contents: read\s*$/m)
  assert.equal(full.match(/issues: write/g)?.length, 1)
  const notify = job(full, 'notify')
  assert.match(notify, /issues: write/)
  assert.match(notify, /if: \$\{\{ failure\(\) \}\}/)
  assert.match(notify, /gh issue list --label "\$LABEL" --state open/)
  assert.match(notify, /gh issue comment/)
  assert.match(notify, /gh issue create --title "\$TITLE" --label "\$LABEL"/)
  // it waits for every other job
  const others = [...full.split(/^jobs:$/m)[1].matchAll(/^ {2}([a-z-]+):\s*$/gm)]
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
  assert.equal(workflow('full.yml').match(/cross-platform|e2e-nightly/g), null)
  assert.ok(!existsSync(new URL('.github/workflows/cross-platform.yml', repo)))
  assert.ok(!existsSync(new URL('.github/workflows/e2e-nightly.yml', repo)))
})

test('*.nightly.spec.ts files run in the full tier only, never on push', () => {
  assert.deepEqual(NIGHTLY, ['**/*.nightly.spec.ts'])
  assert.ok(ignoredSpecs('push').includes('**/*.nightly.spec.ts'))
  assert.ok(!ignoredSpecs('full').some((glob) => glob.includes('nightly')))
  // Playwright's own matching: every nightly spec matches the push glob, no other spec does
  const specs = globSync('e2e/web/**/*.spec.ts', { cwd: new URL(repo).pathname })
  const nightly = globSync('e2e/web/**/*.nightly.spec.ts', { cwd: new URL(repo).pathname })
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

test('the picture-site mode serves every picture site up to the one new pictures go to', () => {
  const mode = workflow('full.yml').split('- mode: picture-site')[1]?.split('- mode:')[0] ?? ''
  const sites = NEW_PICTURE_SITE + 1
  for (const name of ['GLADOFFICE_IMAGES_URL', 'GLADOFFICE_TEST_IMAGES_URL']) {
    const urls = new RegExp(`${name}=(\\S+)`).exec(mode)?.[1].split(',') ?? []
    assert.equal(urls.length, sites, name)
  }
  for (let n = 0; n < sites; n++)
    assert.match(mode, new RegExp(`serve-static\\.mjs dist-img${n || ''} \\d`), `dist-img${n || ''}`)
})
