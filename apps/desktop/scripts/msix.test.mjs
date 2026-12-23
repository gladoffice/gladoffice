// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appConfig,
  appxManifest,
  checkPackage,
  makeappxPath,
  msixLayout,
  msixVersion,
  storeIdentity,
} from './msix.mjs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
// a version the Store takes, not the checkout's: a tester build (1.0.0-alpha.0.dev.4) has none
const config = { ...appConfig(), version: '1.0.0-alpha.1' }
const store = JSON.parse(read('../store.json'))
const manifest = appxManifest(config, store)
const all = (pattern) => [...manifest.matchAll(pattern)].map((match) => match.slice(1))

test('the Store package names every file type the installers open', () => {
  const associations = all(
    /<uap:FileTypeAssociation Name="([^"]+)">\s*<uap:DisplayName>([^<]+)<\/uap:DisplayName>\s*<uap:SupportedFileTypes>([\s\S]*?)<\/uap:SupportedFileTypes>/g,
  ).map(([name, displayName, types]) => ({
    name,
    displayName,
    types: [
      ...types.matchAll(/<uap:FileType ContentType="([^"]+)">\.([^<]+)<\/uap:FileType>/g),
    ].map(([, mime, ext]) => [ext, mime]),
  }))
  assert.deepEqual(
    associations,
    config.fileAssociations.map((entry) => ({
      name: entry.ext[0],
      displayName: entry.name,
      // the manifest schema takes lower-case MIME types only (macroEnabled -> macroenabled)
      types: entry.ext.map((ext) => [ext, entry.mimeType.toLowerCase()]),
    })),
  )
  // Windows hands the opened file to the app on its command line
  assert.match(
    manifest,
    /<Application Id="GladOffice" Executable="gladoffice\.exe" EntryPoint="Windows\.FullTrustApplication">/,
  )
  assert.equal(config.executableName, 'gladoffice')
})

test('the Store package asks for full trust only and lists every interface language', () => {
  assert.deepEqual(all(/<(?:\w+:)?Capability Name="([^"]+)"/g).flat(), ['runFullTrust'])
  assert.match(manifest, /<rescap:Capability Name="runFullTrust"\/>/)
  assert.match(
    manifest,
    /<TargetDeviceFamily Name="Windows\.Desktop" MinVersion="10\.0\.17763\.0" MaxVersionTested="10\.0\.26100\.0"\/>/,
  )
  const languages = all(/<Resource Language="([^"]+)"\/>/g).flat()
  assert.deepEqual(languages, store.languages)
  assert.equal(languages[0], 'en-US')
  // the same languages, in the same order, as the language menu (@gladoffice/i18n)
  const i18n = read('../../../packages/i18n/src/index.ts')
  const langs = [
    .../export const LANGS[^=]*= \[([^\]]+)\]/.exec(i18n)[1].matchAll(/'([^']+)'/g),
  ].map((match) => match[1])
  const tags = Object.fromEntries(
    [.../const HTML_LANGS[^{]*\{([^}]+)\}/.exec(i18n)[1].matchAll(/'?([\w-]+)'?: '([^']+)'/g)].map(
      (match) => [match[1], match[2]],
    ),
  )
  assert.equal(langs.length, 21)
  assert.deepEqual(
    languages,
    langs.map((lang) => tags[lang]),
  )
  // what the Store shows next to the logos
  assert.match(manifest, /<DisplayName>GladOffice<\/DisplayName>/)
  assert.ok(manifest.includes(`Description="${config.description}"`))
  assert.match(manifest, /ProcessorArchitecture="x64"/)
})

test('the Store package version ranks pre-releases below their release', () => {
  assert.equal(msixVersion('1.0.0-alpha.1'), '1.0.1.0')
  assert.equal(msixVersion('1.0.0-beta.2'), '1.0.302.0')
  assert.equal(msixVersion('1.0.0-rc.1'), '1.0.601.0')
  assert.equal(msixVersion('1.0.0'), '1.0.999.0')
  assert.equal(msixVersion('1.0.1'), '1.0.1999.0')
  assert.equal(msixVersion('2.3.64'), '2.3.64999.0')
  const order = [
    '1.0.0-alpha.1',
    '1.0.0-alpha.2',
    '1.0.0-alpha.299',
    '1.0.0-beta.1',
    '1.0.0-rc.1',
    '1.0.0',
    '1.0.1-alpha.1',
    '1.0.1',
    '1.1.0-alpha.1',
    '2.0.0',
  ].map(msixVersion)
  const numbers = (version) => version.split('.').map(Number)
  for (let i = 1; i < order.length; i++) {
    const [a, b] = [numbers(order[i - 1]), numbers(order[i])]
    const difference = a.map((part, k) => b[k] - part).find((value) => value !== 0)
    assert.ok(difference > 0, `${order[i - 1]} < ${order[i]}`)
  }
  for (const version of order) {
    const parts = numbers(version)
    assert.ok(parts[0] > 0 && parts.every((part) => part <= 65535) && parts[3] === 0, version)
  }
  for (const bad of [
    '0.1.0',
    '1.0.65',
    '1.0.0-alpha.0',
    '1.0.0-alpha.300',
    '1.0.0-preview.1',
    '1.0',
  ])
    assert.throws(() => msixVersion(bad), /Store version/, bad)
  assert.match(
    manifest,
    new RegExp(`Version="${msixVersion(config.version).replaceAll('.', '\\.')}"`),
  )
})

test('the Store package takes its identity from Partner Center or a check identity', () => {
  assert.deepEqual(storeIdentity({ identityName: '', publisher: '', publisherDisplayName: '' }), {
    name: 'GladOffice.Check',
    publisher: 'CN=GladOffice Check',
    publisherDisplayName: 'GladOffice',
    check: true,
  })
  const filled = {
    identityName: '12345TomChen.GladOffice',
    publisher: 'CN=1A2B3C4D-1111-2222-3333-444455556666',
    publisherDisplayName: 'Tom Chen',
  }
  assert.deepEqual(storeIdentity(filled), {
    name: filled.identityName,
    publisher: filled.publisher,
    publisherDisplayName: 'Tom Chen',
    check: false,
  })
  const own = appxManifest(config, { ...store, ...filled })
  assert.match(
    own,
    /<Identity Name="12345TomChen\.GladOffice" Publisher="CN=1A2B3C4D-1111-2222-3333-444455556666" Version="[\d.]+" ProcessorArchitecture="x64"\/>/,
  )
  assert.match(own, /<PublisherDisplayName>Tom Chen<\/PublisherDisplayName>/)
  // a partly filled identity is a mistake, not a check build
  assert.throws(() => storeIdentity({ ...filled, publisher: '' }), /store\.json/)
  // XML special characters in a display name are escaped
  assert.match(
    appxManifest(config, { ...store, ...filled, publisherDisplayName: 'A & B' }),
    /<PublisherDisplayName>A &amp; B<\/PublisherDisplayName>/,
  )
})

test('a check build of a tester version gets a stand-in version and never the Store identity', () => {
  const filled = {
    ...store,
    identityName: '12345TomChen.GladOffice',
    publisher: 'CN=1A2B3C4D-1111-2222-3333-444455556666',
    publisherDisplayName: 'Tom Chen',
  }
  const tester = checkPackage({ ...config, version: '1.0.0-alpha.0.dev.2' }, filled)
  assert.equal(msixVersion(tester.config.version), '1.0.1.0')
  assert.equal(storeIdentity(tester.store).check, true)
  // a version the Store takes is checked as the release packs it
  assert.deepEqual(checkPackage(config, filled), { config, store: filled })
})

test('a release whose version has no Store number goes on without the Store package', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-msix-none-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  // the script in an app folder of a tester version, run as desktop-release.yml runs it
  mkdirSync(join(root, 'scripts'))
  for (const file of ['scripts/msix.mjs', 'electron-builder.json', 'store.json'])
    copyFileSync(new URL(`../${file}`, import.meta.url), join(root, file))
  writeFileSync(join(root, 'package.json'), '{"version":"1.0.0-alpha.0.dev.4"}')
  const args = ['scripts/msix.mjs', 'win-unpacked', 'layout', 'store-assets']
  const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /^::warning::No Microsoft Store package: 1\.0\.0-alpha\.0\.dev\.4 /)
  assert.equal(existsSync(join(root, 'layout')), false)
  assert.equal(existsSync(join(root, 'store-assets')), false)
})

test('the Store layout holds the app, its logos and the manifest', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-msix-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  // electron-builder's win-unpacked: the executable, Electron's files and resources/ with the
  // asar, the addon, the engine and the native libraries with their notices
  const app = join(root, 'win-unpacked')
  const files = [
    'gladoffice.exe',
    'ffmpeg.dll',
    'resources/app.asar',
    'resources/app.asar.unpacked/native/gladoffice-desktop-node.node',
    'resources/gladoffice-engine.exe',
    'resources/onnxruntime/onnxruntime.dll',
    'resources/tesseract/tesseract-LICENSE',
  ]
  for (const file of files) {
    mkdirSync(join(app, file, '..'), { recursive: true })
    writeFileSync(join(app, file), file)
  }
  const layout = join(root, 'layout')
  assert.throws(() => msixLayout(root, layout, { config, store }), /no gladoffice\.exe/)
  msixLayout(app, layout, { config, store })
  assert.deepEqual(readdirSync(layout).sort(), [
    'AppxManifest.xml',
    'Assets',
    'ffmpeg.dll',
    'gladoffice.exe',
    'resources',
  ])
  assert.deepEqual(readdirSync(join(layout, 'Assets')).sort(), [
    'Square150x150Logo.png',
    'Square44x44Logo.png',
    'StoreLogo.png',
  ])
  for (const file of files) assert.equal(readFileSync(join(layout, file), 'utf8'), file)
  const written = readFileSync(join(layout, 'AppxManifest.xml'), 'utf8')
  assert.equal(written, manifest)
  // every file the manifest names is in the layout
  for (const [file] of all(/(?:Logo|Square\w+Logo)="([^"]+)"|<Logo>([^<]+)<\/Logo>/g).map((m) =>
    m.filter(Boolean),
  ))
    assert.ok(readdirSync(join(layout, 'Assets')).includes(file.replace('Assets\\', '')), file)
  // a PNG of the size its name says
  const png = readFileSync(join(layout, 'Assets', 'Square44x44Logo.png'))
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [44, 44])
  // the packer is the newest Windows SDK's
  const kits = join(root, 'bin')
  assert.throws(() => makeappxPath(kits), /No Windows SDK makeappx/)
  for (const version of ['10.0.19041.0', '10.0.26100.0', '10.0.22621.0'])
    mkdirSync(join(kits, version, 'x64'), { recursive: true })
  mkdirSync(join(kits, 'x64'), { recursive: true })
  for (const version of ['10.0.19041.0', '10.0.22621.0'])
    writeFileSync(join(kits, version, 'x64', 'makeappx.exe'), '')
  assert.equal(makeappxPath(kits), join(kits, '10.0.22621.0', 'x64', 'makeappx.exe'))
})
