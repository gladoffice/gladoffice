// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Type checking and lint: the local-only fast typecheck.
import assert from 'node:assert/strict'
import test from 'node:test'
import { fastScript, svelteWorkspaces } from '../typecheck-fast.mjs'

test('the fast typecheck adds the tsgo flag to svelte-check and leaves the other commands alone', () => {
  assert.equal(
    fastScript('svelte-check --tsconfig ./tsconfig.json && node ../../tools/tsgo.mjs --noEmit'),
    'svelte-check --tsgo-experimental-api --tsconfig ./tsconfig.json && node ../../tools/tsgo.mjs --noEmit',
  )
  assert.equal(
    fastScript('node ../../tools/tsgo.mjs --noEmit'),
    'node ../../tools/tsgo.mjs --noEmit',
  )
})

test('the fast typecheck covers every workspace that runs svelte-check', () => {
  const names = svelteWorkspaces().map((w) => w.name)
  for (const name of [
    '@gladoffice/docs',
    '@gladoffice/artboard',
    '@gladoffice/web',
    '@gladoffice/ui',
  ]) {
    assert.ok(names.includes(name), name)
  }
  assert.ok(!names.includes('@gladoffice/docs-core'))
})
