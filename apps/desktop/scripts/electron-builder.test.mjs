// SPDX-License-Identifier: Apache-2.0
// The Electron packages' configuration (docs/spec/desktop-electron.md, Packaging and signing;
// Security model, Fuses): electron-builder.json as scripts/package.mjs hands it to
// electron-builder.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import appImageTarget from 'app-builder-lib/out/targets/appimage/AppImageTarget.js'
import { LinuxTargetHelper } from 'app-builder-lib/out/targets/LinuxTargetHelper.js'
import { validateConfiguration } from 'app-builder-lib/out/util/config/config.js'
import { en as siteEn } from '@gladoffice/web/site/en.ts'
import {
  LINUX_APP_ID,
  appManifest,
  builderConfig,
  librariesFor,
  loadMenuWords,
  refreshFeed,
  rpmAfterRemove,
} from './package.mjs'
import { RELEASE_ASSETS } from './release-assets.mjs'

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const base = read('../electron-builder.json')
const { en } = await loadMenuWords(['en'])
// a stand-in for a translated dictionary: the tests write no translation
const de = { ...en, settingsQuickBar: `${en.settingsQuickBar} [de]` }
const paths = {
  stage: '/s',
  output: '/o',
  dist: '/d',
  content: '/c',
  version: '1.0.0-alpha.1',
  words: { en, de },
}
const config = builderConfig(base, paths)

test('the configuration is one electron-builder accepts', async () => {
  await validateConfiguration(config, { isEnabled: false })
  assert.equal(config.appId, 'com.gladoffice.app')
  assert.equal(config.productName, 'GladOffice')
  assert.equal(config.executableName, 'gladoffice')
  assert.equal(config.copyright, '© 2026 Tom Chen & GladOffice contributors')
})

// owner decision, 2026-12-15: GNOME 50.0 and 50.1 grant portal shortcuts only to such an id
test('the Linux app id is reverse-DNS and names the desktop file and the window class', () => {
  assert.equal(LINUX_APP_ID, 'com.gladoffice.GladOffice')
  const manifest = appManifest('1.0.0-alpha.1', 'd')
  assert.equal(manifest.desktopName, 'com.gladoffice.GladOffice.desktop')
  // userData stays ~/.config/GladOffice and the command gladoffice
  assert.equal(manifest.productName, 'GladOffice')
  assert.equal(config.executableName, 'gladoffice')
  // electron-builder names the desktop file and StartupWMClass after desktopName
  assert.equal(config.linux.syncDesktopName, true)
})

test('the AppImage launcher action runs the AppImage, which puts nothing on the PATH', () => {
  // electron-builder merges each target's options over linux's with deepAssign, which keeps a
  // reference to a nested object it copies: a desktop under linux took the AppImage's Exec into
  // the .deb as well, so each target has its own
  assert.equal(config.linux.desktop, undefined)
  const options = { deb: config.deb, rpm: config.rpm, appImage: config.appImage }
  for (const { desktop } of [options.deb, options.rpm]) {
    assert.equal(desktop.entry.Actions, 'quickbar;')
    assert.equal(desktop.desktopActions.quickbar.Exec, 'gladoffice --quickbar')
  }
  // AppRun is what the AppImage's main Exec runs, which the integration tools rewrite
  assert.equal(options.appImage.desktop.entry.Actions, 'quickbar;')
  assert.equal(options.appImage.desktop.desktopActions.quickbar.Exec, 'AppRun --quickbar')
})

test("the launcher's Quick bar action carries each language's name", async () => {
  const entries = await desktopEntries()
  for (const [name, text] of Object.entries(entries)) {
    const action = text.split('[Desktop Action quickbar]\n')[1].split('\n')
    assert.ok(action.includes('Name=Quick bar'), name)
    assert.ok(action.includes(`Name[de]=${de.settingsQuickBar}`), name)
    // a language still in English gets no line of its own
    assert.ok(!action.some((line) => line.startsWith('Name[fr]=')), name)
  }
  // the words come from the dictionaries, not the configuration
  assert.equal(base.deb.desktop.desktopActions.quickbar.Name, undefined)
  assert.equal(base.appImage.desktop.desktopActions.quickbar.Name, undefined)
})

async function desktopEntries() {
  // the parts of electron-builder's packager its desktop entries read
  const packager = {
    config,
    platformSpecificBuildOptions: config.linux,
    appInfo: {
      productName: config.productName,
      sanitizedProductName: config.productName,
      buildVersion: paths.version,
    },
    executableName: config.executableName,
    info: { metadata: appManifest(paths.version, 'd') },
    fileAssociations: [],
  }
  const helper = new LinuxTargetHelper(packager)
  return {
    deb: await helper.computeDesktopEntry({ ...config.linux, ...config.deb }),
    rpm: await helper.computeDesktopEntry({ ...config.linux, ...config.rpm }),
    appImage: await new appImageTarget.default(null, packager, helper, '/o').desktopEntry.value,
  }
}

test('each Linux desktop file has one field code: the .deb and the .rpm take paths, the AppImage URIs', async () => {
  // the .deb's entry below spreads linux under deb, which only matches the build's merge while
  // linux holds no executableArgs of its own
  assert.equal(config.linux.executableArgs, undefined)
  const { deb, rpm, appImage } = await desktopEntries()
  const exec = (text) => text.match(/^Exec=(.*)$/m)[1]
  assert.equal(exec(deb), '/opt/GladOffice/gladoffice %F')
  assert.equal(rpm, deb)
  // electron-builder's AppImage target always appends %U, so its executableArgs are empty
  // (unset would add --no-sandbox) and per target: deepAssign unites a target's array with
  // linux's; launchArgv reads the file: URIs
  assert.equal(exec(appImage), 'AppRun %U')
  for (const text of [deb, appImage]) assert.match(text, /^MimeType=.*text\/markdown;/m)
  const validate = spawnSync('desktop-file-validate', ['--version'])
  if (validate.error) return
  const folder = mkdtempSync(join(tmpdir(), 'gladoffice-desktop-entry-'))
  try {
    for (const [name, text] of Object.entries({ deb, appImage })) {
      const file = join(folder, `${LINUX_APP_ID}.desktop`)
      writeFileSync(file, text)
      const result = spawnSync('desktop-file-validate', [file], { encoding: 'utf8' })
      assert.equal(`${result.stdout}${result.stderr}`, '', name)
      assert.equal(result.status, 0, name)
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

// architecture.md, Site metadata › Head tags: the JSON cannot import the site's text
test("the Linux packages' description is the app's English description", async () => {
  assert.equal(base.linux.description, siteEn.aboutDescription)
  const { deb, appImage } = await desktopEntries()
  for (const [name, text] of Object.entries({ deb, appImage }))
    assert.ok(text.split('\n').includes(`Comment=${siteEn.aboutDescription}`), name)
  // a .deb's summary line stays under 80 characters, so the synopsis keeps its shorter text
  assert.ok(base.linux.synopsis.length < 80)
})

test('the fuses turn off running as Node and load the app only from its checked asar', () => {
  assert.deepEqual(base.electronFuses, {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
    // the fuses break the signature Electron's arm64 build comes with, and macOS kills such an
    // app at its start: an unsigned build is signed ad hoc again
    resetAdHocDarwinSignature: true,
  })
  assert.equal(base.asar, true)
})

test("Electron's locales are the 21 interface languages", () => {
  // Chromium names a locale by its language alone, but for these four
  const chromium = (tag) =>
    ['en-US', 'zh-CN', 'zh-TW', 'pt-BR'].includes(tag) ? tag : tag.split('-')[0]
  assert.deepEqual(base.electronLanguages, read('../store.json').languages.map(chromium))
})

test('the addon is unpacked from the asar and the engine and libraries are resources', () => {
  // where the main process looks for it in a packaged app (electron/layout.ts)
  assert.deepEqual(config.asarUnpack, ['native/gladoffice-desktop-node.node'])
  // an allowlist: a development run's addon and engine in out/ (530 MB) never ship
  assert.deepEqual(config.files, [
    'package.json',
    'out/main.cjs',
    'out/preload.cjs',
    'out/quickbar-preload.cjs',
    'out/compute.cjs',
    'out/offline-worker.cjs',
    'native/gladoffice-desktop-node.node',
    { from: '/d', to: 'dist' },
    { from: '/c', to: 'dist-usercontent' },
  ])
  assert.deepEqual(config.extraResources, [{ from: '/s/resources', to: '.' }])
  assert.deepEqual(config.extraMetadata, { version: '1.0.0-alpha.1' })
})

test('the packages are named as the release assets, with no version', () => {
  assert.equal(base.appImage.artifactName, RELEASE_ASSETS['linux-appimage'])
  assert.equal(base.deb.artifactName, RELEASE_ASSETS['linux-deb'])
  assert.equal(base.nsis.artifactName, RELEASE_ASSETS['windows-setup'])
  assert.doesNotMatch(base.dmg.artifactName, /\d+\.\d+|\$\{version\}/)
  // a release has no .rpm yet: it is built only when package.mjs is asked for it
  assert.deepEqual(base.linux.target, ['deb', 'AppImage'])
  assert.ok(!Object.values(RELEASE_ASSETS).includes(base.rpm.artifactName))
  // electron-updater reads latest*.yml from the GitHub release (Updates)
  assert.deepEqual(base.publish, {
    provider: 'github',
    owner: 'gladoffice',
    repo: 'gladoffice',
    releaseType: 'release',
  })
})

test('each system gets its form of the one association list', () => {
  const associations = base.fileAssociations
  assert.equal(config.fileAssociations, undefined)
  assert.ok(config.win.fileAssociations.every((entry) => !('contentTypes' in entry)))
  assert.deepEqual(
    config.win.fileAssociations.map((entry) => entry.ext),
    associations.map((entry) => entry.ext),
  )
  // macOS: the package formats by their two exported types, the rest by extension
  const packages = associations.filter((entry) => entry.contentTypes)
  assert.deepEqual(
    packages.map((entry) => entry.ext[0]),
    ['glad', 'gladdoc', 'gladsheet', 'gladaudio'],
  )
  assert.deepEqual(
    config.mac.extendInfo.CFBundleDocumentTypes.map((type) => type.LSItemContentTypes),
    packages.map((entry) => entry.contentTypes),
  )
  const declared = base.mac.extendInfo.UTExportedTypeDeclarations.map((t) => t.UTTypeIdentifier)
  for (const id of packages.flatMap((entry) => entry.contentTypes)) assert.ok(declared.includes(id))
  assert.equal(config.mac.fileAssociations.length + packages.length, associations.length)
  // Linux: the desktop file's MIME types, and com.gladoffice.GladOffice.xml for GladOffice's own
  assert.deepEqual(config.linux.mimeTypes, [...new Set(associations.map((a) => a.mimeType))])
  assert.equal(config.deb.executableArgs.join(' '), '%F')
})

test('the shell opens every extension the packages associate', () => {
  const shell = readFileSync(new URL('../../web/src/shell-registry.ts', import.meta.url), 'utf8')
  // only the kind registry's arrays, not strings in comments or the open-with choices
  const editors = shell.slice(
    shell.indexOf('export const kindRegistry'),
    shell.indexOf('satisfies Record<EditorKind, KindEntry>'),
  )
  const opened = [...editors.matchAll(/extensions:\s*\[([^\]]*)\]/g)].flatMap((match) =>
    [...match[1].matchAll(/'([a-z0-9]+)'/g)].map((extension) => extension[1]),
  )
  const missing = base.fileAssociations
    .flatMap((association) => association.ext)
    .filter((extension) => !opened.includes(extension))
  assert.deepEqual(missing, [])
})

test('the Linux packages install the MIME definitions, the apt key and the notices', () => {
  assert.ok(base.deb.depends.includes('debconf (>= 0.5) | debconf-2.0'))
  // Electron loads these at start; electron-builder's default list has neither
  assert.ok(base.deb.depends.includes('libgbm1'))
  assert.ok(base.deb.depends.includes('libasound2t64 | libasound2'))
  assert.deepEqual(base.deb.recommends, [])
  for (const target of [
    '/usr/share/mime/packages/com.gladoffice.GladOffice.xml',
    '/usr/share/gladoffice/gladoffice.gpg',
    '/usr/share/doc/gladoffice/licenses',
    '/usr/share/doc/gladoffice/native-licenses',
  ])
    assert.ok(
      config.deb.fpm.some((arg) => arg.endsWith(`=${target}`)),
      target,
    )
  assert.equal(config.nsis.perMachine, false)
})

test('the .rpm installs what the .deb does, without the apt key, and removes all of it', () => {
  const files = (target) => target.fpm.filter((arg) => arg.includes('='))
  assert.deepEqual(
    files(config.rpm),
    files(config.deb).filter((arg) => !arg.endsWith('/gladoffice.gpg')),
  )
  // libraries by name, which Fedora's and openSUSE's differently named packages both provide
  for (const need of base.rpm.depends) assert.match(need, /^(lib.+\.so.*\(\)\(64bit\)|xdg-utils)$/)
  for (const own of ['/opt/GladOffice', '/usr/share/doc/gladoffice'])
    assert.equal(config.rpm.fpm[config.rpm.fpm.indexOf(own) - 1], '--directories')
  // an update runs the old package's removal script last, with the number of copies left
  const script = rpmAfterRemove('#!/bin/sh\necho removed\n')
  const run = (left) => spawnSync('sh', ['-c', script, 'postun', left], { encoding: 'utf8' }).stdout
  if (process.platform !== 'win32') assert.deepEqual([run('1'), run('0')], ['', 'removed\n'])
})

test('only the Intel macOS app goes without ONNX Runtime', () => {
  assert.deepEqual(librariesFor('darwin', 'x64'), ['tesseract'])
  for (const [platform, arch] of [
    ['darwin', 'arm64'],
    ['linux', 'x64'],
    ['win32', 'x64'],
  ])
    assert.deepEqual(librariesFor(platform, arch), ['onnxruntime', 'tesseract'])
})

test('the project’s own files are named absolutely, as electron-builder runs in the staged app', () => {
  const desktop = fileURLToPath(new URL('..', import.meta.url))
  assert.equal(config.directories.app, '/s/app')
  // the installer hooks are the staged copy with the menus' words (windowsHooks)
  assert.equal(config.nsis.include, '/s/windows/file-associations.nsh')
  for (const [path, file] of [
    [config.linux.icon, 'icons/icon.png'],
    [config.win.icon, 'icons/icon.ico'],
    [config.mac.icon, 'icons/icon.icns'],
    [config.mac.entitlements, 'mac/entitlements.plist'],
  ]) {
    assert.equal(path, join(desktop, file))
    assert.ok(existsSync(path), path)
  }
})

test('the update feed names the .deb as rebuilt with its debconf question', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-feed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const deb = join(dir, 'GladOffice-linux-amd64.deb')
  writeFileSync(deb, 'rebuilt')
  const feed = join(dir, 'latest-linux.yml')
  const appImage = '  - url: GladOffice-linux-x86_64.AppImage\n    sha512: keep\n    size: 9\n'
  writeFileSync(
    feed,
    `version: 1.0.0-alpha.1\nfiles:\n${appImage}  - url: GladOffice-linux-amd64.deb\n    sha512: old\n    size: 1\n`,
  )
  refreshFeed(feed, deb)
  const text = readFileSync(feed, 'utf8')
  const sha512 = createHash('sha512').update('rebuilt').digest('base64')
  assert.ok(text.includes(appImage))
  assert.ok(text.includes(`url: GladOffice-linux-amd64.deb\n    sha512: ${sha512}\n    size: 7`))
  assert.throws(() => refreshFeed(feed, join(dir, 'other.deb')))
})
