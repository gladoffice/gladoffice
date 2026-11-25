// SPDX-License-Identifier: Apache-2.0
// The light field runtime checked in for exported pages is the bundle of the current sources
// (docs/spec/editors/design-objects.md, Light fields): run
// `node tools/build-lightfield-runtime.mjs` after changing anything under lightfield/.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { RUNTIME_FILE, bundleLightFieldRuntime } from '../build-lightfield-runtime.mjs'

test('the runtime is built from the current sources', async () => {
  const built = await bundleLightFieldRuntime()
  assert.equal(
    readFileSync(RUNTIME_FILE, 'utf8') === built,
    true,
    'runtime.gen.js is stale: run node tools/build-lightfield-runtime.mjs',
  )
  // our drawing only: no app font loader, no third-party package
  assert.doesNotMatch(built, /node_modules|fontkit|pdf-lib/)
  // it stays small (about 19 KB gzipped today)
  const { gzipSync } = await import('node:zlib')
  assert.ok(gzipSync(built).length < 24 * 1024)
})
