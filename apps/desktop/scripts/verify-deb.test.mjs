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
import { verifyDeb } from './verify-deb.mjs'
import { readSources } from './preflight.mjs'
import { debianVersion } from './deb-version.mjs'

const config = readSources().config
const mimeDefinition = `<!-- SPDX-License-Identifier: MIT -->
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/vnd.gladoffice.design+zip">
    <comment>GladOffice document</comment>
    <sub-class-of type="application/zip"/>
    <magic priority="70">
      <match type="string" offset="0" value="PK\\003\\004">
        <match type="string" offset="30" value="mimetypeapplication/vnd.gladoffice.design+zip"/>
      </match>
    </magic>
    <glob pattern="*.glad"/>
  </mime-type>
</mime-info>
`
const licenseFiles = Object.fromEntries(
  [
    'LICENSE',
    'LICENSE-APACHE',
    'LICENSE-MIT',
    'LICENSE-UNICODE.txt',
    'NOTICE',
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

function fixture({
  exec = 'gladoffice %F',
  packageName = 'gladoffice',
  binary = true,
  // as deb-apt-source.mjs leaves it: Debian's form of the app's version
  version = debianVersion(config.version),
  architecture = hostArchitecture,
  mime = true,
  desktop = true,
  customMime = mimeDefinition,
  licenseMutation,
  nativeLicenseMutation,
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'gladoffice-deb-fixture-'))
  const root = join(directory, 'root')
  for (const subdir of ['DEBIAN', 'usr/bin', 'usr/share/applications'])
    mkdirSync(join(root, subdir), { recursive: true })
  writeFileSync(
    join(root, 'DEBIAN/control'),
    `Package: ${packageName}\nVersion: ${version}\nArchitecture: ${architecture}\nMaintainer: GladOffice test\nDescription: Synthetic verification fixture\n`,
  )
  if (binary) copyFileSync('/bin/true', join(root, 'usr/bin/gladoffice'))
  else writeFileSync(join(root, 'usr/bin/gladoffice'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const types = config.bundle.fileAssociations.map((association) => association.mimeType)
  if (!mime) types.pop()
  if (desktop)
    writeFileSync(
      join(root, 'usr/share/applications/GladOffice.desktop'),
      `[Desktop Entry]\nName=GladOffice\nType=Application\nExec=${exec}\nIcon=gladoffice\nTerminal=false\nMimeType=${types.join(';')};\n`,
    )
  const mimePath = join(root, 'usr/share/mime/packages/gladoffice.xml')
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
    lockfileSha256: digest(readFileSync(join(readSources().nativeRoot, 'Cargo.lock'))),
  })
  for (const parent of [nativeLicensesDirectory, packagedNativeLicenses]) {
    mkdirSync(parent, { recursive: true })
    writeFileSync(join(parent, 'THIRD-PARTY-NATIVE-NOTICES.txt'), nativeText)
    writeFileSync(join(parent, 'native-inventory.json'), nativeInventory)
  }
  nativeLicenseMutation?.({ nativeLicensesDirectory, packagedNativeLicenses, root })
  licenseMutation?.({ licensesDirectory, packagedLicenses, root })
  const path = join(directory, 'fixture.deb')
  const result = spawnSync('dpkg-deb', ['--build', '--root-owner-group', root, path], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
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

for (const [name, customMime] of [
  ['missing', null],
  ['wrong glob', mimeDefinition.replace('*.glad', '*.json')],
  ['wrong MIME type', mimeDefinition.replace('vnd.gladoffice.design+zip', 'zip')],
  ['malformed XML', mimeDefinition.replace('</mime-info>', '')],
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
  ['missing NOTICE', ({ packagedLicenses }) => rmSync(join(packagedLicenses, 'NOTICE'))],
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
      symlinkSync('NOTICE', join(packagedLicenses, 'LICENSE'))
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
      const source = readFileSync(new URL('../src-tauri/resources/gladoffice.xml', import.meta.url))
      assert.equal(source.toString(), mimeDefinition)
      writeFileSync(join(directory, 'packages/gladoffice.xml'), source)
      const result = spawnSync('update-mime-database', [directory], {
        encoding: 'utf8',
        timeout: 10000,
      })
      assert.equal(result.status, 0, result.stderr)
      assert.match(
        readFileSync(join(directory, 'globs2'), 'utf8'),
        /^50:application\/vnd\.gladoffice\.design\+zip:\*\.glad$/m,
      )
      assert.match(
        readFileSync(join(directory, 'subclasses'), 'utf8'),
        /^application\/vnd\.gladoffice\.design\+zip application\/zip$/m,
      )
      // a .glad without its name is still one: the stored mimetype first (design.md, The .glad file)
      assert.ok(
        readFileSync(join(directory, 'magic')).includes(
          'mimetypeapplication/vnd.gladoffice.design+zip',
        ),
      )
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
