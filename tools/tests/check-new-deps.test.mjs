// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkDeps } from '../check-new-deps.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

const app = {
  name: '@gladoffice/app',
  __path: 'apps/app/package.json',
  dependencies: { '@gladoffice/lib': 'workspace:*', fflate: '0.8.3' },
  devDependencies: { vitest: '^4' },
}
const lib = { name: '@gladoffice/lib', __path: 'packages/lib/package.json' }

test('a third-party dependency missing from the allowlist fails, naming the package.json', () => {
  const errors = checkDeps([app, lib], { fflate: 'reads zip containers' })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /^vitest \(apps\/app\/package\.json\) is a new third-party dependency/)
})

test('our own workspaces need no entry, and listed dependencies with a reason pass', () => {
  assert.deepEqual(
    checkDeps([app, lib], { fflate: 'reads zip containers', vitest: 'runs the unit tests' }),
    [],
  )
})

test('an allowed name that points at another package or an address counts as that', () => {
  const errors = (spec) =>
    checkDeps([{ name: 'r', dependencies: { fflate: '0.8.3', zip: spec } }], {
      fflate: 'reads zip containers',
      zip: 'writes zip containers',
    })
  assert.deepEqual(errors('^1.2.0'), [])
  assert.match(errors('npm:@other/zip@1.0.0')[0], /^@other\/zip \(r\) is a new third-party/)
  assert.match(errors('github:someone/zip')[0], /^github:someone\/zip \(r\) is a new third-party/)
  assert.match(errors('https://example.org/zip.tgz')[0], /^https:/)
})

test('an entry without a real reason fails, and so does one nothing uses any more', () => {
  const needs = 'its allowlist entry needs a reason of 15 characters or more'
  const errors = checkDeps([app, lib], {
    fflate: '',
    vitest: 'needed',
    leftpad: 'pads strings on the left',
  })
  assert.deepEqual(errors, [
    `fflate: ${needs}`,
    `vitest: ${needs}`,
    'leftpad is in the allowlist but no package.json names it',
  ])
})

test('the repository passes: every third-party dependency is listed with a reason', () => {
  const run = spawnSync(process.execPath, ['tools/check-new-deps.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  assert.equal(run.status, 0, run.stderr)
})

test('no package runs install scripts on a local bun install, as in CI', () => {
  const manifest = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8'))
  assert.deepEqual(manifest.trustedDependencies, [])
})
