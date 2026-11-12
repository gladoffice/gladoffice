// SPDX-License-Identifier: Apache-2.0
// The deploy guard (docs/deploy-cloudflare.md, step 8; docs/spec/architecture.md, Build and
// hosting): `bun run deploy` deploys dist/ only after tools/check-deploy.mjs accepts it.
// Nothing here runs wrangler or the real build check.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { deployRefusal } from '../check-deploy.mjs'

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

test('a dist that fails the build check is never deployed', () => {
  assert.match(
    withDist({ sparse: false }, (dist) => deployRefusal(dist, fails)),
    /check-web-build/,
  )
  // the check is given the dist it guards
  let given
  const refusal = withDist(
    { sparse: false },
    (dist) =>
      deployRefusal(dist, (checked) => {
        given = checked
        return true
      }) ?? dist,
  )
  assert.equal(given, refusal)
})

test('the deploy script runs the check before wrangler', () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  )
  const steps = scripts.deploy.split('&&').map((step) => step.trim())
  assert.equal(steps.length, 2)
  assert.equal(steps[0], 'node tools/check-deploy.mjs')
  assert.match(steps[1], /^bunx wrangler deploy\b/)
  // no other script deploys the main site
  for (const [name, script] of Object.entries(scripts))
    if (name !== 'deploy') assert.ok(!/wrangler\s+deploy/.test(script), name)
})
