// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Type checking and lint: the re-runnable part of the change.
import assert from 'node:assert/strict'
import test from 'node:test'
import { fixPackageText, fixScript } from '../fix-toolchain.mjs'

const pkg = (scripts, range = '^5.9.3') =>
  JSON.stringify({ scripts, devDependencies: { typescript: range } }, null, 2) + '\n'

test('a bare tsc moves to TypeScript 7, a tools check to the TypeScript 6 binary', () => {
  assert.equal(fixScript('tsc --noEmit', '../../'), 'node ../../tools/tsgo.mjs --noEmit')
  assert.equal(
    fixScript('svelte-check --tsconfig ./tsconfig.json && tsc -p tsconfig.tools.json', '../../'),
    'svelte-check --tsconfig ./tsconfig.json && node ../../node_modules/typescript/bin/tsc -p tsconfig.tools.json',
  )
  assert.equal(
    fixScript('tsc --noEmit && tsc --noEmit -p tsconfig.encoders.json', '../../'),
    'node ../../tools/tsgo.mjs --noEmit && node ../../tools/tsgo.mjs --noEmit -p tsconfig.encoders.json',
  )
})

test('a package.json gets the TypeScript 6 range and its typecheck script fixed, and again changes nothing', () => {
  const before = pkg({ typecheck: 'tsc --noEmit', test: 'vitest run' })
  const after = fixPackageText(before)
  assert.deepEqual(JSON.parse(after), {
    scripts: { typecheck: 'node ../../tools/tsgo.mjs --noEmit', test: 'vitest run' },
    devDependencies: { typescript: '~6.0.3' },
  })
  assert.equal(fixPackageText(after), after)
  assert.equal(
    JSON.parse(
      fixPackageText(pkg({ 'typecheck:tools': 'tsc -p tsconfig.tools.json' }), { isRoot: true }),
    ).scripts['typecheck:tools'],
    'node node_modules/typescript/bin/tsc -p tsconfig.tools.json',
  )
})
