#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The release smoke's file checks (docs/testing/ci.md, Release gate): the tag names the
 * version the desktop app carries, and electron-updater's feeds are valid for that release.
 *
 *   node tools/ci/release-check.mjs <tag> [--previous <tag>] [--feeds <dir>]
 *
 * Without --feeds only the versions are checked; --previous is the newest published release,
 * which must be older than <tag>. --feeds is the folder with the release assets, their
 * .minisig files and the latest*.yml feeds. Prints one PASS or FAIL line per problem set;
 * exits 1 on any.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { compareDebianVersions, debianVersion } from '../../apps/desktop/scripts/deb-version.mjs'
import { msixVersion } from '../../apps/desktop/scripts/msix.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (path) => readFileSync(join(root, path), 'utf8')

/**
 * Each file that holds the release's version, with how to read it: the shell's About page
 * (root package.json through apps/web/config/build-version.ts), the web and CLI packages,
 * and the desktop app (its Tauri config, crates, lockfile entries and package).
 */
const VERSION_FILES = {
  'package.json': (text) => JSON.parse(text).version,
  'apps/web/package.json': (text) => JSON.parse(text).version,
  'packages/cli/package.json': (text) => JSON.parse(text).version,
  'apps/desktop/src-tauri/tauri.conf.json': (text) => JSON.parse(text).version,
  'apps/desktop/src-tauri/Cargo.toml': (text) =>
    /^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(text)?.[1],
  'apps/desktop/src-tauri/Cargo.lock': (text) =>
    /^name = "gladoffice-desktop"\nversion = "([^"]+)"/m.exec(text)?.[1],
  'apps/desktop/native/core/Cargo.toml': (text) =>
    /^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(text)?.[1],
  'apps/desktop/native/node/Cargo.toml': (text) =>
    /^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(text)?.[1],
  'apps/desktop/native/Cargo.lock': (text) =>
    /^name = "gladoffice-desktop-core"\nversion = "([^"]+)"/m.exec(text)?.[1],
  'apps/desktop/package.json': (text) => JSON.parse(text).version,
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/**
 * Semantic-version precedence (semver.org, 11), as the desktop updater compares (the Rust
 * `semver` crate in tauri-plugin-updater and apps/desktop/native/core/src/updates.rs): below
 * zero when `a` is older than `b`. 1.0.0-alpha.1 < 1.0.0-alpha.2 < 1.0.0-alpha.10 <
 * 1.0.0-beta.1 < 1.0.0. Throws on a version that is not semver.
 */
export function compareVersions(a, b) {
  const [pa, pb] = [a, b].map((version) => {
    const match = SEMVER.exec(version)
    if (!match) throw new Error(`${version} is not a semantic version`)
    return match
  })
  for (let i = 1; i <= 3; i++) if (+pa[i] !== +pb[i]) return +pa[i] - +pb[i]
  if (!pa[4] || !pb[4]) return (pa[4] ? -1 : 0) - (pb[4] ? -1 : 0)
  const [ia, ib] = [pa[4].split('.'), pb[4].split('.')]
  for (let i = 0; i < Math.min(ia.length, ib.length); i++) {
    const [x, y] = [ia[i], ib[i]]
    const [nx, ny] = [/^\d+$/.test(x), /^\d+$/.test(y)]
    if (nx && ny && +x !== +y) return +x - +y
    if (nx !== ny) return nx ? -1 : 1
    if (!nx && x !== y) return x < y ? -1 : 1
  }
  return ia.length - ib.length
}

/**
 * The Windows installers' version rules: NSIS takes any semver (the bundler writes
 * `major.minor.patch.0` into VIProductVersion and drops the pre-release), but an MSI needs a
 * numeric `major.minor.patch[.build]`, so a pre-release builds an MSI only with a numeric
 * `bundle.windows.wix.version`. Empty when nothing is wrong.
 */
export function windowsInstallerProblems(config) {
  const version = config.version
  const targets = config.bundle?.targets
  const msi = targets === 'all' || (Array.isArray(targets) && targets.includes('msi'))
  if (!msi || /^\d+\.\d+\.\d+$/.test(version)) return []
  const wix = config.bundle?.windows?.wix?.version
  if (wix && /^\d{1,3}\.\d{1,3}\.\d{1,5}(\.\d{1,5})?$/.test(wix)) return []
  return [`the MSI target needs a numeric bundle.windows.wix.version (e.g. 1.0.0.1) for ${version}`]
}

/**
 * What is wrong with releasing `tag` from this checkout's versions; empty when nothing.
 * `previous` is the newest release already published (its tag), which the updater must see
 * as older. `readFile` reads a repository path (tests pass their own).
 * @param {string} tag
 * @param {{ previous?: string, readFile?: (path: string) => string }} [options]
 * @returns {string[]}
 */
export function versionProblems(tag, { previous, readFile = read } = {}) {
  const version = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag)?.[1]
  if (!version) return [`${tag} is not a version tag (v1.2.3 or v1.2.3-beta.1)`]
  const problems = []
  for (const [file, versionOf] of Object.entries(VERSION_FILES)) {
    const found = versionOf(readFile(file))
    if (found !== version) problems.push(`${file} says ${found}, the tag ${version}`)
  }
  problems.push(
    ...windowsInstallerProblems(JSON.parse(readFile('apps/desktop/src-tauri/tauri.conf.json'))),
  )
  // the Microsoft Store's four-part version (docs/spec/desktop.md, Microsoft Store package)
  try {
    msixVersion(version)
  } catch (error) {
    problems.push(/** @type {Error} */ (error).message)
  }
  const before = previous?.replace(/^v/, '')
  if (before && SEMVER.test(before) && compareVersions(version, before) <= 0)
    problems.push(`${version} is not newer than the published ${before}: no updater offers it`)
  // the .deb carries Debian's form (1.0.0~alpha.1), which apt must rank above the last one
  if (
    before &&
    SEMVER.test(before) &&
    compareDebianVersions(debianVersion(version), debianVersion(before)) <= 0
  )
    problems.push(
      `the package ${debianVersion(version)} is not newer than ${debianVersion(before)} for apt`,
    )
  return problems
}

/**
 * What is wrong with electron-updater's feeds (`{ 'latest.yml': text, … }`) for `tag`; `has(file)`
 * says whether the assets folder holds a file. Each package a feed names must be a release asset
 * with its minisign signature beside it (docs/spec/desktop-electron.md, Updates). Empty when nothing.
 */
export function feedProblems(feeds, tag, has) {
  const version = tag.replace(/^v/, '')
  const assets = Object.entries(JSON.parse(read('apps/desktop/release-assets.json')))
    .filter(([key]) => !key.startsWith('$'))
    .map(([, name]) => name)
  const entries = Object.entries(feeds)
  if (!entries.length) return ['no update feed (latest*.yml)']
  const problems = []
  for (const [feed, text] of entries) {
    const found = /^version: (\S+)$/m.exec(text)?.[1]
    if (found !== version) problems.push(`${feed}: version ${found}, not ${version}`)
    const date = /^releaseDate: '?([^'\n]+)'?$/m.exec(text)?.[1] ?? ''
    if (!/^\d{4}-\d\d-\d\dT/.test(date) || Number.isNaN(Date.parse(date)))
      problems.push(`${feed}: releaseDate ${date} is not an ISO date`)
    const named = new Set([...text.matchAll(/(?:url|path): (\S+)/g)].map(([, file]) => file))
    if (!named.size) problems.push(`${feed}: names no package`)
    for (const file of named) {
      if (!assets.includes(file)) problems.push(`${feed}: ${file} is not a release asset`)
      else if (!has(file)) problems.push(`${feed}: ${file} is missing`)
      else if (!has(`${file}.minisig`)) problems.push(`${feed}: ${file} has no .minisig`)
    }
  }
  return problems
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      feeds: { type: 'string' },
      previous: { type: 'string' },
    },
  })
  const [tag] = positionals
  if (!tag) {
    console.error('Usage: node tools/ci/release-check.mjs <tag> [--previous <tag>] [--feeds <dir>]')
    return 2
  }
  const report = (name, problems) => {
    console.log(problems.length ? `FAIL ${name}: ${problems.join('; ')}` : `PASS ${name}`)
    return problems.length === 0
  }
  let ok = report(`versions match ${tag}`, versionProblems(tag, { previous: values.previous }))
  if (values.feeds) {
    const files = new Set(readdirSync(values.feeds))
    const feeds = Object.fromEntries(
      [...files]
        .filter((name) => /^latest(?:-linux|-mac)?\.yml$/.test(name))
        .map((name) => [name, readFileSync(join(values.feeds, name), 'utf8')]),
    )
    const problems = feedProblems(feeds, tag, (file) => files.has(file))
    ok = report(`the update feeds in ${values.feeds} are valid`, problems) && ok
  }
  return ok ? 0 : 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main())
