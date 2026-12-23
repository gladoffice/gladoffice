// SPDX-License-Identifier: Apache-2.0
// The Microsoft Store package's layout (docs/spec/desktop.md, Microsoft Store package
// (MSIX)): the Electron app electron-builder unpacked (win-unpacked), its logos and an
// AppxManifest.xml made from electron-builder.json and store.json
// (docs/spec/desktop-electron.md, Packaging and signing). The Windows SDK's makeappx packs the
// folder into the MSIX the Store signs.
//
//   node scripts/msix.mjs <win-unpacked dir> <layout dir> [<out dir>] [--check]
//
// With <out dir> (Windows only) it also packs <out dir>/<store.json asset>. A version the Store
// has no number for (a tester build) makes no package and says so; --check (the Desktop suite)
// packs it with a stand-in.
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

/** The logos the manifest names, from icons/ (scripts/icons.mjs makes them). */
const LOGOS = ['Square44x44Logo.png', 'Square150x150Logo.png', 'StoreLogo.png']

/** Pre-release ranks below a release's 999 (docs/spec/desktop.md, Version). */
const RANKS = { alpha: 0, beta: 300, rc: 600 }

/**
 * The Store's four-part version of a semantic version: X.Y.Z[-pre] -> X.Y.(Z*1000+rank).0,
 * rank N for alpha.N, 300+N for beta.N, 600+N for rc.N and 999 for a release.
 * @param {string} version
 */
export function msixVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta|rc)\.(\d+))?$/.exec(version)
  const [major, minor, patch, , number] = (match ?? []).slice(1).map(Number)
  const rank = match?.[4] ? RANKS[match[4]] + number : 999
  if (
    !match ||
    major < 1 ||
    major > 65535 ||
    minor > 65535 ||
    patch > 64 ||
    (match[4] && (number < 1 || number > 299))
  )
    throw new Error(
      `${version} has no Store version: X.Y.Z or X.Y.Z-alpha|beta|rc.N with X >= 1, Z <= 64, N 1-299`,
    )
  return `${major}.${minor}.${patch * 1000 + rank}.0`
}

/** Partner Center's identity, or the check identity while store.json has none. */
export function storeIdentity({ identityName, publisher, publisherDisplayName }) {
  const values = [identityName, publisher, publisherDisplayName]
  if (values.every((value) => !value))
    return {
      name: 'GladOffice.Check',
      publisher: 'CN=GladOffice Check',
      publisherDisplayName: 'GladOffice',
      check: true,
    }
  if (values.some((value) => !value))
    throw new Error('store.json needs all three Product identity values, or none')
  return { name: identityName, publisher, publisherDisplayName, check: false }
}

/** Why the Store cannot carry `version` (a tester build, docs/RELEASE.md); undefined when it can. */
function storeProblem(version) {
  try {
    msixVersion(version)
  } catch (error) {
    return error.message
  }
}

/**
 * What a check build packs (`--check`): a version with no Store number gets a stand-in, with
 * the check identity so that Partner Center refuses it.
 */
export function checkPackage(config, store) {
  if (!storeProblem(config.version)) return { config, store }
  return {
    config: { ...config, version: '1.0.0-alpha.1' },
    store: { ...store, identityName: '', publisher: '', publisherDisplayName: '' },
  }
}

const escape = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

/** The app as the manifest describes it: electron-builder.json and the package's version. */
export function appConfig() {
  const builder = JSON.parse(read('../electron-builder.json'))
  return {
    productName: builder.productName,
    executableName: builder.executableName,
    description: builder.linux.synopsis,
    fileAssociations: builder.fileAssociations,
    version: JSON.parse(read('../package.json')).version,
  }
}

/** AppxManifest.xml for the app described by `config` (appConfig) and `store`. */
export function appxManifest(config, store) {
  const identity = storeIdentity(store)
  const { productName, executableName, description } = config
  const associations = config.fileAssociations.map(
    ({ ext, name, mimeType }) => `        <uap:Extension Category="windows.fileTypeAssociation">
          <uap:FileTypeAssociation Name="${escape(ext[0])}">
            <uap:DisplayName>${escape(name)}</uap:DisplayName>
            <uap:SupportedFileTypes>
${ext.map((one) => `              <uap:FileType ContentType="${escape(mimeType.toLowerCase())}">.${escape(one)}</uap:FileType>`).join('\n')}
            </uap:SupportedFileTypes>
          </uap:FileTypeAssociation>
        </uap:Extension>`,
  )
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by apps/desktop/scripts/msix.mjs (docs/spec/desktop.md, Microsoft Store package) -->
<Package
  xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap rescap">
  <Identity Name="${escape(identity.name)}" Publisher="${escape(identity.publisher)}" Version="${msixVersion(config.version)}" ProcessorArchitecture="x64"/>
  <Properties>
    <DisplayName>${escape(productName)}</DisplayName>
    <PublisherDisplayName>${escape(identity.publisherDisplayName)}</PublisherDisplayName>
    <Logo>Assets\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0"/>
  </Dependencies>
  <Resources>
${store.languages.map((language) => `    <Resource Language="${escape(language)}"/>`).join('\n')}
  </Resources>
  <Applications>
    <Application Id="GladOffice" Executable="${escape(executableName)}.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="${escape(productName)}" Description="${escape(description)}" BackgroundColor="transparent" Square150x150Logo="Assets\\Square150x150Logo.png" Square44x44Logo="Assets\\Square44x44Logo.png"/>
      <Extensions>
${associations.join('\n')}
      </Extensions>
    </Application>
  </Applications>
  <Capabilities>
    <rescap:Capability Name="runFullTrust"/>
  </Capabilities>
</Package>
`
}

/**
 * Writes the package layout for the unpacked app `app` into `dir`: the whole app, as the
 * NSIS installer installs it (the executable, Electron's files, resources/ with app.asar, the
 * addon, the engine and the native libraries).
 */
export function msixLayout(
  app,
  dir,
  { config = appConfig(), store = JSON.parse(read('../store.json')) } = {},
) {
  const manifest = appxManifest(config, store)
  if (!existsSync(join(app, `${config.executableName}.exe`)))
    throw new Error(
      `${app} has no ${config.executableName}.exe: give electron-builder's win-unpacked`,
    )
  cpSync(app, dir, { recursive: true })
  mkdirSync(join(dir, 'Assets'), { recursive: true })
  for (const logo of LOGOS)
    copyFileSync(
      fileURLToPath(new URL(`../icons/${logo}`, import.meta.url)),
      join(dir, 'Assets', logo),
    )
  writeFileSync(join(dir, 'AppxManifest.xml'), manifest)
  return storeIdentity(store)
}

/** The newest Windows SDK's x64 makeappx.exe under `kits` (Windows Kits\10\bin). */
export function makeappxPath(kits) {
  const versions = existsSync(kits)
    ? readdirSync(kits)
        .filter(
          (name) =>
            /^\d+(\.\d+)+$/.test(name) && existsSync(join(kits, name, 'x64', 'makeappx.exe')),
        )
        .sort((a, b) => {
          const [x, y] = [a, b].map((name) => name.split('.').map(Number))
          return x.map((part, i) => part - y[i]).find(Boolean) ?? 0
        })
    : []
  const newest = versions.at(-1)
  if (!newest) throw new Error(`No Windows SDK makeappx.exe under ${kits}`)
  return join(kits, newest, 'x64', 'makeappx.exe')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const [app, dir, out] = args.filter((arg) => arg !== '--check')
  if (!app || !dir) {
    console.error(
      'Usage: node scripts/msix.mjs <win-unpacked dir> <layout dir> [<out dir>] [--check]',
    )
    process.exit(2)
  }
  const own = { config: appConfig(), store: JSON.parse(read('../store.json')) }
  const check = args.includes('--check')
  const problem = check ? undefined : storeProblem(own.config.version)
  // the installer of the same release does not wait for the Store
  if (problem) {
    console.log(`::warning::No Microsoft Store package: ${problem}`)
    process.exit(0)
  }
  const made = check ? checkPackage(own.config, own.store) : own
  const identity = msixLayout(app, dir, made)
  console.log(`${dir}: ${identity.name} ${msixVersion(made.config.version)}`)
  if (identity.check)
    console.log(
      '::warning::apps/desktop/store.json has no Store identity: this MSIX is a check package and Partner Center refuses it (docs/spec/desktop.md, Owner steps for the Microsoft Store)',
    )
  // with an out dir, pack it with the Windows SDK's makeappx, which checks the manifest
  if (out) {
    const makeappx = makeappxPath(
      join(process.env['ProgramFiles(x86)'] ?? '', 'Windows Kits', '10', 'bin'),
    )
    const msix = join(out, JSON.parse(read('../store.json')).asset)
    mkdirSync(out, { recursive: true })
    execFileSync(makeappx, ['pack', '/d', dir, '/p', msix, '/o'], { stdio: 'inherit' })
    console.log(msix)
  }
}
