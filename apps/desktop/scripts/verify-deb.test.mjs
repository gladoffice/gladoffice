// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { packageSources, verifyDeb } from './verify-deb.mjs'
import { debianVersion } from './deb-version.mjs'

const config = packageSources()
// the package-owned definitions (file-associations.test.mjs checks what they declare)
const mimeDefinition = readFileSync(
  new URL('../resources/com.gladoffice.GladOffice.xml', import.meta.url),
  'utf8',
)
const licenseFiles = Object.fromEntries(
  [
    'LICENSE',
    'NOTICE.md',
    'ASSET-MODIFICATIONS.md',
    'THIRD-PARTY-NOTICES.txt',
    'apps/docs/fonts/LICENSE-OFL.txt',
    'packages/vendor/NOTICE',
  ].map((name) => [name, `Synthetic ${name} attribution bytes: © test\r\n`]),
)
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const hostArchitecture = { x64: 'amd64', arm64: 'arm64' }[process.arch]
const hasDpkg =
  Boolean(hostArchitecture) &&
  process.platform === 'linux' &&
  spawnSync('dpkg-deb', ['--version']).status === 0

const hasRpm =
  hasDpkg &&
  ['rpm', 'rpmbuild', 'rpm2cpio', 'cpio'].every((t) => !spawnSync(t, ['--version']).error)

/** the .deb's tree as an .rpm */
function buildRpm(root, path, { version, directory }) {
  const spec = join(directory, 'fixture.spec')
  writeFileSync(
    spec,
    `Name: gladoffice\nVersion: ${version}\nRelease: 1\nSummary: Synthetic\nLicense: Apache-2.0\nAutoReqProv: no\n%description\nSynthetic\n%files\n/opt\n/usr\n`,
  )
  const made = spawnSync(
    'rpmbuild',
    // no strip or debug steps on the stand-in files
    ['-bb', '--noclean', '--define', '__os_install_post %{nil}', '--define', 'debug_package %{nil}']
      .concat(['--define', `_topdir ${directory}/rpm`, '--define', '__spec_install_pre %{nil}'])
      .concat(['--define', '_rpmfilename fixture.rpm', '--buildroot', root, spec]),
    { encoding: 'utf8' },
  )
  assert.equal(made.status, 0, made.stderr)
  copyFileSync(join(directory, 'rpm/RPMS/fixture.rpm'), path)
}

function fixture({
  rpm = false,
  exec = '/opt/GladOffice/gladoffice %F',
  packageName = 'gladoffice',
  binary = true,
  // as deb-apt-source.mjs leaves it: Debian's form of the app's version
  version = debianVersion(config.version),
  architecture = hostArchitecture,
  mime = true,
  desktop = true,
  desktopFile = 'com.gladoffice.GladOffice.desktop',
  wmClass = 'com.gladoffice.GladOffice',
  customMime = mimeDefinition,
  licenseMutation,
  nativeLicenseMutation,
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'gladoffice-deb-fixture-'))
  const root = join(directory, 'root')
  for (const subdir of ['DEBIAN', 'opt/GladOffice', 'usr/share/applications'])
    mkdirSync(join(root, subdir), { recursive: true })
  writeFileSync(
    join(root, 'DEBIAN/control'),
    `Package: ${packageName}\nVersion: ${version}\nArchitecture: ${architecture}\nMaintainer: GladOffice test\nDescription: Synthetic verification fixture\n`,
  )
  // electron-builder's layout: the app in /opt, /usr/bin/gladoffice a link its postinst makes
  if (binary) copyFileSync('/bin/true', join(root, 'opt/GladOffice/gladoffice'))
  else
    writeFileSync(join(root, 'opt/GladOffice/gladoffice'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const types = [...config.mimeTypes]
  if (!mime) types.pop()
  if (desktop)
    writeFileSync(
      join(root, 'usr/share/applications', desktopFile),
      `[Desktop Entry]\nName=GladOffice\nType=Application\nExec=${exec}\nIcon=gladoffice\nTerminal=false\nStartupWMClass=${wmClass}\nMimeType=${types.join(';')};\n`,
    )
  const mimePath = join(root, 'usr/share/mime/packages/com.gladoffice.GladOffice.xml')
  mkdirSync(join(root, 'usr/share/mime/packages'), { recursive: true })
  if (customMime !== null) writeFileSync(mimePath, customMime)
  const licensesDirectory = join(directory, 'expected-licenses')
  const packagedLicenses = join(root, 'usr/share/doc/gladoffice/licenses')
  for (const [name, text] of Object.entries(licenseFiles)) {
    for (const parent of [licensesDirectory, packagedLicenses]) {
      const file = join(parent, name)
      mkdirSync(join(file, '..'), { recursive: true })
      writeFileSync(file, text)
    }
  }
  const nativeLicensesDirectory = join(directory, 'expected-native-licenses')
  const packagedNativeLicenses = join(root, 'usr/share/doc/gladoffice/native-licenses')
  const nativeText = 'Synthetic native license inventory fixture. Not a release notice.\n'
  const nativeInventory = JSON.stringify({
    schemaVersion: 1,
    target: { x64: 'x86_64-unknown-linux-gnu', arm64: 'aarch64-unknown-linux-gnu' }[process.arch],
    components: [{ name: 'synthetic-test-only', version: '1.0.0' }],
    noticesSha256: digest(nativeText),
    lockfileSha256: digest(readFileSync(new URL('../native/Cargo.lock', import.meta.url))),
  })
  for (const parent of [nativeLicensesDirectory, packagedNativeLicenses]) {
    mkdirSync(parent, { recursive: true })
    writeFileSync(join(parent, 'THIRD-PARTY-NATIVE-NOTICES.txt'), nativeText)
    writeFileSync(join(parent, 'native-inventory.json'), nativeInventory)
    // Electron's and Chromium's licences ship beside the addon's (package.mjs)
    writeFileSync(join(parent, 'LICENSE.electron.txt'), 'Synthetic Electron licence\n')
    writeFileSync(join(parent, 'LICENSES.chromium.html'), '<p>Synthetic Chromium licences</p>\n')
    writeFileSync(join(parent, 'THIRD-PARTY-JS-NOTICES.txt'), 'Synthetic main-process notices\n')
    writeFileSync(join(parent, 'APPIMAGE-NOTICES.txt'), 'Synthetic AppImage notices\n')
  }
  nativeLicenseMutation?.({ nativeLicensesDirectory, packagedNativeLicenses, root })
  licenseMutation?.({ licensesDirectory, packagedLicenses, root })
  const path = join(directory, rpm ? 'fixture.rpm' : 'fixture.deb')
  if (rpm) {
    rmSync(join(root, 'DEBIAN'), { recursive: true })
    buildRpm(root, path, { version, directory })
  } else {
    const result = spawnSync('dpkg-deb', ['--build', '--root-owner-group', root, path], {
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
  }
  return {
    path,
    licensesDirectory,
    nativeLicensesDirectory,
    close: () => rmSync(directory, { recursive: true, force: true }),
  }
}

for (const [name, options, expected] of [
  ['accepts a structurally valid extracted launcher and executable', {}, true],
  ['rejects an Exec line missing the file-list placeholder', { exec: 'gladoffice' }, false],
  ['rejects a mismatched package name', { packageName: 'different' }, false],
  ['rejects a mismatched package version', { version: '99.0.0' }, false],
  [
    'rejects a mismatched package architecture',
    { architecture: hostArchitecture === 'amd64' ? 'arm64' : 'amd64' },
    false,
  ],
  ['rejects an unresolved launcher template', { exec: '{{exec}} %F' }, false],
  ['rejects an executable script in place of the ELF binary', { binary: false }, false],
  ['rejects missing advertised MIME associations', { mime: false }, false],
  ['rejects a missing application launcher', { desktop: false }, false],
  ['rejects a launcher not named by the app id', { desktopFile: 'gladoffice.desktop' }, false],
  ['rejects a window class other than the app id', { wmClass: 'gladoffice' }, false],
]) {
  test(`deb inspection ${name}`, { skip: !hasDpkg }, () => {
    const artifact = fixture(options)
    try {
      const report = verifyDeb(artifact.path, {
        config,
        architecture: hostArchitecture,
        licensesDirectory: artifact.licensesDirectory,
        nativeLicensesDirectory: artifact.nativeLicensesDirectory,
      })
      assert.equal(report.ok, expected, JSON.stringify(report.checks))
    } finally {
      artifact.close()
    }
  })
}

for (const [name, options, failed] of [
  ['accepts the same files', {}, []],
  ['rejects a mismatched version', { version: '99.0.0' }, ['version']],
  ['rejects a launcher of another name', { desktopFile: 'gladoffice.desktop' }, ['app-id']],
])
  test(`rpm inspection ${name}`, { skip: !hasRpm }, () => {
    const artifact = fixture({ ...options, rpm: true })
    try {
      const { checks } = verifyDeb(artifact.path, artifact)
      assert.deepEqual(
        checks.filter(({ ok }) => !ok).map(({ id }) => id),
        failed,
        JSON.stringify(checks),
      )
    } finally {
      artifact.close()
    }
  })

for (const [name, customMime] of [
  ['missing', null],
  ['wrong glob', mimeDefinition.replace('*.glad', '*.json')],
  ['wrong MIME type', mimeDefinition.replace('vnd.gladoffice.design+zip', 'zip')],
  ['malformed XML', mimeDefinition.replace('</mime-info>', '')],
  [
    'no MusicXML types',
    mimeDefinition.replace(
      / *<mime-type type="application\/vnd\.recordare[\s\S]*?<\/mime-type>\n/g,
      '',
    ),
  ],
]) {
  test(`deb inspection rejects ${name} custom MIME metadata`, { skip: !hasDpkg }, () => {
    const artifact = fixture({ customMime })
    try {
      const report = verifyDeb(artifact.path, {
        licensesDirectory: artifact.licensesDirectory,
        nativeLicensesDirectory: artifact.nativeLicensesDirectory,
      })
      assert.equal(report.ok, false)
      assert.ok(report.checks.some((check) => check.id === 'mime-resource' && !check.ok))
    } finally {
      artifact.close()
    }
  })
}

for (const [name, licenseMutation] of [
  ['missing NOTICE.md', ({ packagedLicenses }) => rmSync(join(packagedLicenses, 'NOTICE.md'))],
  [
    'altered nested license',
    ({ packagedLicenses }) =>
      writeFileSync(join(packagedLicenses, 'packages/vendor/NOTICE'), 'changed'),
  ],
  [
    'extra license',
    ({ packagedLicenses }) => writeFileSync(join(packagedLicenses, 'unrelated'), 'extra'),
  ],
  ['empty license', ({ packagedLicenses }) => writeFileSync(join(packagedLicenses, 'LICENSE'), '')],
  [
    'symlinked license',
    ({ packagedLicenses }) => {
      rmSync(join(packagedLicenses, 'LICENSE'))
      symlinkSync('NOTICE.md', join(packagedLicenses, 'LICENSE'))
    },
  ],
  [
    'symlinked license directory',
    ({ packagedLicenses }) => {
      rmSync(packagedLicenses, { recursive: true })
      symlinkSync('/tmp', packagedLicenses)
    },
  ],
  [
    'executable license',
    ({ packagedLicenses }) => chmodSync(join(packagedLicenses, 'LICENSE'), 0o755),
  ],
]) {
  test(`deb inspection rejects ${name} payload`, { skip: !hasDpkg }, () => {
    const artifact = fixture({ licenseMutation })
    try {
      const report = verifyDeb(artifact.path, {
        licensesDirectory: artifact.licensesDirectory,
        nativeLicensesDirectory: artifact.nativeLicensesDirectory,
      })
      assert.equal(report.ok, false)
      assert.ok(report.checks.some((check) => check.id === 'license-payload' && !check.ok))
    } finally {
      artifact.close()
    }
  })
}

test(
  'deb inspection preserves the complete build license inventory byte for byte',
  { skip: !hasDpkg },
  () => {
    const artifact = fixture()
    try {
      const report = verifyDeb(artifact.path, {
        licensesDirectory: artifact.licensesDirectory,
        nativeLicensesDirectory: artifact.nativeLicensesDirectory,
      })
      assert.equal(report.ok, true, JSON.stringify(report.checks))
      assert.deepEqual(
        report.payload.licenses,
        Object.entries(licenseFiles)
          .sort(([a], [b]) => a.localeCompare(b, 'en'))
          .map(([path, bytes]) => ({ path, sha256: digest(bytes) })),
      )
      assert.equal(report.payload.mime.sha256, digest(mimeDefinition))
    } finally {
      artifact.close()
    }
  },
)

for (const name of ['missing directory', 'missing root license', 'empty notices']) {
  test(`deb inspection fails closed on expected build inputs: ${name}`, { skip: !hasDpkg }, () => {
    const artifact = fixture()
    try {
      if (name === 'missing directory') rmSync(artifact.licensesDirectory, { recursive: true })
      if (name === 'missing root license') rmSync(join(artifact.licensesDirectory, 'LICENSE'))
      if (name === 'empty notices')
        writeFileSync(join(artifact.licensesDirectory, 'THIRD-PARTY-NOTICES.txt'), '')
      const report = verifyDeb(artifact.path, {
        licensesDirectory: artifact.licensesDirectory,
        nativeLicensesDirectory: artifact.nativeLicensesDirectory,
      })
      assert.equal(report.ok, false)
      assert.ok(report.checks.some((check) => check.id === 'license-source' && !check.ok))
    } finally {
      artifact.close()
    }
  })
}

test(
  'custom MIME definition compiles to a case-insensitive gladoffice glob, ZIP superclass and magic',
  {
    skip:
      process.platform !== 'linux' || spawnSync('update-mime-database', ['-v']).error !== undefined,
  },
  () => {
    const directory = mkdtempSync(join(tmpdir(), 'gladoffice-mime-source-'))
    try {
      mkdirSync(join(directory, 'packages'))
      writeFileSync(join(directory, 'packages/com.gladoffice.GladOffice.xml'), mimeDefinition)
      const result = spawnSync('update-mime-database', [directory], {
        encoding: 'utf8',
        timeout: 10000,
      })
      assert.equal(result.status, 0, result.stderr)
      const globs = readFileSync(join(directory, 'globs2'), 'utf8')
      const subclasses = readFileSync(join(directory, 'subclasses'), 'utf8')
      const magic = readFileSync(join(directory, 'magic'))
      for (const [type, ext, parent] of [
        ['application/vnd.gladoffice.design+zip', 'glad', 'application/zip'],
        ['application/vnd.gladoffice.document+zip', 'gladdoc', 'application/zip'],
        ['application/vnd.gladoffice.spreadsheet+zip', 'gladsheet', 'application/zip'],
        ['application/vnd.gladoffice.audio+zip', 'gladaudio', 'application/zip'],
        ['application/vnd.gladoffice.music+json', 'gladmusic', 'application/json'],
        ['application/vnd.gladoffice.sound+json', 'gladsound', 'application/json'],
      ]) {
        assert.ok(globs.split('\n').includes(`50:${type}:*.${ext}`), ext)
        assert.ok(subclasses.split('\n').includes(`${type} ${parent}`), ext)
        // a package without its name is still one: the stored mimetype first (gladdoc.md, The ZIP form)
        if (parent === 'application/zip') assert.ok(magic.includes(`mimetype${type}`), ext)
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  },
)

test(
  'custom MIME definition adds MusicXML scores by glob, as XML and ZIP',
  {
    skip:
      process.platform !== 'linux' || spawnSync('update-mime-database', ['-v']).error !== undefined,
  },
  () => {
    const directory = mkdtempSync(join(tmpdir(), 'gladoffice-mime-musicxml-'))
    try {
      mkdirSync(join(directory, 'packages'))
      writeFileSync(join(directory, 'packages/com.gladoffice.GladOffice.xml'), mimeDefinition)
      const result = spawnSync('update-mime-database', [directory], {
        encoding: 'utf8',
        timeout: 10000,
      })
      assert.equal(result.status, 0, result.stderr)
      const globs = readFileSync(join(directory, 'globs2'), 'utf8').split('\n')
      const subclasses = readFileSync(join(directory, 'subclasses'), 'utf8').split('\n')
      for (const [type, ext, parent] of [
        ['application/vnd.recordare.musicxml+xml', 'musicxml', 'application/xml'],
        ['application/vnd.recordare.musicxml', 'mxl', 'application/zip'],
      ]) {
        assert.ok(globs.includes(`50:${type}:*.${ext}`), ext)
        assert.ok(subclasses.includes(`${type} ${parent}`), ext)
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  },
)

for (const [name, mutation] of [
  [
    'missing',
    ({ packagedNativeLicenses }) =>
      rmSync(join(packagedNativeLicenses, 'THIRD-PARTY-NATIVE-NOTICES.txt')),
  ],
  [
    'altered',
    ({ packagedNativeLicenses }) =>
      writeFileSync(join(packagedNativeLicenses, 'THIRD-PARTY-NATIVE-NOTICES.txt'), 'altered'),
  ],
  [
    'extra',
    ({ packagedNativeLicenses }) =>
      writeFileSync(join(packagedNativeLicenses, 'unexpected.txt'), 'extra'),
  ],
  [
    'Chromium licences missing from the',
    ({ packagedNativeLicenses }) => rmSync(join(packagedNativeLicenses, 'LICENSES.chromium.html')),
  ],
  [
    'JavaScript notices missing from the',
    ({ packagedNativeLicenses }) =>
      rmSync(join(packagedNativeLicenses, 'THIRD-PARTY-JS-NOTICES.txt')),
  ],
  [
    'symlinked',
    ({ packagedNativeLicenses }) => {
      const path = join(packagedNativeLicenses, 'THIRD-PARTY-NATIVE-NOTICES.txt')
      rmSync(path)
      symlinkSync('native-inventory.json', path)
    },
  ],
]) {
  test(`deb inspection rejects ${name} native notice payload`, { skip: !hasDpkg }, () => {
    const artifact = fixture({ nativeLicenseMutation: mutation })
    try {
      const report = verifyDeb(artifact.path, {
        licensesDirectory: artifact.licensesDirectory,
        nativeLicensesDirectory: artifact.nativeLicensesDirectory,
      })
      assert.equal(report.ok, false)
      assert.ok(report.checks.some(({ id, ok }) => id === 'native-license-payload' && !ok))
    } finally {
      artifact.close()
    }
  })
}

for (const [name, mutation] of [
  [
    'stale Cargo lock',
    (inventory) => {
      inventory.lockfileSha256 = 'stale'
    },
  ],
  [
    'wrong target architecture',
    (inventory) => {
      inventory.target = 'wrong-unknown-linux-gnu'
    },
  ],
]) {
  test(`deb inspection rejects native source with ${name}`, { skip: !hasDpkg }, () => {
    const artifact = fixture({
      nativeLicenseMutation: ({ nativeLicensesDirectory }) => {
        const path = join(nativeLicensesDirectory, 'native-inventory.json')
        const inventory = JSON.parse(readFileSync(path, 'utf8'))
        mutation(inventory)
        writeFileSync(path, JSON.stringify(inventory))
      },
    })
    try {
      const report = verifyDeb(artifact.path, {
        licensesDirectory: artifact.licensesDirectory,
        nativeLicensesDirectory: artifact.nativeLicensesDirectory,
      })
      assert.equal(report.ok, false)
      assert.ok(report.checks.some(({ id, ok }) => id === 'native-license-source' && !ok))
    } finally {
      artifact.close()
    }
  })
}
