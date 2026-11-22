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
  // no code signing for Alpha
  assert.doesNotMatch(workflow, /APPLE_CERTIFICATE|CSC_LINK|signtool/)
  assert.match(converter.tag, /^assets-\d{8}$/)
  assert.match(converter.asset, /^convert-\d{8}\.tar\.gz$/)
  assert.match(converter.sha256, /^[0-9a-f]{64}$/)
})

test('a release signs its update packages, publishes latest.json and builds the signed apt repository', () => {
  // the updater key comes from secrets and only turns on the signed update artifacts
  assert.match(
    workflow,
    /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/,
  )
  assert.match(
    workflow,
    /TAURI_SIGNING_PRIVATE_KEY_PASSWORD: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY_PASSWORD \}\}/,
  )
  assert.match(workflow, /"createUpdaterArtifacts":true/)
  // the .deb gets its debconf question before it is checked and renamed
  assert.ok(workflow.indexOf('deb-apt-source.mjs') < workflow.indexOf('verify-deb.mjs'))
  const updates = workflow.slice(workflow.indexOf('\n  updates:'))
  assert.match(updates, /needs: package/)
  assert.match(updates, /latest-json\.mjs release-assets "\$GITHUB_REF_NAME" > latest\.json/)
  assert.match(updates, /gh release upload "\$GITHUB_REF_NAME" latest\.json --clobber/)
  assert.match(updates, /APT_GPG_PRIVATE_KEY: \$\{\{ secrets\.APT_GPG_PRIVATE_KEY \}\}/)
  assert.match(updates, /apt-repo\.mjs release-assets\/GladOffice-linux-amd64\.deb/)
  assert.match(updates, /name: gladoffice-apt-repository\s+path: dist-apt/)
  // no private key ever lands in the repository
  assert.doesNotMatch(
    read('../src-tauri/tauri.conf.json'),
    /PRIVATE|untrusted comment: rsign encrypted/,
  )
})

test('a release passes the release gate first and is smoke-tested before it is attached', () => {
  const gate = read('../../../.github/workflows/release-gate.yml')
  // the gate is a reusable workflow that only reads runs: it starts no suite
  assert.match(gate, /on:\s+workflow_call:/)
  assert.match(gate, /node tools\/ci\/release-gate\.mjs HEAD/)
  assert.match(gate, /actions: read/)
  assert.doesNotMatch(gate, /actions: write|contents: write|secrets\.|dispatches/)
  assert.match(gate, /value: \$\{\{ jobs\.gate\.outputs\.skipped \}\}/)
  // the release calls it for tags, and builds nothing before it passes
  assert.match(
    workflow,
    /\n {2}gate:\s+if: startsWith\(github\.ref, 'refs\/tags\/'\)\s+uses: \.\/\.github\/workflows\/release-gate\.yml/,
  )
  const pkg = workflow.slice(workflow.indexOf('\n  package:'), workflow.indexOf('\n  updates:'))
  assert.match(pkg, /needs: gate/)
  assert.doesNotMatch(workflow, /actions: write/)
  // the owner's skip says so in the release notes
  assert.match(pkg, /SKIPPED: \$\{\{ needs\.gate\.outputs\.skipped \}\}/)
  assert.match(pkg, /Release suite skipped by owner/)
  assert.match(pkg, /--notes "\$notes"/)
  // nothing the release suite ran on the commit is rerun
  assert.doesNotMatch(workflow, /node --test|cargo test/)
  // the tag names the app's version before anything is built
  assert.ok(pkg.indexOf('release-check.mjs "$GITHUB_REF_NAME"') < pkg.indexOf('bunx tauri build'))
  // the built web distribution opens Home and a file of each family, and the installed
  // Linux package launches, before the assets are attached
  assert.match(
    pkg,
    /smoke-deploy\.mjs --main http:\/\/127\.0\.0\.1:4174\/ --only app-loads,files-open/,
  )
  assert.match(pkg, /apt-get install -y \.\/release-assets\/GladOffice-linux-amd64\.deb/)
  assert.match(pkg, /xvfb-run .*smoke\.mjs \/usr\/bin\/gladoffice/s)
  for (const step of ['smoke-deploy.mjs', 'scripts/smoke.mjs'])
    assert.ok(
      pkg.indexOf('release-assets.mjs') < pkg.indexOf(step) &&
        pkg.indexOf(step) < pkg.indexOf('gh release upload'),
      step,
    )
  // latest.json is checked before it is uploaded
  const updates = workflow.slice(workflow.indexOf('\n  updates:'))
  const check = updates.indexOf(
    'release-check.mjs "$GITHUB_REF_NAME" --latest latest.json --assets release-assets',
  )
  assert.ok(
    check > updates.indexOf('latest-json.mjs') && check < updates.indexOf('latest.json --clobber'),
  )
})
