#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The Homebrew cask of one published release (docs/spec/desktop.md, Homebrew): the template
// homebrew/gladoffice.rb with the version and the AppImage's hash from the release's SHA256SUMS.
//
//   node apps/desktop/scripts/homebrew-cask.mjs <version> <SHA256SUMS> > gladoffice.rb
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { RELEASE_ASSETS } from './release-assets.mjs'

const TEMPLATE = new URL('../homebrew/gladoffice.rb', import.meta.url)

/** `version` is without the tag's v; `sums` is the text of SHA256SUMS. */
export function homebrewCask(version, sums) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(version))
    throw new Error(`Not a version: ${version}`)
  const asset = RELEASE_ASSETS['linux-appimage']
  const sha256 = sums
    .split(/\r?\n/)
    .map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line))
    .find((match) => match?.[2] === asset)?.[1]
  if (!sha256) throw new Error(`SHA256SUMS does not list ${asset}: a release without Linux`)
  return readFileSync(TEMPLATE, 'utf8')
    .replace('{{version}}', version)
    .replace('{{sha256}}', sha256)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, sums] = process.argv.slice(2)
  if (!version || !sums) {
    console.error('Usage: homebrew-cask.mjs <version> <SHA256SUMS>')
    process.exit(2)
  }
  process.stdout.write(homebrewCask(version, readFileSync(sums, 'utf8')))
}
