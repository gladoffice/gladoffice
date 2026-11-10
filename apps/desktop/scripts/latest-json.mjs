// SPDX-License-Identifier: Apache-2.0
// Writes the updater's latest.json for a release (docs/spec/desktop.md, Updates) from the
// signed release assets: the AppImage and the Windows installer, each with the `.sig`
// Tauri's bundler made with the updater key. A .deb is not listed: it never updates
// itself, and its check finds the version under the Linux entry.
//
//   node scripts/latest-json.mjs <assets dir> <tag> [--base <url>]
//
// --base is where the assets are downloaded from (a local test); by default the tag's
// GitHub release, whose URLs stay with that version so each signature matches its file.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RELEASE_ASSETS } from './release-assets.mjs'

/** Each updater target, with the asset that serves it. */
export const UPDATER_TARGETS = {
  'linux-x86_64': 'linux-appimage',
  'linux-x86_64-appimage': 'linux-appimage',
  'windows-x86_64': 'windows-setup',
  'windows-x86_64-nsis': 'windows-setup',
}

export function latestJson(assetsDir, tag, { base, date = new Date(), read = readFileSync } = {}) {
  const from = base ?? `https://github.com/gladoffice/gladoffice/releases/download/${tag}/`
  const platforms = {}
  for (const [target, kind] of Object.entries(UPDATER_TARGETS)) {
    const asset = RELEASE_ASSETS[kind]
    let signature
    try {
      signature = read(join(assetsDir, `${asset}.sig`), 'utf8').trim()
    } catch {
      continue // a release without that system
    }
    platforms[target] = { signature, url: new URL(asset, from).href }
  }
  if (!Object.keys(platforms).length) throw new Error(`No signed assets (*.sig) in ${assetsDir}`)
  return {
    version: tag.replace(/^v/, ''),
    notes: `GladOffice ${tag}`,
    pub_date: date.toISOString(),
    platforms,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--base')
  const base = at < 0 ? undefined : args.splice(at, 2)[1]
  const [assetsDir, tag] = args
  if (!assetsDir || !tag) {
    console.error('Usage: node scripts/latest-json.mjs <assets dir> <tag> [--base <url>]')
    process.exit(2)
  }
  console.log(JSON.stringify(latestJson(assetsDir, tag, { base }), null, 2))
}
