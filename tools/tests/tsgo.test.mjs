// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Type checking and lint: `typescript` is 6.0.x for the tools that need it
// (typescript-eslint, knip, svelte-check), the plain `tsc --noEmit` checks run on TypeScript 7
// through tools/tsgo.mjs, and no script says a bare `tsc` (the `@typescript/native` alias links
// its own `tsc` into node_modules/.bin).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const require = createRequire(import.meta.url)
const readJson = (path) => JSON.parse(readFileSync(root + path, 'utf8'))

const workspaces = ['apps', 'packages'].flatMap((group) =>
  readdirSync(root + group, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${group}/${entry.name}/package.json`)
    .filter((path) => {
      try {
        readFileSync(root + path)
        return true
      } catch {
        return false
      }
    }),
)

test('typescript is 6.0.x and the native compiler is 7', () => {
  assert.match(require('typescript').version, /^6\.0\./)
  const run = spawnSync(process.execPath, [root + 'tools/tsgo.mjs', '--version'], {
    encoding: 'utf8',
  })
  assert.equal(run.status, 0)
  assert.match(run.stdout, /^Version 7\./)
})

test('every workspace asks for the TypeScript 6.0 range the root installs', () => {
  for (const path of ['package.json', ...workspaces]) {
    const pkg = readJson(path)
    const range = pkg.devDependencies?.typescript ?? pkg.dependencies?.typescript
    if (range !== undefined) assert.equal(range, '~6.0.3', path)
  }
})

test('no package script runs a bare tsc', () => {
  for (const path of ['package.json', ...workspaces]) {
    for (const [name, command] of Object.entries(readJson(path).scripts ?? {})) {
      assert.doesNotMatch(command, /(^|[\s&;|(])tsc(\s|$)/, `${path} ${name}: ${command}`)
    }
  }
})
