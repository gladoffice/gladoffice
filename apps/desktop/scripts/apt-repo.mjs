// SPDX-License-Identifier: Apache-2.0
// Builds the static apt repository for apt.gladoffice.com from one release's .deb
// (docs/spec/desktop.md, Apt repository): `dists/stable/{Release,InRelease,Release.gpg}`,
// `dists/stable/main/binary-amd64/Packages{,.gz}`, the public key, and a `_redirects` file
// that sends the package's pool path to the GitHub release asset (a Cloudflare Pages file
// may not exceed 25 MiB). The repository holds the newest version only.
//
//   node scripts/apt-repo.mjs <package.deb> <tag> <out dir> [--key <gpg key id>]
//     [--deb-url <url>] [--copy-deb]
//
// --key signs with that key from the keyring in GNUPGHOME; without it nothing is signed.
// --copy-deb puts the package itself in the pool (a local test; no redirect then).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { debianVersion } from './deb-version.mjs'
import { gzipSync } from 'node:zlib'
import { RELEASE_ASSETS } from './release-assets.mjs'

export const SUITE = 'stable'
export const COMPONENT = 'main'
export const ARCHITECTURE = 'amd64'
const APT_FOLDER = fileURLToPath(new URL('../apt/', import.meta.url))

const hash = (algorithm, bytes) => createHash(algorithm).update(bytes).digest('hex')

function run(command, args, input) {
  const result = spawnSync(command, args, { input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0)
    throw new Error(`${command}: ${result.error?.message || result.stderr.trim()}`)
  return result.stdout
}

/** The package's control fields, in their order, from `dpkg-deb -f`. */
export function controlOf(deb) {
  return run('dpkg-deb', ['-f', deb]).trimEnd()
}

/** One Packages stanza: the control fields, then where the package is and its hashes. */
export function packagesEntry(control, filename, bytes) {
  return [
    control,
    `Filename: ${filename}`,
    `Size: ${bytes.length}`,
    `MD5sum: ${hash('md5', bytes)}`,
    `SHA1: ${hash('sha1', bytes)}`,
    `SHA256: ${hash('sha256', bytes)}`,
    '',
  ].join('\n')
}

/** The Release file for the index files given as [path under the suite, bytes]. */
export function releaseFile(files, date = new Date()) {
  const lines = [
    'Origin: GladOffice',
    'Label: GladOffice',
    `Suite: ${SUITE}`,
    `Codename: ${SUITE}`,
    `Date: ${date.toUTCString()}`,
    `Architectures: ${ARCHITECTURE}`,
    `Components: ${COMPONENT}`,
    'Description: GladOffice desktop app',
  ]
  for (const [title, algorithm] of [
    ['MD5Sum', 'md5'],
    ['SHA1', 'sha1'],
    ['SHA256', 'sha256'],
  ]) {
    lines.push(`${title}:`)
    for (const [path, bytes] of files)
      lines.push(` ${hash(algorithm, bytes)} ${String(bytes.length).padStart(16)} ${path}`)
  }
  return `${lines.join('\n')}\n`
}

export function buildRepository(deb, tag, out, { key, debUrl, copyDeb = false } = {}) {
  const control = controlOf(deb)
  const field = (name) => control.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1]
  const [name, version] = [field('Package'), field('Version')]
  if (!name || !version) throw new Error(`${deb} has no Package or Version`)
  // the package's Debian version of the tag (deb-version.mjs): 1.0.0~alpha.1 for v1.0.0-alpha.1
  const expected = debianVersion(tag.replace(/^v/, ''))
  if (version !== expected)
    throw new Error(`${deb} is version ${version}; the tag ${tag} packages as ${expected}`)
  const filename = `pool/${COMPONENT}/${name[0]}/${name}/${name}_${version}_${ARCHITECTURE}.deb`
  const bytes = readFileSync(deb)

  rmSync(out, { recursive: true, force: true })
  const suite = join(out, 'dists', SUITE)
  const binary = join(suite, COMPONENT, `binary-${ARCHITECTURE}`)
  mkdirSync(binary, { recursive: true })
  const packages = Buffer.from(packagesEntry(control, filename, bytes))
  const packagesGz = gzipSync(packages, { level: 9 })
  writeFileSync(join(binary, 'Packages'), packages)
  writeFileSync(join(binary, 'Packages.gz'), packagesGz)
  const index = `${COMPONENT}/binary-${ARCHITECTURE}`
  const release = releaseFile([
    [`${index}/Packages`, packages],
    [`${index}/Packages.gz`, packagesGz],
  ])
  writeFileSync(join(suite, 'Release'), release)
  if (key) {
    const sign = ['--batch', '--yes', '--local-user', key, '--digest-algo', 'SHA512']
    writeFileSync(join(suite, 'InRelease'), run('gpg', [...sign, '--clearsign'], release))
    writeFileSync(
      join(suite, 'Release.gpg'),
      run('gpg', [...sign, '--armor', '--detach-sign'], release),
    )
  }
  for (const file of ['gladoffice.gpg', 'gladoffice.asc'])
    copyFileSync(join(APT_FOLDER, file), join(out, file))
  if (copyDeb) {
    mkdirSync(join(out, filename, '..'), { recursive: true })
    copyFileSync(deb, join(out, filename))
  } else {
    const target =
      debUrl ??
      `https://github.com/gladoffice/gladoffice/releases/download/${tag}/${RELEASE_ASSETS['linux-deb']}`
    // apt asks for a pre-release's ~ as %7e, and Cloudflare Pages compares the path as sent
    const paths = new Set([filename, filename.replaceAll('~', '%7e')])
    writeFileSync(
      join(out, '_redirects'),
      [...paths].map((path) => `/${path} ${target} 302\n`).join(''),
    )
  }
  // as on every Pages site (NO_ERROR_REPORTS in apps/web/config/static-headers.ts)
  writeFileSync(join(out, '_headers'), '/*\n  ! NEL\n  ! Report-To\n')
  return { filename, version, size: statSync(deb).size }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const option = (name) => {
    const at = args.indexOf(name)
    return at < 0 ? undefined : args.splice(at, 2)[1]
  }
  const key = option('--key')
  const debUrl = option('--deb-url')
  const copyDeb = args.includes('--copy-deb')
  const [deb, tag, out] = args.filter((arg) => arg !== '--copy-deb')
  if (!deb || !tag || !out) {
    console.error(
      'Usage: node scripts/apt-repo.mjs <package.deb> <tag> <out dir> [--key <id>] [--deb-url <url>] [--copy-deb]',
    )
    process.exit(2)
  }
  const built = buildRepository(deb, tag, out, { key, debUrl, copyDeb })
  console.log(`${out}: ${built.filename}${key ? ', signed' : ', unsigned'}`)
}
