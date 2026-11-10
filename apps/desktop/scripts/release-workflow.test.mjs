// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const workflow = read('../../../.github/workflows/desktop-release.yml')
const converter = JSON.parse(read('../converter.json'))

test('the release workflow builds Linux and Windows on release tags and uploads the named assets', () => {
  assert.match(workflow, /on:\s+push:\s+tags: \['v\*'\]/)
  assert.match(workflow, /- os: ubuntu-22\.04\s+bundles: deb,appimage/)
  assert.match(workflow, /- os: windows-latest\s+bundles: nsis/)
  assert.doesNotMatch(workflow, /- os: macos|--bundles dmg/, 'macOS is Beta')
  // the converter is downloaded, checked against its pin and handed to the build
  assert.match(workflow, /converter\.json/)
  assert.match(workflow, /sha256sum -c/)
  assert.match(workflow, /GLADOFFICE_CONVERT_DIR=/)
  assert.ok(workflow.indexOf('GLADOFFICE_CONVERT_DIR=') < workflow.indexOf('bunx tauri build'))
  assert.ok(workflow.indexOf('bunx tauri build') < workflow.indexOf('verify-deb.mjs'))
  assert.ok(workflow.indexOf('verify-deb.mjs') < workflow.indexOf('release-assets.mjs'))
  assert.ok(workflow.indexOf('release-assets.mjs') < workflow.indexOf('gh release upload'))
  // latest/download links skip prereleases
  assert.doesNotMatch(workflow, /--prerelease/)
  // unsigned for Alpha
  assert.doesNotMatch(workflow, /TAURI_SIGNING|APPLE_CERTIFICATE|CSC_LINK|signtool/)
  assert.match(converter.tag, /^assets-\d{8}$/)
  assert.match(converter.asset, /^convert-\d{8}\.tar\.gz$/)
  assert.match(converter.sha256, /^[0-9a-f]{64}$/)
})
