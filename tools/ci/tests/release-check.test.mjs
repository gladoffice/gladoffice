// SPDX-License-Identifier: Apache-2.0
// The release smoke's version and update-manifest checks (tools/ci/release-check.mjs;
// docs/testing/ci.md, Release gate).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compareVersions, feedProblems, versionProblems } from '../release-check.mjs'
import { compareDebianVersions, debianVersion } from '../../../apps/desktop/scripts/deb-version.mjs'

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
const version = JSON.parse(read('apps/desktop/package.json')).version
const assets = JSON.parse(read('apps/desktop/release-assets.json'))
const tag = `v${version}`
// electron-updater's feeds as electron-builder writes them, after the release workflow signed
// each package they name (docs/spec/desktop-electron.md, Updates)
const feeds = () => ({
  'latest-linux.yml': `version: ${version}\nfiles:\n  - url: ${assets['linux-appimage']}\n    sha512: abc==\n    size: 3\n  - url: ${assets['linux-deb']}\n    sha512: def==\n    size: 4\npath: ${assets['linux-appimage']}\nsha512: abc==\nreleaseDate: '2026-12-11T12:00:00.000Z'\n`,
  'latest.yml': `version: ${version}\nfiles:\n  - url: ${assets['windows-setup']}\n    sha512: ghi==\n    size: 5\npath: ${assets['windows-setup']}\nsha512: ghi==\nreleaseDate: '2026-12-11T12:00:00.000Z'\n`,
})
const released = new Set(Object.values(assets).flatMap((name) => [name, `${name}.minisig`]))
const has = (file) => released.has(file)

const VERSION_FILES = [
  'package.json',
  'apps/web/package.json',
  'packages/cli/package.json',
  'packages/cli/connector/install.sh',
  'packages/cli/connector/install.ps1',
  'apps/desktop/native/core/Cargo.toml',
  'apps/desktop/native/node/Cargo.toml',
  'apps/desktop/native/Cargo.lock (gladoffice-desktop-core)',
  'apps/desktop/native/Cargo.lock (gladoffice-desktop-node)',
  'apps/desktop/native/cli/Cargo.toml',
  'apps/desktop/native/Cargo.lock (gladoffice-cli-native)',
  'apps/desktop/package.json',
  'bun.lock (gladoffice)',
  'bun.lock (@gladoffice/web)',
  'bun.lock (@gladoffice/desktop)',
]

test('the release, the web shell, the CLI, its install scripts, the desktop app and the lockfiles carry one version', () => {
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
    '1.0.0-alpha.0',
    '1.0.0-alpha.0.dev.1',
    '1.0.0-alpha.0.dev.2',
    '1.0.0-alpha.0.dev.10',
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
  const at = (v) => (file) => read(file).replaceAll(version, v)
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
  // the pre-alpha, its dev builds, then the Alpha (docs/RELEASE.md, Versions)
  const scheme = ['1.0.0-alpha.0', '1.0.0-alpha.0.dev.1', '1.0.0-alpha.0.dev.2', '1.0.0-alpha.1']
  for (let i = 1; i < scheme.length; i++)
    assert.deepEqual(
      versionProblems(`v${scheme[i]}`, { previous: `v${scheme[i - 1]}`, readFile: at(scheme[i]) }),
      [],
      scheme[i],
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

test('a tester version is released on every system, though the Store has no number for it', () => {
  const at = (v) => (file) => read(file).replaceAll(version, v)
  for (const v of ['1.0.0-alpha.1.test.2', '1.0.0-alpha.0.dev.4'])
    assert.deepEqual(versionProblems(`v${v}`, { readFile: at(v) }), [])
})

test('valid update feeds name the tag version and each signed asset of that release', () => {
  assert.deepEqual(feedProblems(feeds(), tag, has), [])
})

test('update feed problems are each reported', () => {
  const cases = [
    [
      (f) => (f['latest.yml'] = f['latest.yml'].replace(`version: ${version}`, 'version: 0.0.1')),
      /latest\.yml: version 0\.0\.1/,
    ],
    [
      (f) =>
        (f['latest.yml'] = f['latest.yml'].replace(/releaseDate: .*/, 'releaseDate: yesterday')),
      /releaseDate/,
    ],
    [
      (f) =>
        (f['latest-linux.yml'] = f['latest-linux.yml'].replace(/url: \S+\.deb/, 'url: other.deb')),
      /other\.deb is not a release asset/,
    ],
    [(f) => delete f['latest.yml'] && delete f['latest-linux.yml'], /no update feed/],
    // the Windows build wrote none: Windows apps would never hear of the release
    [(f) => delete f['latest.yml'], /no latest\.yml/],
  ]
  for (const [change, problem] of cases) {
    const f = feeds()
    change(f)
    const problems = feedProblems(f, tag, has)
    assert.ok(
      problems.some((p) => problem.test(p)),
      `${problem}: ${problems.join('; ')}`,
    )
  }
  // a package or its signature missing from the assets
  const without = (missing) => (file) => file !== missing && has(file)
  assert.ok(
    feedProblems(feeds(), tag, without(`${assets['windows-setup']}.minisig`)).some((p) =>
      /no \.minisig/.test(p),
    ),
  )
  assert.ok(
    feedProblems(feeds(), tag, without(assets['linux-appimage'])).some((p) => /is missing/.test(p)),
  )
  // the .deb is apt's or a download, never installed by the app: it needs no signature
  assert.deepEqual(feedProblems(feeds(), tag, without(`${assets['linux-deb']}.minisig`)), [])
})

test('a release of some systems needs only their feeds (the owner order: Linux first)', () => {
  const linux = feeds()
  delete linux['latest.yml']
  assert.deepEqual(feedProblems(linux, tag, has, undefined, ['linux']), [])
  assert.match(
    feedProblems(linux, tag, has, undefined, ['linux', 'windows']).join(),
    /no latest\.yml/,
  )
  const windows = feeds()
  delete windows['latest-linux.yml']
  assert.deepEqual(feedProblems(windows, tag, has, undefined, ['windows']), [])
  assert.match(feedProblems(windows, tag, has, undefined, ['linux']).join(), /no latest-linux\.yml/)
  assert.match(feedProblems(feeds(), tag, has, undefined, ['beos']).join(), /unknown system beos/)
})

test('a macOS release has no feed, only its .dmg with our signature beside it', () => {
  const dmg = assets['macos-dmg']
  const files = [dmg, `${dmg}.minisig`]
  const problemsOf = (held, f = {}) =>
    feedProblems(f, tag, (file) => held.includes(file), undefined, ['macos'])
  assert.deepEqual(problemsOf(files), [])
  assert.deepEqual(problemsOf([dmg]), [`no ${dmg}.minisig`])
  // an unsigned app cannot update itself, so a feed must not offer it one
  const feed = feeds()['latest.yml'].replaceAll(assets['windows-setup'], dmg)
  assert.match(problemsOf(files, { 'latest-mac.yml': feed }).join(), /unknown feed latest-mac\.yml/)
})

test("each feed names its own system's update package, each with a sha512 (Codex review, 2026-12-14)", () => {
  const problemsOf = (change) => {
    const f = feeds()
    change(f)
    return feedProblems(f, tag, has).join('; ')
  }
  // a Linux feed of the .deb alone: the AppImage would never hear of the release
  const debOnly = `version: ${version}\nfiles:\n  - url: ${assets['linux-deb']}\n    sha512: def==\n    size: 4\npath: ${assets['linux-deb']}\nsha512: def==\nreleaseDate: '2026-12-11T12:00:00.000Z'\n`
  assert.match(
    problemsOf((f) => (f['latest-linux.yml'] = debOnly)),
    /latest-linux\.yml: names no GladOffice-linux-x86_64\.AppImage/,
  )
  // the feeds swapped: each names another system's package
  assert.match(
    problemsOf(
      (f) => ([f['latest.yml'], f['latest-linux.yml']] = [f['latest-linux.yml'], f['latest.yml']]),
    ),
    /latest\.yml: GladOffice-linux-x86_64\.AppImage is not a windows package/,
  )
  // a package without its sha512: electron-updater could not check the download
  assert.match(
    problemsOf((f) => (f['latest.yml'] = f['latest.yml'].replace(/\n {4}sha512: ghi==/, ''))),
    /latest\.yml: GladOffice-windows-x64-setup\.exe has no sha512/,
  )
})

test("a feed's sha512 is the asset's own, or the updater refuses the download", () => {
  const digests = { [assets['linux-appimage']]: 'abc==', [assets['linux-deb']]: 'def==' }
  digests[assets['windows-setup']] = 'ghi=='
  assert.deepEqual(
    feedProblems(feeds(), tag, has, (file) => digests[file]),
    [],
  )
  digests[assets['linux-appimage']] = 'stale=='
  const problems = feedProblems(feeds(), tag, has, (file) => digests[file])
  assert.ok(
    problems.some((p) => p.includes(`${assets['linux-appimage']}: sha512 abc== is not the file's`)),
    problems.join('; '),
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
    '1.0.0-alpha.0',
    '1.0.0-alpha.0.dev.1',
    '1.0.0-alpha.0.dev.2',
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
  assert.equal(packaged[2], '1.0.0~alpha.0.dev.1')
  assert.equal(packaged[4], '1.0.0~alpha.1')
  assert.equal(packaged[10], '1.0.0')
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
