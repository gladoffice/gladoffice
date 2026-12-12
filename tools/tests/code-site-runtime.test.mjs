// SPDX-License-Identifier: Apache-2.0
// The code runtime checked in for exported pages is the bundle of the current sources
// (docs/spec/code-layer.md, 7, Websites): run `node tools/build-code-site-runtime.mjs` after
// changing anything under packages/artboard/src/code/ it bundles.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  RUNTIME_FILE,
  bundleCodeFrame,
  bundleCodeSiteRuntime,
} from '../build-code-site-runtime.mjs'

test('the runtime is built from the current sources', async () => {
  const built = await bundleCodeSiteRuntime()
  assert.equal(
    readFileSync(RUNTIME_FILE, 'utf8') === built,
    true,
    'site.gen.js is stale: run node tools/build-code-site-runtime.mjs',
  )
  // the header names the hash of the frame's one script, which its policy and Present's allow
  const { page, hash, html } = await bundleCodeFrame()
  assert.equal(hash, `sha256-${createHash('sha256').update(page).digest('base64')}`)
  assert.match(built, new RegExp(`^// frame script ${hash.replace(/[+/]/g, '\\$&')}$`, 'm'))
  assert.match(html, /connect-src 'none'/)
  assert.equal(html.match(/<script>/g).length, 1)
  assert.doesNotMatch(built, /node_modules|content-frame|import\.meta/)
})
