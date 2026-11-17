// SPDX-License-Identifier: Apache-2.0
// The specs each CI browser run leaves out (e2e/web/ci-specs.ts; docs/spec/quality.md, CI).
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { NEEDS_BASELINES, NEEDS_PICTURES, NEEDS_SERVERS, ignoredSpecs } from '../../e2e/web/ci-specs.ts'

const repo = new URL('../../', import.meta.url)
const workflow = (name) => readFileSync(new URL(`.github/workflows/${name}`, repo), 'utf8')

test('every spec the CI runs leave out exists', () => {
  for (const spec of [...NEEDS_PICTURES, ...NEEDS_SERVERS, ...NEEDS_BASELINES])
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

test('a push run leaves out the picture, server and baseline specs, the nightly run the server and baseline specs', () => {
  const globs = (specs) => specs.map((spec) => `**/${spec}`)
  assert.deepEqual(
    ignoredSpecs('push'),
    globs([...NEEDS_PICTURES, ...NEEDS_SERVERS, ...NEEDS_BASELINES]),
  )
  assert.deepEqual(ignoredSpecs('full'), globs([...NEEDS_SERVERS, ...NEEDS_BASELINES]))
  // local runs and the nightly mode jobs, which name their spec files
  assert.deepEqual(ignoredSpecs(undefined), [])
  assert.deepEqual(ignoredSpecs(''), [])
  assert.throws(() => ignoredSpecs('nightly'), /GLADOFFICE_E2E_SET is push or full, not nightly/)
  assert.throws(() => ignoredSpecs('constructor'), /not constructor/)
})

test('the push workflow runs set push in as many shards as its matrix lists', () => {
  const web = workflow('web.yml')
  assert.match(web, /GLADOFFICE_E2E_SET: push/)
  assert.doesNotMatch(web, /GLADOFFICE_E2E_SET: full/)
  const shards = Number(web.match(/^ {2}SHARDS: (\d+)$/m)?.[1])
  assert.equal(shards, 8)
  assert.match(
    web,
    new RegExp(`shard: \\[${[...Array(shards).keys()].map((n) => n + 1).join(', ')}\\]`),
  )
  assert.match(web, /--shard=\$\{\{ matrix\.shard \}\}\/\$\{\{ env\.SHARDS \}\}/)
})

test('the nightly workflow runs set full in its shards and every server spec in its own job', () => {
  const nightly = workflow('e2e-nightly.yml')
  assert.equal(nightly.match(/GLADOFFICE_E2E_SET: full/g)?.length, 2)
  for (const [name, count] of [
    ['LINUX_SHARDS', 8],
    ['OS_SHARDS', 8],
  ]) {
    assert.equal(Number(nightly.match(new RegExp(`^ {2}${name}: (\\d+)$`, 'm'))?.[1]), count)
    const list = [...Array(count).keys()].map((n) => n + 1).join(', ')
    assert.match(nightly, new RegExp(`shard: \\[${list}\\]`), name)
    assert.match(
      nightly,
      new RegExp(`--shard=\\$\\{\\{ matrix\\.shard \\}\\}/\\$\\{\\{ env\\.${name} \\}\\}`),
    )
  }
  for (const spec of NEEDS_SERVERS) assert.match(nightly, new RegExp(`specs: e2e/web/${spec}`))
  // the picture specs run in the nightly shards (not left out by set full)
  for (const spec of NEEDS_PICTURES) assert.ok(!ignoredSpecs('full').includes(`**/${spec}`))
})
