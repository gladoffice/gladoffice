// SPDX-License-Identifier: Apache-2.0
// The Lighthouse LCP check before a formal release (tools/release-lcp-check.mjs,
// docs/spec/quality.md and docs/RELEASE.md, Release checks).
import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_LOAD, chromePath, idleProblem, lighthouseArgs } from '../release-lcp-check.mjs'

test('the check refuses a machine that is not idle', () => {
  assert.equal(MAX_LOAD, 1.5)
  assert.equal(idleProblem(0.7), null)
  assert.equal(idleProblem(1.5), null)
  assert.match(idleProblem(13.7) ?? '', /not idle.*13\.70.*1\.5/s)
  assert.equal(idleProblem(13.7, 20), null, '--max-load raises the limit')
})

test('the check measures with the local Chrome: CHROME_PATH, else the system Chrome, else Playwright', () => {
  const only = (path) => (candidate) => candidate === path
  assert.equal(
    chromePath({ CHROME_PATH: '/opt/chrome' }, () => false, 'linux'),
    '/opt/chrome',
  )
  assert.equal(chromePath({}, only('/usr/bin/google-chrome'), 'linux'), '/usr/bin/google-chrome')
  assert.equal(
    chromePath({}, only('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), 'darwin'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  )
  // no Chrome found: null, and the Lighthouse script falls back to Playwright's Chromium
  assert.equal(
    chromePath({}, () => false, 'linux'),
    null,
  )
})

test('the check runs the release measurement: three runs, both presets, the LCP target', () => {
  assert.deepEqual(lighthouseArgs({ url: 'http://127.0.0.1:4174', out: '/tmp/lh' }), [
    'http://127.0.0.1:4174',
    '--runs',
    '3',
    '--presets',
    'mobile,desktop',
    '--perf-report-only',
    '--lcp',
    '--out',
    '/tmp/lh',
  ])
  assert.equal(lighthouseArgs({ url: 'u', out: 'o', runs: 1 })[2], '1')
  assert.deepEqual(lighthouseArgs({ url: 'u', out: 'o', extra: ['--only', 'home'] }).slice(-2), [
    '--only',
    'home',
  ])
})
