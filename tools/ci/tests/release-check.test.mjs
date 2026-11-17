// SPDX-License-Identifier: Apache-2.0
// The release smoke's version and update-manifest checks (tools/ci/release-check.mjs;
// docs/testing/ci.md, Release gate).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { latestJsonProblems, versionProblems } from '../release-check.mjs'

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
const version = JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json')).version
const assets = JSON.parse(read('apps/desktop/release-assets.json'))
const tag = `v${version}`
const base = `https://github.com/gladoffice/gladoffice/releases/download/${tag}/`
const signatures = {
  [assets['linux-appimage']]: 'c2lnbmF0dXJlIEE=',
  [assets['windows-setup']]: 'c2lnbmF0dXJlIEI=',
}
const sig = (asset) => signatures[asset]
const manifest = () => ({
  version,
  notes: `GladOffice ${tag}`,
  pub_date: '2026-11-17T12:00:00.000Z',
  platforms: {
    'linux-x86_64': {
      signature: sig(assets['linux-appimage']),
      url: base + assets['linux-appimage'],
    },
    'windows-x86_64-nsis': {
      signature: sig(assets['windows-setup']),
      url: base + assets['windows-setup'],
    },
  },
})

test('the tag names the version the desktop app, its crate and its package carry', () => {
  assert.deepEqual(versionProblems(tag), [])
  const wrong = versionProblems('v9.9.9')
  assert.equal(wrong.length, 3)
  for (const file of [
    'apps/desktop/src-tauri/tauri.conf.json',
    'apps/desktop/src-tauri/Cargo.toml',
    'apps/desktop/package.json',
  ])
    assert.ok(
      wrong.some((problem) => problem.includes(file) && problem.includes(version)),
      file,
    )
  assert.match(versionProblems('release-1')[0], /not a version tag/)
})

test('a valid latest.json names the tag version and each signed asset of that release', () => {
  assert.deepEqual(latestJsonProblems(manifest(), tag, sig), [])
})

test('latest.json problems are each reported', () => {
  const cases = [
    [(m) => (m.version = '0.0.1'), /version 0\.0\.1/],
    [(m) => (m.pub_date = 'yesterday'), /pub_date/],
    [(m) => (m.platforms = {}), /no platforms/],
    [(m) => (m.platforms['linux-arm'] = m.platforms['linux-x86_64']), /unknown platform linux-arm/],
    [(m) => (m.platforms['linux-x86_64'].url = `${base}other.AppImage`), /not a release asset/],
    [
      (m) =>
        (m.platforms['linux-x86_64'].url = m.platforms['linux-x86_64'].url.replace(tag, 'v0.0.0')),
      /not the v.* release/,
    ],
    [
      (m) => (m.platforms['windows-x86_64-nsis'].signature = 'c2lnbmF0dXJlIEE='),
      /signature .* differs/,
    ],
    [(m) => (m.platforms['windows-x86_64-nsis'].signature = ''), /no signature/],
  ]
  for (const [change, problem] of cases) {
    const m = manifest()
    change(m)
    const problems = latestJsonProblems(m, tag, sig)
    assert.ok(
      problems.some((p) => problem.test(p)),
      `${problem}: ${problems.join('; ')}`,
    )
  }
  // a missing .sig file
  assert.ok(
    latestJsonProblems(manifest(), tag, () => undefined).some((p) => /no \.sig file/.test(p)),
  )
})
