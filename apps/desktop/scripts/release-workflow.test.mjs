// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const workflow = read('../../../.github/workflows/desktop-release.yml')
const converter = JSON.parse(read('../converter.json'))
const pkg = workflow.slice(workflow.indexOf('\n  package:'), workflow.indexOf('\n  updates:'))
const updates = workflow.slice(workflow.indexOf('\n  updates:'))
const before = (text, a, b) => {
  const [i, j] = [text.indexOf(a), text.indexOf(b)]
  assert.ok(i >= 0, `missing ${a}`)
  assert.ok(j >= 0, `missing ${b}`)
  assert.ok(i < j, `${a} comes before ${b}`)
}

test('the release workflow builds Linux and Windows with electron-builder on release tags', () => {
  assert.match(workflow, /on:\s+push:\s+tags: \['v\*'\]/)
  assert.match(pkg, /- os: ubuntu-22\.04\s+package: --linux deb,AppImage/)
  assert.match(pkg, /- os: windows-latest\s+package: --win/)
  // macOS is Beta (its signing); the .rpm and the Flatpak too (owner decision, 2026-12-11)
  assert.doesNotMatch(pkg, /- os: macos|--mac|rpm|flatpak/i)
  assert.doesNotMatch(workflow, /tauri (build|signer)|tauri-driver|webkit2gtk|gstreamer/i)
  // bun installs without lifecycle scripts, so Electron's own download runs by hand
  before(pkg, 'node node_modules/electron/install.js', 'scripts/package.mjs')
  // the converter is downloaded, checked against its pin and handed to the web build
  assert.match(pkg, /converter\.json/)
  assert.match(pkg, /sha256sum -c/)
  before(pkg, 'GLADOFFICE_CONVERT_DIR=', 'scripts/app-web.mjs --desktop')
  before(pkg, 'scripts/app-web.mjs --desktop', 'scripts/package.mjs')
  // the addon and the engine, and the libraries the packages carry
  before(pkg, '-p gladoffice-desktop-node -p gladoffice-desktop-core', 'scripts/package.mjs')
  for (const library of ['onnxruntime', 'tesseract', 'pdfium'])
    before(pkg, `.cache/desktop-libraries/${library}`, 'scripts/package.mjs')
  assert.match(
    pkg,
    /node apps\/desktop\/scripts\/package\.mjs --out \.cache\/desktop-out \$\{\{ matrix\.package \}\} --libraries \.cache\/desktop-libraries/,
  )
  before(pkg, 'scripts/package.mjs', 'verify-deb.mjs')
  before(pkg, 'verify-deb.mjs', 'release-assets.mjs')
  before(pkg, 'release-assets.mjs', 'gh release upload')
  // latest/download links skip prereleases
  assert.doesNotMatch(workflow, /--prerelease/)
  // no code signing for Alpha
  assert.doesNotMatch(workflow, /APPLE_CERTIFICATE|CSC_LINK|signtool/)
  assert.match(converter.tag, /^assets-\d{8}$/)
  assert.match(converter.asset, /^convert-\d{8}\.tar\.gz$/)
  assert.match(converter.sha256, /^[0-9a-f]{64}$/)
})

test('the .deb keeps its debconf question, the apt install and the signed apt repository', () => {
  // package.mjs gives the .deb its question (deb-apt-source.mjs); verify-deb reads the result
  assert.match(
    pkg,
    /verify-deb\.mjs \.cache\/desktop-out\/GladOffice-linux-amd64\.deb --native-licenses \.cache\/desktop-out\/stage\/resources\/licenses/,
  )
  // the question takes its default when the package is installed for the smoke
  assert.match(
    pkg,
    /sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \.\/release-assets\/GladOffice-linux-amd64\.deb/,
  )
  assert.match(updates, /APT_GPG_PRIVATE_KEY: \$\{\{ secrets\.APT_GPG_PRIVATE_KEY \}\}/)
  assert.match(updates, /apt-repo\.mjs release-assets\/GladOffice-linux-amd64\.deb/)
  assert.match(updates, /name: gladoffice-apt-repository\s+path: dist-apt/)
  assert.doesNotMatch(read('../electron-builder.json'), /PRIVATE|untrusted comment/)
})

test('a release publishes SHA256SUMS over its final assets, after the signing', () => {
  // supply-chain audit, 2026-12-11: the packages, and the feeds and signatures when signed
  assert.match(updates, /sha256sum GladOffice-\* > SHA256SUMS/)
  assert.match(updates, /sha256sum GladOffice-\* latest\*\.yml \*\.minisig > SHA256SUMS/)
  assert.match(updates, /gh release upload "\$GITHUB_REF_NAME" SHA256SUMS --clobber/)
  before(updates, 'release-assets/latest*.yml --clobber', 'sha256sum GladOffice-*')
  // signed with the updater key and checked against the app's public key before it goes up
  assert.match(
    updates,
    /node \.\.\/apps\/desktop\/scripts\/release-assets\.mjs --sign \. SHA256SUMS/,
  )
  assert.match(
    updates,
    /minisign -V -P "\$\(node \.\.\/apps\/desktop\/scripts\/release-assets\.mjs --app-key\)" -m SHA256SUMS -x SHA256SUMS\.minisig/,
  )
  assert.match(
    updates,
    /gh release upload "\$GITHUB_REF_NAME" SHA256SUMS SHA256SUMS\.minisig --clobber/,
  )
  before(updates, 'latest*.yml *.minisig > SHA256SUMS', '--sign . SHA256SUMS')
  before(updates, '--sign . SHA256SUMS', '-m SHA256SUMS -x SHA256SUMS.minisig')
  before(updates, '-m SHA256SUMS -x SHA256SUMS.minisig', 'SHA256SUMS SHA256SUMS.minisig --clobber')
})

test('a release attests the build provenance of its packages', () => {
  assert.match(
    updates,
    /permissions:\s+attestations: write\s+contents: write\s+id-token: write\s+steps:/,
  )
  assert.match(
    updates,
    /uses: actions\/attest-build-provenance@[0-9a-f]{40} # v4\.\d+\.\d+\s+with:\s+subject-path: release-assets\/GladOffice-\*/,
  )
  before(updates, 'download-artifact', 'attest-build-provenance')
  before(updates, 'attest-build-provenance', 'release-assets.mjs --sign')
  // only the job that attests asks for an identity token
  assert.doesNotMatch(pkg, /id-token|attestations/)
})

test('a release signs each package its feeds name with minisign before the feeds go up', () => {
  // the packages go up from each system's job without the feeds: an app that saw a feed
  // before its package's signature would refuse the update
  assert.match(pkg, /gh release upload "\$GITHUB_REF_NAME" release-assets\/GladOffice-\* --clobber/)
  for (const [key, name] of Object.entries(JSON.parse(read('../release-assets.json'))))
    if (!key.startsWith('$')) assert.match(name, /^GladOffice-/)
  assert.match(updates, /needs: package/)
  // the updater key (a minisign key, as Tauri wrote it) only from secrets
  assert.match(updates, /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/)
  assert.match(
    updates,
    /TAURI_SIGNING_PRIVATE_KEY_PASSWORD: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY_PASSWORD \}\}/,
  )
  // signed as the app checks (the release's version in the trusted comment), with the key
  // the app trusts, and checked by minisign itself against the app's public key
  assert.match(updates, /node apps\/desktop\/scripts\/release-assets\.mjs --sign release-assets/)
  assert.match(updates, /apt-get install -y minisign/)
  assert.match(updates, /for signature in release-assets\/\*\.minisig; do/)
  assert.match(
    updates,
    /minisign -V -P "\$\(node apps\/desktop\/scripts\/release-assets\.mjs --app-key\)" -m "\$\{signature%\.minisig\}" -x "\$signature"/,
  )
  assert.doesNotMatch(updates, /minisign -S/)
  before(updates, '--sign release-assets', 'minisign -V')
  before(updates, 'minisign -V', 'release-check.mjs "$GITHUB_REF_NAME" --feeds release-assets')
  before(
    updates,
    'release-check.mjs "$GITHUB_REF_NAME" --feeds release-assets',
    'gh release upload "$GITHUB_REF_NAME" release-assets/*.minisig --clobber',
  )
  before(
    updates,
    'release-assets/*.minisig --clobber',
    'gh release upload "$GITHUB_REF_NAME" release-assets/latest*.yml --clobber',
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
  assert.match(pkg, /needs: gate/)
  assert.doesNotMatch(workflow, /actions: write/)
  // the owner's skip says so in the release notes
  assert.match(pkg, /SKIPPED: \$\{\{ needs\.gate\.outputs\.skipped \}\}/)
  assert.match(pkg, /Release suite skipped by owner/)
  assert.match(pkg, /--notes "\$notes"/)
  // nothing the release suite ran on the commit is rerun
  assert.doesNotMatch(workflow, /node --test|cargo test|playwright test/)
  // the tag names the app's version before anything is built
  before(pkg, 'release-check.mjs "$GITHUB_REF_NAME"', 'scripts/package.mjs')
  // the built web distribution opens Home and a file of each family, and the installed
  // Linux package starts and its page reaches the addon, before the assets are attached
  assert.match(
    pkg,
    /smoke-deploy\.mjs --main http:\/\/127\.0\.0\.1:4174\/ --only app-loads,files-open/,
  )
  assert.match(pkg, /\n\s+node apps\/desktop\/scripts\/launch-check\.mjs \/usr\/bin\/gladoffice\n/)
  for (const step of ['smoke-deploy.mjs', 'launch-check.mjs']) {
    before(pkg, 'release-assets.mjs', step)
    before(pkg, step, 'gh release upload')
  }
})

test('the release workflow packs the Store package on Windows and keeps it off the release', () => {
  // docs/spec/desktop.md, Microsoft Store package (MSIX): the unpacked Electron app
  const step = pkg.slice(pkg.indexOf('- name: Microsoft Store package'))
  assert.match(
    step,
    /if: runner\.os == 'Windows'\s+run: node apps\/desktop\/scripts\/msix\.mjs \.cache\/desktop-out\/win-unpacked msix-layout store-assets/,
  )
  before(pkg, 'scripts/package.mjs', 'scripts/msix.mjs')
  assert.match(
    pkg,
    /name: gladoffice-store-msix\s+path: store-assets\/\*\.msix\s+if-no-files-found: error/,
  )
  // the unsigned MSIX never reaches the GitHub Release (only release-assets/ is uploaded)
  assert.doesNotMatch(workflow, /gh release upload[^\n]*store-assets/)
  assert.equal(JSON.parse(read('../store.json')).asset, 'GladOffice-windows-x64.msix')
  // the release suite packs it too and registers the layout before a tag is made
  const suite = read('../../../.github/workflows/release-suite.yml')
  assert.match(
    suite,
    /scripts\/msix\.mjs \.cache\/desktop-out\/win-unpacked msix-layout store-assets/,
  )
  assert.match(
    suite,
    /AllowDevelopmentWithoutDevLicense[\s\S]*Add-AppxPackage -Register[\s\S]*Remove-AppxPackage/,
  )
})
