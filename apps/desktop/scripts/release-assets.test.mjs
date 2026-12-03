// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RELEASE_ASSETS, releaseCopies } from './release-assets.mjs'

function bundles(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-bundles-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of files) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), 'x')
  }
  return root
}

test('release asset names carry no version so the latest download links stay the same', () => {
  assert.deepEqual(RELEASE_ASSETS, {
    'linux-appimage': 'GladOffice-linux-x86_64.AppImage',
    'linux-deb': 'GladOffice-linux-amd64.deb',
    'windows-setup': 'GladOffice-windows-x64-setup.exe',
  })
  for (const name of Object.values(RELEASE_ASSETS)) assert.doesNotMatch(name, /\d+\.\d+\.\d+/)
})

test('a build copies each bundle it made to its release asset name', (t) => {
  const root = bundles(t, [
    'deb/GladOffice_0.1.0_amd64.deb',
    'appimage/GladOffice_0.1.0_amd64.AppImage',
    'appimage/build_appimage.sh',
  ])
  assert.deepEqual(releaseCopies(root, '/out'), [
    [
      join(root, 'appimage/GladOffice_0.1.0_amd64.AppImage'),
      '/out/GladOffice-linux-x86_64.AppImage',
    ],
    [join(root, 'deb/GladOffice_0.1.0_amd64.deb'), '/out/GladOffice-linux-amd64.deb'],
  ])
  const windows = bundles(t, ['nsis/GladOffice_0.1.0_x64-setup.exe'])
  assert.deepEqual(releaseCopies(windows, '/out'), [
    [join(windows, 'nsis/GladOffice_0.1.0_x64-setup.exe'), '/out/GladOffice-windows-x64-setup.exe'],
  ])
})

test('a stale second bundle or no bundle at all fails instead of picking one', (t) => {
  const two = bundles(t, ['deb/GladOffice_0.1.0_amd64.deb', 'deb/GladOffice_0.0.9_amd64.deb'])
  assert.throws(() => releaseCopies(two, '/out'), /Expected one \.deb/)
  const none = bundles(t, [])
  assert.throws(() => releaseCopies(none, '/out'), /No desktop bundles/)
})

test('the Linux package is named gladoffice and its launcher shows GladOffice', () => {
  const read = (name) => readFileSync(new URL(`../src-tauri/${name}`, import.meta.url), 'utf8')
  // Tauri names the deb package after productName in kebab case ("glad-office")
  assert.equal(JSON.parse(read('tauri.linux.conf.json')).productName, 'gladoffice')
  assert.equal(JSON.parse(read('tauri.conf.json')).app.windows[0].title, 'GladOffice')
  assert.match(read('gladoffice.desktop'), /^Name=GladOffice$/m)
})

test("the .deb recommends GStreamer's bad plugins for MP4 and H.264 clips", () => {
  // docs/spec/desktop.md, Linux media: a stock Ubuntu desktop has no H.264 or AAC element
  // until gstreamer1.0-plugins-bad is installed; apt installs Recommends by default
  const read = (name) => readFileSync(new URL(`../src-tauri/${name}`, import.meta.url), 'utf8')
  const deb = JSON.parse(read('tauri.conf.json')).bundle.linux.deb
  assert.deepEqual(deb.recommends, ['gstreamer1.0-plugins-bad'])
  assert.ok(!deb.depends.some((d) => d.includes('gstreamer')))
})

test("the installers and packages carry the owner's copyright line", () => {
  // owner decision, 2026-11-17: the installer, .deb and macOS bundle copyright (Tauri's
  // `copyright`) and the crate authors (the .deb maintainer) name the owner and the contributors
  const read = (name) => readFileSync(new URL(`../src-tauri/${name}`, import.meta.url), 'utf8')
  assert.equal(
    JSON.parse(read('tauri.conf.json')).bundle.copyright,
    '© 2026 Tom Chen & GladOffice contributors',
  )
  assert.match(read('Cargo.toml'), /^authors = \["Tom Chen & GladOffice contributors"\]$/m)
})

test("the Install dialog's download links name exactly the release assets", () => {
  // DESKTOP_DOWNLOADS (apps/web/src/install-offer.ts, docs/spec/shell.md, Install)
  const offer = readFileSync(new URL('../../web/src/install-offer.ts', import.meta.url), 'utf8')
  const linked = [...offer.matchAll(/asset: '([^']+)'/g)].map((match) => match[1]).sort()
  assert.deepEqual(linked, Object.values(RELEASE_ASSETS).sort())
})
