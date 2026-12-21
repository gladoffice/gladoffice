#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The release smoke's file checks (docs/testing/ci.md, Release gate): the tag names the
 * version the desktop app carries, and electron-updater's feeds are valid for that release.
 *
 *   node tools/ci/release-check.mjs <tag> [--previous <tag>] [--store] [--feeds <dir> [--systems linux,windows]]
 *
 * Without --feeds only the versions are checked; --previous is the newest published release,
 * which must be older than <tag>; --store, for a run that makes the Microsoft Store package,
 * also needs a version the Store can carry. --feeds is the folder with the release assets, their
 * .minisig files and the latest*.yml feeds; --systems the systems released, whose feeds it
 * must hold (default Linux and Windows). Prints one PASS or FAIL line per problem set;
 * exits 1 on any.
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { compareDebianVersions, debianVersion } from '../../apps/desktop/scripts/deb-version.mjs'
import { msixVersion } from '../../apps/desktop/scripts/msix.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (path) => readFileSync(join(root, path), 'utf8')

const packageJson = /^( {2}"version": ")([^"]+)/m
const cargoPackage = /^(\[package\][^[]*?^version\s*=\s*")([^"]+)/m
const bunLockEntry = (workspace) =>
  new RegExp(`^( {4}"${workspace}": \\{\\n {6}"name": "[^"]+",\\n {6}"version": ")([^"]+)`, 'm')
const cargoLockEntry = (name) => new RegExp(`^(name = "${name}"\\nversion = ")([^"]+)`, 'm')

/**
 * Every place that holds the release's version, by label: its file and a pattern whose second
 * group is the version (`version:set` writes there, release-check and `check:versions` read
 * it). The shell's About page (root package.json through apps/web/config/build-version.ts),
 * the web and CLI packages, the connector install scripts the site serves, the desktop app
 * (its crates and package, whose version electron-builder gives the packages) and the
 * lockfiles' entries for those workspaces and crates. apps/mobile is left out: the Tauri phone
 * app is not part of the release and keeps its own version.
 * @type {Record<string, [file: string, pattern: RegExp]>}
 */
export const VERSION_FILES = {
  'package.json': ['package.json', packageJson],
  'apps/web/package.json': ['apps/web/package.json', packageJson],
  'packages/cli/package.json': ['packages/cli/package.json', packageJson],
  'packages/cli/connector/install.sh': [
    'packages/cli/connector/install.sh',
    /^(GLADOFFICE_VERSION=")([^"]+)/m,
  ],
  'packages/cli/connector/install.ps1': [
    'packages/cli/connector/install.ps1',
    /^(\$GladOfficeVersion = ')([^']+)/m,
  ],
  'apps/desktop/package.json': ['apps/desktop/package.json', packageJson],
  'apps/desktop/native/core/Cargo.toml': ['apps/desktop/native/core/Cargo.toml', cargoPackage],
  'apps/desktop/native/node/Cargo.toml': ['apps/desktop/native/node/Cargo.toml', cargoPackage],
  'apps/desktop/native/Cargo.lock (gladoffice-desktop-core)': [
    'apps/desktop/native/Cargo.lock',
    cargoLockEntry('gladoffice-desktop-core'),
  ],
  'apps/desktop/native/Cargo.lock (gladoffice-desktop-node)': [
    'apps/desktop/native/Cargo.lock',
    cargoLockEntry('gladoffice-desktop-node'),
  ],
  // the npm CLI's addon, whose version the CLI checks before it loads it (native-compute.md,
  // The command line)
  'apps/desktop/native/cli/Cargo.toml': ['apps/desktop/native/cli/Cargo.toml', cargoPackage],
  'apps/desktop/native/Cargo.lock (gladoffice-cli-native)': [
    'apps/desktop/native/Cargo.lock',
    cargoLockEntry('gladoffice-cli-native'),
  ],
  'bun.lock (gladoffice)': ['bun.lock', bunLockEntry('packages/cli')],
  'bun.lock (@gladoffice/web)': ['bun.lock', bunLockEntry('apps/web')],
  'bun.lock (@gladoffice/desktop)': ['bun.lock', bunLockEntry('apps/desktop')],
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
 * What is wrong with releasing `tag` from this checkout's versions; empty when nothing.
 * `previous` is the newest release already published (its tag), which the updater must see
 * as older. `store`: the run makes the Microsoft Store package, whose four-part version takes
 * fewer forms than a tag (no tester build). `readFile` reads a repository path (tests pass
 * their own).
 * @param {string} tag
 * @param {{ previous?: string, store?: boolean, readFile?: (path: string) => string }} [options]
 * @returns {string[]}
 */
export function versionProblems(tag, { previous, store = false, readFile = read } = {}) {
  const version = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag)?.[1]
  if (!version) return [`${tag} is not a version tag (v1.2.3 or v1.2.3-beta.1)`]
  const problems = []
  for (const [label, [file, pattern]] of Object.entries(VERSION_FILES)) {
    const found = pattern.exec(readFile(file))?.[2]
    if (found !== version) problems.push(`${label} says ${found}, the tag ${version}`)
  }
  // the Microsoft Store's four-part version (docs/spec/desktop.md, Microsoft Store package)
  if (store)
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

/** electron-updater's feed for each system: Linux the AppImage's, Windows NSIS's, macOS the .zip's. */
const SYSTEM_FEEDS = { linux: 'latest-linux.yml', windows: 'latest.yml', macos: 'latest-mac.yml' }

/**
 * What is wrong with electron-updater's feeds (`{ 'latest.yml': text, … }`) for `tag`; `has(file)`
 * says whether the assets folder holds a file, `digest(file)` its SHA-512 in base64. Each
 * package a feed names must be a release asset with the feed's sha512, and each the app installs
 * itself its minisign signature beside it (docs/spec/desktop-electron.md, Updates); each of
 * `systems`, the systems this run released, needs its feed. Empty when nothing.
 */
export function feedProblems(feeds, tag, has, digest, systems = ['linux', 'windows']) {
  const version = tag.replace(/^v/, '')
  const listed = Object.entries(JSON.parse(read('apps/desktop/release-assets.json'))).filter(
    ([key]) => !key.startsWith('$'),
  )
  const assets = listed.map(([, name]) => name)
  const installed = listed
    .filter(([key]) => ['linux-appimage', 'windows-setup'].includes(key))
    .map(([, name]) => name)
  const entries = Object.entries(feeds)
  if (!entries.length) return ['no update feed (latest*.yml)']
  const problems = []
  for (const system of systems) {
    const feed = SYSTEM_FEEDS[system]
    if (!feed) problems.push(`unknown system ${system}`)
    else if (!(feed in feeds))
      problems.push(`no ${feed}: that system's apps would not hear of the release`)
  }
  for (const [feed, text] of entries) {
    const found = /^version: (\S+)$/m.exec(text)?.[1]
    if (found !== version) problems.push(`${feed}: version ${found}, not ${version}`)
    const date = /^releaseDate: '?([^'\n]+)'?$/m.exec(text)?.[1] ?? ''
    if (!/^\d{4}-\d\d-\d\dT/.test(date) || Number.isNaN(Date.parse(date)))
      problems.push(`${feed}: releaseDate ${date} is not an ISO date`)
    const named = new Set([...text.matchAll(/(?:url|path): (\S+)/g)].map(([, file]) => file))
    if (!named.size) problems.push(`${feed}: names no package`)
    // a feed names its own system's packages, the one the app installs among them
    const system = Object.keys(SYSTEM_FEEDS).find((key) => SYSTEM_FEEDS[key] === feed)
    const own = listed.filter(([key]) => key.startsWith(`${system}-`)).map(([, name]) => name)
    const update = own.find((name) => installed.includes(name))
    if (update && !named.has(update)) problems.push(`${feed}: names no ${update}`)
    const unhashed = new Set(
      [...text.matchAll(/(?:url|path): (\S+)\n(?!\s*sha512: \S)/g)].map(([, file]) => file),
    )
    for (const file of named) {
      if (!assets.includes(file)) problems.push(`${feed}: ${file} is not a release asset`)
      else if (system && !own.includes(file))
        problems.push(`${feed}: ${file} is not a ${system} package`)
      else if (!has(file)) problems.push(`${feed}: ${file} is missing`)
      else if (installed.includes(file) && !has(`${file}.minisig`))
        problems.push(`${feed}: ${file} has no .minisig`)
      if (unhashed.has(file)) problems.push(`${feed}: ${file} has no sha512`)
    }
    if (digest)
      for (const [, file, sha512] of text.matchAll(/(?:url|path): (\S+)\n\s*sha512: (\S+)/g))
        if (assets.includes(file) && has(file) && digest(file) !== sha512)
          problems.push(`${feed}: ${file}: sha512 ${sha512} is not the file's`)
  }
  return problems
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      feeds: { type: 'string' },
      previous: { type: 'string' },
      store: { type: 'boolean', default: false },
      systems: { type: 'string', default: 'linux,windows' },
    },
  })
  const [tag] = positionals
  if (!tag) {
    console.error(
      'Usage: node tools/ci/release-check.mjs <tag> [--previous <tag>] [--store] [--feeds <dir> [--systems linux,windows]]',
    )
    return 2
  }
  const report = (name, problems) => {
    console.log(problems.length ? `FAIL ${name}: ${problems.join('; ')}` : `PASS ${name}`)
    return problems.length === 0
  }
  let ok = report(
    `versions match ${tag}`,
    versionProblems(tag, { previous: values.previous, store: values.store }),
  )
  const dir = values.feeds
  if (dir) {
    const files = new Set(readdirSync(dir))
    const feeds = Object.fromEntries(
      [...files]
        .filter((name) => /^latest(?:-linux|-mac)?\.yml$/.test(name))
        .map((name) => [name, readFileSync(join(dir, name), 'utf8')]),
    )
    const digest = (file) =>
      createHash('sha512')
        .update(readFileSync(join(dir, file)))
        .digest('base64')
    const systems = values.systems.split(',').filter(Boolean)
    const problems = feedProblems(feeds, tag, (file) => files.has(file), digest, systems)
    ok = report(`the update feeds in ${dir} are valid`, problems) && ok
  }
  return ok ? 0 : 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main())
