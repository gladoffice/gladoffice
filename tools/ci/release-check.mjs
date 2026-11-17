#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The release smoke's file checks (docs/testing/ci.md, Release gate): the tag names the
 * version the desktop app carries, and the updater's latest.json is valid for that release.
 *
 *   node tools/ci/release-check.mjs <tag> [--latest <latest.json> --assets <dir>]
 *
 * Without --latest only the versions are checked. --assets is the folder with the release
 * assets and their .sig files. Prints one PASS or FAIL line per problem set; exits 1 on any.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = (path) => readFileSync(join(root, path), 'utf8')

/** each file that holds the desktop app's version, with how to read it */
const VERSION_FILES = {
  'apps/desktop/src-tauri/tauri.conf.json': (text) => JSON.parse(text).version,
  'apps/desktop/src-tauri/Cargo.toml': (text) =>
    /^\[package\][^[]*?^version\s*=\s*"([^"]+)"/m.exec(text)?.[1],
  'apps/desktop/package.json': (text) => JSON.parse(text).version,
}

/** the updater targets latest.json may name (apps/desktop/scripts/latest-json.mjs) */
const TARGETS = ['linux-x86_64', 'linux-x86_64-appimage', 'windows-x86_64', 'windows-x86_64-nsis']

/** What is wrong with releasing `tag` from this checkout's versions; empty when nothing. */
export function versionProblems(tag) {
  const version = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag)?.[1]
  if (!version) return [`${tag} is not a version tag (v1.2.3 or v1.2.3-beta.1)`]
  const problems = []
  for (const [file, versionOf] of Object.entries(VERSION_FILES)) {
    const found = versionOf(read(file))
    if (found !== version) problems.push(`${file} says ${found}, the tag ${version}`)
  }
  return problems
}

/**
 * What is wrong with `manifest` (a parsed latest.json) for `tag`; `signatureOf(asset)` gives
 * the content of the asset's .sig file, or undefined. Empty when nothing.
 */
export function latestJsonProblems(manifest, tag, signatureOf) {
  const version = tag.replace(/^v/, '')
  const assets = Object.entries(JSON.parse(read('apps/desktop/release-assets.json')))
    .filter(([key]) => !key.startsWith('$'))
    .map(([, name]) => name)
  const problems = []
  if (manifest.version !== version) problems.push(`version ${manifest.version}, not ${version}`)
  if (
    Number.isNaN(Date.parse(manifest.pub_date)) ||
    !/^\d{4}-\d\d-\d\dT/.test(manifest.pub_date ?? '')
  )
    problems.push(`pub_date ${manifest.pub_date} is not an ISO date`)
  const platforms = Object.entries(manifest.platforms ?? {})
  if (!platforms.length) problems.push('no platforms')
  for (const [target, { signature, url } = {}] of platforms) {
    if (!TARGETS.includes(target)) problems.push(`unknown platform ${target}`)
    const path = (() => {
      try {
        return new URL(url).pathname
      } catch {
        return ''
      }
    })()
    const asset = path.split('/').pop()
    if (!assets.includes(asset)) problems.push(`${target}: ${url} is not a release asset`)
    if (!path.endsWith(`/releases/download/${tag}/${asset}`))
      problems.push(`${target}: ${url} is not the ${tag} release's`)
    if (!signature) {
      problems.push(`${target}: no signature`)
      continue
    }
    const expected = signatureOf(asset)?.trim()
    if (expected === undefined) problems.push(`${target}: no .sig file for ${asset}`)
    else if (signature !== expected)
      problems.push(`${target}: signature of ${asset} differs from its .sig file`)
  }
  return problems
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { latest: { type: 'string' }, assets: { type: 'string', default: '.' } },
  })
  const [tag] = positionals
  if (!tag) {
    console.error(
      'Usage: node tools/ci/release-check.mjs <tag> [--latest <latest.json> --assets <dir>]',
    )
    return 2
  }
  const report = (name, problems) => {
    console.log(problems.length ? `FAIL ${name}: ${problems.join('; ')}` : `PASS ${name}`)
    return problems.length === 0
  }
  let ok = report(`versions match ${tag}`, versionProblems(tag))
  if (values.latest) {
    const manifest = JSON.parse(readFileSync(values.latest, 'utf8'))
    const signatureOf = (asset) => {
      try {
        return readFileSync(join(values.assets, `${asset}.sig`), 'utf8')
      } catch {
        return undefined
      }
    }
    ok = report(`${values.latest} is valid`, latestJsonProblems(manifest, tag, signatureOf)) && ok
  }
  return ok ? 0 : 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main())
