// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto'
import { lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { debianVersion } from './deb-version.mjs'
import { LINUX_APP_ID } from './package.mjs'
import { readNativeNoticeDirectory } from './native-notices.mjs'

function tool(command, args, timeout = 30000) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 1024 * 1024,
  })
  if (result.error || result.status !== 0)
    throw new Error(
      result.error?.message || result.stderr?.trim() || `${command} exited ${result.status}`,
    )
  return result.stdout.trim()
}

/** How each package format answers for itself and is unpacked, never installed. */
const FORMATS = {
  deb: {
    field: (path, name) => tool('dpkg-deb', ['--field', path, name]),
    extract: (path, directory) => tool('dpkg-deb', ['--extract', path, directory]),
  },
  rpm: {
    field: (path, name) =>
      tool('rpm', [
        '-qp',
        '--nosignature',
        '--qf',
        { Package: '%{NAME}', Version: '%{VERSION}', Architecture: '%{ARCH}' }[name],
        path,
      ]),
    extract: (path, directory) =>
      tool(
        'bash',
        [
          '-c',
          'set -o pipefail; rpm2cpio "$1" | cpio --quiet -idm --no-absolute-filenames -D "$2"',
          'extract',
          path,
          directory,
        ],
        300000,
      ),
  },
}
/** rpm's names of Debian's architectures */
const RPM_ARCHITECTURES = { amd64: 'x86_64', arm64: 'aarch64' }

function desktopFiles(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.desktop'))
      .map((entry) => join(directory, entry.name))
  } catch {
    return []
  }
}

function desktopEntry(text) {
  const section = text.split(/^\[Desktop Entry\]\s*$/m)[1]?.split(/^\[/m)[0] ?? ''
  return Object.fromEntries(
    section
      .split(/\r?\n/)
      .filter((line) => line.includes('='))
      .map((line) => {
        const index = line.indexOf('=')
        return [line.slice(0, index), line.slice(index + 1)]
      }),
  )
}

const desktop = fileURLToPath(new URL('..', import.meta.url))
const readJson = (path) => JSON.parse(readFileSync(join(desktop, path), 'utf8'))

/** What the .deb and the .rpm must say and carry, from the Electron build's own configuration. */
export function packageSources() {
  const builder = readJson('electron-builder.json')
  return {
    version: readJson('package.json').version,
    productName: builder.productName,
    mimeTypes: [...new Set(builder.fileAssociations.map((association) => association.mimeType))],
  }
}

// electron-builder installs the app in /opt and links /usr/bin/gladoffice from its postinst
const executable = 'opt/GladOffice/gladoffice'
// beside the native pair: Electron's and Chromium's licences, the main process's npm packages
// and the AppImage's own parts, as both Linux packages hold the same unpacked app
const electronLicenses = [
  'LICENSE.electron.txt',
  'LICENSES.chromium.html',
  'THIRD-PARTY-JS-NOTICES.txt',
  'APPIMAGE-NOTICES.txt',
]
const mimeResource = `usr/share/mime/packages/${LINUX_APP_ID}.xml`
const licenseDestination = 'usr/share/doc/gladoffice/licenses'
const requiredLicenseFiles = [
  'LICENSE',
  'NOTICE.md',
  'ASSET-MODIFICATIONS.md',
  'THIRD-PARTY-NOTICES.txt',
]
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const errorText = (error) => (error instanceof Error ? error.message : String(error))

// Never follow packaged symlinks, including an otherwise innocuous parent directory.
function payloadPath(root, path) {
  let parent = root
  const segments = path.split('/')
  for (const segment of segments.slice(0, -1)) {
    parent = join(parent, segment)
    if (!lstatSync(parent).isDirectory()) throw new Error(`Not a regular directory: ${parent}`)
  }
  return join(parent, segments.at(-1))
}

function fileBytes(path, packaged = false) {
  const stat = lstatSync(path)
  if (!stat.isFile()) throw new Error(`Not a regular file: ${path}`)
  if (packaged && ((stat.mode & 0o444) !== 0o444 || (stat.mode & 0o111) !== 0))
    throw new Error(`Metadata must be readable and non-executable: ${path}`)
  const bytes = readFileSync(path)
  if (!bytes.length) throw new Error(`Empty metadata file: ${path}`)
  return bytes
}

function licenseInventory(directory, packaged = false, prefix = '') {
  if (!lstatSync(directory).isDirectory())
    throw new Error(`Not a regular license directory: ${directory}`)
  const result = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const name = prefix + entry.name
    if (entry.isDirectory()) result.push(...licenseInventory(path, packaged, `${name}/`))
    else result.push({ path: name, sha256: digest(fileBytes(path, packaged)) })
  }
  return result.sort((a, b) => a.path.localeCompare(b.path, 'en'))
}

function inspectPayload(directory, licensesDirectory, check) {
  const payload = { mime: null, licensesSource: resolve(licensesDirectory), licenses: [] }
  try {
    const source = fileBytes(join(desktop, `resources/${LINUX_APP_ID}.xml`))
    const packaged = fileBytes(payloadPath(directory, mimeResource), true)
    payload.mime = { path: mimeResource, sha256: digest(packaged) }
    check(
      'mime-resource',
      packaged.equals(source),
      `Package-owned .glad MIME definition; expected SHA-256 ${digest(source)}; actual ${digest(packaged)}`,
    )
  } catch (error) {
    check('mime-resource', false, errorText(error))
  }
  let source
  try {
    source = licenseInventory(licensesDirectory)
    const missing = requiredLicenseFiles.filter(
      (name) => !source.some((file) => file.path === name),
    )
    if (missing.length) throw new Error(`Missing build license inputs: ${missing.join(', ')}`)
    check('license-source', true, `${source.length} files from ${resolve(licensesDirectory)}`)
  } catch (error) {
    check('license-source', false, errorText(error))
    return payload
  }
  try {
    payload.licenses = licenseInventory(payloadPath(directory, licenseDestination), true)
    const expected = new Map(source.map((file) => [file.path, file.sha256]))
    const actual = new Map(payload.licenses.map((file) => [file.path, file.sha256]))
    const changed = [...expected]
      .filter(([path, hash]) => actual.get(path) !== hash)
      .map(([path]) => path)
    const extra = [...actual.keys()].filter((path) => !expected.has(path))
    check(
      'license-payload',
      changed.length === 0 && extra.length === 0,
      changed.length || extra.length
        ? `Missing or changed: ${changed.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}`
        : `${source.length} separately inspectable license and notice files match the build byte for byte`,
    )
  } catch (error) {
    check('license-payload', false, errorText(error))
  }
  return payload
}

function inspectNativePayload(directory, sourceDirectory, architecture, check) {
  let source
  try {
    source = readNativeNoticeDirectory(
      sourceDirectory,
      digest(readFileSync(join(desktop, 'native/Cargo.lock'))),
      electronLicenses,
    )
    const expectedCpu = { amd64: 'x86_64', arm64: 'aarch64', i386: 'i686', armhf: 'armv7' }[
      architecture
    ]
    if (
      !source.inventory.target?.startsWith(`${expectedCpu}-`) ||
      !source.inventory.target.includes('-linux-')
    )
      throw new Error(
        `Native notice target ${source.inventory.target} does not match ${architecture}`,
      )
    check(
      'native-license-source',
      true,
      `${source.inventory.components.length} native components from ${resolve(sourceDirectory)}`,
    )
  } catch (error) {
    check('native-license-source', false, errorText(error))
    return null
  }
  try {
    const destination = payloadPath(directory, 'usr/share/doc/gladoffice/native-licenses')
    // the readable, non-executable and no-symlink rules, and every file byte for byte
    const actual = licenseInventory(destination, true)
    const ok = JSON.stringify(licenseInventory(sourceDirectory)) === JSON.stringify(actual)
    check(
      'native-license-payload',
      ok,
      ok
        ? 'Native notices and source/version inventory match the current generated inputs byte for byte'
        : 'Native notice payload differs from the current generated inputs',
    )
    return actual
  } catch (error) {
    check('native-license-payload', false, errorText(error))
    return null
  }
}

/** Inspects a local artifact. Never installs it or executes packaged code. */
export function verifyDeb(
  artifact,
  {
    config = packageSources(),
    architecture = { x64: 'amd64', arm64: 'arm64' }[process.arch],
    licensesDirectory = resolve(desktop, '../../dist/licenses'),
    nativeLicensesDirectory,
  } = {},
) {
  if (!architecture) throw new Error('Specify an expected Debian architecture for this host')
  const path = resolve(artifact)
  const isRpm = path.endsWith('.rpm')
  const format = isRpm ? FORMATS.rpm : FORMATS.deb
  const checks = []
  const check = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail })
  const metadata = Object.fromEntries(
    ['Package', 'Version', 'Architecture'].map((field) => [field, format.field(path, field)]),
  )
  check('package', metadata.Package === 'gladoffice', metadata.Package)
  // the package carries Debian's form of the app's version (deb-version.mjs), which rpm orders
  // the same way
  check(
    'version',
    metadata.Version === debianVersion(config.version),
    `${metadata.Version}; expected ${debianVersion(config.version)}`,
  )
  const packaged = isRpm ? RPM_ARCHITECTURES[architecture] : architecture
  check(
    'architecture',
    metadata.Architecture === packaged,
    `${metadata.Architecture}; expected ${packaged}`,
  )
  let payload
  const directory = mkdtempSync(join(tmpdir(), 'gladoffice-deb-inspect-'))
  try {
    format.extract(path, directory)
    payload = inspectPayload(directory, licensesDirectory, check)
    payload.nativeLicenses = inspectNativePayload(
      directory,
      nativeLicensesDirectory,
      architecture,
      check,
    )
    const entries = desktopFiles(join(directory, 'usr/share/applications')).map((file) => ({
      file,
      text: readFileSync(file, 'utf8'),
    }))
    const launchers = entries.filter(({ text }) => desktopEntry(text).Name === config.productName)
    check('launcher', launchers.length === 1, `${launchers.length} matching application launchers`)
    if (launchers.length === 1) {
      const { file, text } = launchers[0]
      const entry = desktopEntry(text)
      // the desktop file's name is the app id the window and the shortcut portal name
      check(
        'app-id',
        basename(file) === `${LINUX_APP_ID}.desktop` && entry.StartupWMClass === LINUX_APP_ID,
        `${basename(file)}, StartupWMClass ${entry.StartupWMClass ?? 'missing'}`,
      )
      check('exec', entry.Exec === `/${executable} %F`, entry.Exec ?? 'Missing Exec')
      check(
        'identity',
        entry.Type === 'Application' && entry.Terminal === 'false' && entry.Icon === 'gladoffice',
        'Application type, terminal setting and icon identity',
      )
      check(
        'template',
        !/\{\{[^}]*\}\}/.test(text),
        'All launcher template placeholders are resolved',
      )
      const mime = new Set((entry.MimeType ?? '').split(';').filter(Boolean))
      const missing = config.mimeTypes.filter((type) => !mime.has(type))
      check(
        'mime-types',
        missing.length === 0,
        missing.length
          ? `Missing: ${missing.join(', ')}`
          : 'All advertised MIME associations present',
      )
    }
    const binaryPath = join(directory, executable)
    try {
      const stat = lstatSync(binaryPath)
      const regularExecutable = stat.isFile() && (stat.mode & 0o111) !== 0
      check('executable', regularExecutable, `${executable} is a regular executable file`)
      if (regularExecutable) {
        const bytes = readFileSync(binaryPath)
        const elf =
          bytes.length >= 64 && bytes.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
        const machine = elf ? (bytes[5] === 1 ? bytes.readUInt16LE(18) : bytes.readUInt16BE(18)) : 0
        const expectedMachine = { amd64: 62, arm64: 183, i386: 3, armhf: 40 }[architecture]
        check(
          'elf',
          elf &&
            bytes[4] === (['amd64', 'arm64'].includes(architecture) ? 2 : 1) &&
            machine === expectedMachine,
          `ELF machine ${machine}; expected ${expectedMachine}`,
        )
      }
    } catch (error) {
      check('executable', false, error instanceof Error ? error.message : String(error))
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
  return {
    artifact: path,
    ok: checks.every((entry) => entry.ok),
    payload,
    checks,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: { licenses: { type: 'string' }, 'native-licenses': { type: 'string' } },
    })
    if (positionals.length !== 1 || !values['native-licenses'])
      throw new Error(
        'Usage: node apps/desktop/scripts/verify-deb.mjs <gladoffice.deb | gladoffice.rpm> --native-licenses <package.mjs stage/resources/licenses> [--licenses <web build licenses>]',
      )
    const report = verifyDeb(positionals[0], {
      nativeLicensesDirectory: values['native-licenses'],
      ...(values.licenses && { licensesDirectory: values.licenses }),
    })
    console.log(JSON.stringify(report, null, 2))
    if (!report.ok) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
