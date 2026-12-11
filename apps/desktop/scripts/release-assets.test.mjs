// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  APP_PUBLIC_KEY,
  RELEASE_ASSETS,
  minisign,
  signRelease,
  publicKeyOf,
  readSecretKey,
  releaseCopies,
  signUpdates,
} from './release-assets.mjs'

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

test('a build copies its packages and the update feeds', (t) => {
  const root = bundles(t, [
    'GladOffice-linux-x86_64.AppImage',
    'GladOffice-linux-amd64.deb',
    'linux-unpacked/gladoffice',
    'builder-debug.yml',
  ])
  writeFileSync(
    join(root, 'latest-linux.yml'),
    'version: 1.0.0\nfiles:\n  - url: GladOffice-linux-x86_64.AppImage\npath: GladOffice-linux-x86_64.AppImage\n',
  )
  assert.deepEqual(releaseCopies(root, '/out'), [
    [join(root, 'GladOffice-linux-x86_64.AppImage'), '/out/GladOffice-linux-x86_64.AppImage'],
    [join(root, 'GladOffice-linux-amd64.deb'), '/out/GladOffice-linux-amd64.deb'],
    [join(root, 'latest-linux.yml'), '/out/latest-linux.yml'],
  ])
})

// made by the minisign crate (an encrypted key, as Tauri's signer made the updater key);
// native/core/src/updates.rs checks the signature below with its public half
const TEST_KEY = [
  'untrusted comment: rsign encrypted secret key',
  'RWRTY0Iyzaf0yXFI/ofLeRM+6osdGeRcVYifGoqM+SsUoTu/so8AABAAAAAAAAAAAAIAAAAARrPPX4sV2xnmrC9tgWBlF4NVdrxjh5WpOQFhgkyIs5lH4j8EWLKTo+BFnWBJpOAqIFQXesN6W2wU7TR2Zt1D3Ls1mBDP5vbGctzHKcQCFEKHi+8igFVu7iU04iNCb2tETaPus12CpZQ=',
  '',
].join('\n')
const TEST_PUBLIC_KEY = 'RWTJzzdV8yY/J6eK3BI9mLvOhkrtrhvbc7+LVhw99lB6IEjp10R1CVYj'

test('the update packages are signed with the updater key as minisign signs', (t) => {
  // the secret as Tauri's signer printed it: the key file in base64
  const key = readSecretKey(Buffer.from(TEST_KEY).toString('base64'), 'test-password')
  assert.equal(publicKeyOf(key), TEST_PUBLIC_KEY)
  assert.throws(() => readSecretKey(TEST_KEY, 'wrong'), /password is wrong/)
  assert.equal(
    minisign(
      Buffer.from('GladOffice update'),
      'update.bin',
      '1.1.0',
      key,
      new Date(1_800_000_000_000),
    ),
    [
      'untrusted comment: signature from the GladOffice updater key',
      'RUTJzzdV8yY/J5cmIktbwQgxogsClLRZ7msvziDmVfnFM1FBUBwq2sONIQK1SSP1GhfXmdCzRp1P9/c3klaUTZf6QlBarWpURQc=',
      'trusted comment: timestamp:1800000000\tfile:update.bin\tversion:1.1.0\thashed',
      '7sLWrl67xDM8+D2YoUfy9YSHooVFfHeH30FWgXJYbOr+pQNhrT9ao/Kzkow/D+nIcMviFHfe13PvUl4Na/EWAg==',
      '',
    ].join('\n'),
  )
  // only the packages the app installs itself: the .deb is apt's or a download
  const root = bundles(t, ['GladOffice-linux-x86_64.AppImage', 'GladOffice-linux-amd64.deb'])
  assert.deepEqual(signUpdates(root, '1.1.0', key), ['GladOffice-linux-x86_64.AppImage.minisig'])
  assert.match(
    readFileSync(join(root, 'GladOffice-linux-x86_64.AppImage.minisig'), 'utf8'),
    /^untrusted comment: .*\nRUTJzzdV8yY\/J[^\n]+\ntrusted comment: timestamp:\d+\tfile:GladOffice-linux-x86_64\.AppImage\tversion:1\.1\.0\thashed\n/,
  )
})

test('a release is signed only with the key whose public half the app carries', (t) => {
  // native/core/src/updates.rs's PUBLIC_KEY, as minisign writes a public key
  assert.match(APP_PUBLIC_KEY, /^RW[A-Za-z0-9+/]{54}$/)
  const root = bundles(t, ['GladOffice-linux-x86_64.AppImage'])
  const secret = Buffer.from(TEST_KEY).toString('base64')
  // another valid key in the secret: installed apps would refuse every update
  assert.throws(
    () => signRelease(root, secret, 'test-password', '1.1.0'),
    /not the key the app trusts/,
  )
  assert.deepEqual(signRelease(root, secret, 'test-password', '1.1.0', TEST_PUBLIC_KEY), [
    'GladOffice-linux-x86_64.AppImage.minisig',
  ])
})

test('a feed naming another file, or no package at all, fails', (t) => {
  const stale = bundles(t, ['GladOffice-windows-x64-setup.exe'])
  writeFileSync(join(stale, 'latest.yml'), 'path: GladOffice-Setup-1.0.0.exe\n')
  assert.throws(() => releaseCopies(stale, '/out'), /names GladOffice-Setup-1\.0\.0\.exe/)
  const none = bundles(t, ['GladOffice_0.1.0_amd64.deb'])
  assert.throws(() => releaseCopies(none, '/out'), /No desktop packages/)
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
