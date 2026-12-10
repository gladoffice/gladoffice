// SPDX-License-Identifier: Apache-2.0
// The release smoke's version and update-manifest checks (tools/ci/release-check.mjs;
// docs/testing/ci.md, Release gate).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  compareVersions,
  latestJsonProblems,
  versionProblems,
  windowsInstallerProblems,
} from '../release-check.mjs'
import { compareDebianVersions, debianVersion } from '../../../apps/desktop/scripts/deb-version.mjs'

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

const VERSION_FILES = [
  'package.json',
  'apps/web/package.json',
  'packages/cli/package.json',
  'apps/desktop/src-tauri/tauri.conf.json',
  'apps/desktop/src-tauri/Cargo.toml',
  'apps/desktop/src-tauri/Cargo.lock',
  'apps/desktop/native/core/Cargo.toml',
  'apps/desktop/native/node/Cargo.toml',
  'apps/desktop/native/Cargo.lock',
  'apps/desktop/package.json',
]

test('the release, the web shell, the CLI and the desktop app carry one version', () => {
  assert.equal(version, JSON.parse(read('package.json')).version)
  assert.deepEqual(versionProblems(tag), [])
  const wrong = versionProblems('v9.9.9')
  assert.equal(wrong.length, VERSION_FILES.length)
  for (const file of VERSION_FILES)
    assert.ok(
      wrong.some((problem) => problem.includes(file) && problem.includes(version)),
      file,
    )
  assert.match(versionProblems('release-1')[0], /not a version tag/)
})

test('a pre-release tag such as v1.0.0-alpha.1 is a version tag', () => {
  const problems = versionProblems('v1.0.0-alpha.1')
  assert.ok(problems.every((problem) => !/not a version tag/.test(problem)))
})

test('versions compare as the updater compares them: alpha.1 < alpha.2 < alpha.10 < beta.1 < 1.0.0', () => {
  const order = [
    '0.9.9',
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-alpha.2',
    '1.0.0-alpha.10',
    '1.0.0-alpha.beta',
    '1.0.0-beta.1',
    '1.0.0-rc.1',
    '1.0.0',
    '1.0.1-alpha.1',
    '1.0.1',
    '1.10.0',
  ]
  for (let i = 0; i < order.length; i++)
    for (let j = 0; j < order.length; j++)
      assert.equal(
        Math.sign(compareVersions(order[i], order[j])),
        Math.sign(i - j),
        `${order[i]} vs ${order[j]}`,
      )
  assert.throws(() => compareVersions('1.0', '1.0.0'), /not a semantic version/)
})

test('a release the updater would not see as newer than the published one is refused', () => {
  assert.deepEqual(versionProblems(tag, { previous: 'v0.0.1' }), [])
  const files = Object.fromEntries(VERSION_FILES.map((file) => [file, read(file)]))
  const at = (v) => (file) => files[file].replaceAll(version, v)
  assert.deepEqual(
    versionProblems('v1.0.0-alpha.2', {
      previous: 'v1.0.0-alpha.1',
      readFile: at('1.0.0-alpha.2'),
    }),
    [],
  )
  assert.deepEqual(
    versionProblems('v1.0.0', { previous: 'v1.0.0-alpha.2', readFile: at('1.0.0') }),
    [],
  )
  assert.match(
    versionProblems('v1.0.0-alpha.1', { previous: 'v1.0.0', readFile: at('1.0.0-alpha.1') }).join(),
    /not newer than the published 1\.0\.0/,
  )
  assert.match(
    versionProblems('v1.0.0-alpha.2', {
      previous: 'v1.0.0-alpha.2',
      readFile: at('1.0.0-alpha.2'),
    }).join(),
    /not newer/,
  )
})

test('a version the Store package cannot carry is refused before anything is built', () => {
  const files = Object.fromEntries(VERSION_FILES.map((file) => [file, read(file)]))
  const at = (v) => (file) => files[file].replaceAll(version, v)
  assert.deepEqual(versionProblems('v1.0.0-rc.2', { readFile: at('1.0.0-rc.2') }), [])
  assert.match(
    versionProblems('v1.0.0-preview.1', { readFile: at('1.0.0-preview.1') }).join(),
    /Store version/,
  )
  assert.match(versionProblems('v0.9.0', { readFile: at('0.9.0') }).join(), /Store version/)
})

test('NSIS takes a pre-release; an MSI needs a numeric wix version', () => {
  const config = (targets, wix) => ({
    version: '1.0.0-alpha.1',
    bundle: { targets, ...(wix && { windows: { wix: { version: wix } } }) },
  })
  assert.deepEqual(windowsInstallerProblems(config(['deb', 'appimage', 'nsis'])), [])
  assert.deepEqual(windowsInstallerProblems({ version: '1.0.0', bundle: { targets: ['msi'] } }), [])
  assert.match(
    windowsInstallerProblems(config(['msi']))[0],
    /numeric bundle\.windows\.wix\.version/,
  )
  assert.match(windowsInstallerProblems(config('all'))[0], /wix/)
  assert.deepEqual(windowsInstallerProblems(config(['msi'], '1.0.0.1')), [])
  assert.equal(windowsInstallerProblems(config(['msi'], '1.0.0-alpha.1')).length, 1)
  // the repository's own config builds NSIS only
  assert.deepEqual(
    windowsInstallerProblems(JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json'))),
    [],
  )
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

/** dpkg's own answer when the runner has it, otherwise the pure-JS port of its rules */
const hasDpkg = spawnSync('dpkg', ['--version']).status === 0
const debianLess = (a, b) =>
  hasDpkg
    ? spawnSync('dpkg', ['--compare-versions', a, 'lt', b]).status === 0
    : compareDebianVersions(a, b) < 0

test('the produced .deb versions rank alpha < beta < rc < 1.0.0 for dpkg', () => {
  const order = [
    '0.9.9',
    '1.0.0-alpha.1',
    '1.0.0-alpha.2',
    '1.0.0-alpha.10',
    '1.0.0-beta.1',
    '1.0.0-rc.1',
    '1.0.0-rc.2',
    '1.0.0',
    '1.0.1-alpha.1',
    '1.0.1',
  ]
  const packaged = order.map(debianVersion)
  assert.equal(packaged[1], '1.0.0~alpha.1')
  assert.equal(packaged[7], '1.0.0')
  for (let i = 0; i < packaged.length; i++)
    for (let j = 0; j < packaged.length; j++)
      assert.equal(debianLess(packaged[i], packaged[j]), i < j, `${packaged[i]} < ${packaged[j]}`)
})

test('the pure-JS comparison agrees with dpkg --compare-versions', { skip: !hasDpkg }, () => {
  const versions = [
    '1.0.0~alpha.1',
    '1.0.0~beta.1',
    '1.0.0~rc.1',
    '1.0.0',
    '1.0.0-1',
    '1.0.0-alpha.1',
    '1.0.0+b1',
    '1.0.0a',
    '1.00.0',
    '1:0.1',
    '1.0.0~',
    '10.0.0',
  ]
  for (const a of versions)
    for (const b of versions)
      assert.equal(
        compareDebianVersions(a, b) < 0,
        spawnSync('dpkg', ['--compare-versions', a, 'lt', b]).status === 0,
        `${a} < ${b}`,
      )
})

test('the semantic form in a .deb would rank an alpha above 1.0.0; the ~ form does not', () => {
  assert.ok(compareDebianVersions('1.0.0-alpha.1', '1.0.0') > 0)
  assert.ok(compareDebianVersions('1.0.0~alpha.1', '1.0.0') < 0)
  assert.equal(debianVersion('1.0.0-rc.1+b5'), '1.0.0~rc.1+b5')
  assert.equal(debianVersion('1.0.0-alpha-x.2'), '1.0.0~alpha.x.2')
})
