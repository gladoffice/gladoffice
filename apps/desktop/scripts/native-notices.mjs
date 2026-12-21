// SPDX-License-Identifier: Apache-2.0
/** Offline Linux Cargo notice inventory, independent of the browser graph. */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { allowedLicence } from '../../../tools/gen-web-notices.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const defaultRoot = resolve(here, '../../..')
const legalName = /^(?:licen[cs]e|copying|notice|copyright|ofl|patents)(?:[._-]|$)/i
const licenseName = /^(?:licen[cs]e|copying|ofl)(?:[._-]|$)/i
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const slash = (path) => path.replaceAll('\\', '/')
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))

/**
 * `linked`: the `name@version`s the root builds with, its own features (`linkedCrates`). Cargo
 * metadata resolves the workspace's features together, so without it the CLI's addon would list
 * the desktop shell's crates its core is built without (native-compute.md, The command line).
 */
export function nativePackages(metadata, linked) {
  if (
    !metadata.resolve?.root ||
    !Array.isArray(metadata.resolve.nodes) ||
    !Array.isArray(metadata.packages)
  )
    throw new Error('Cargo metadata must include a resolved native root and dependency graph.')
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]))
  const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]))
  const seen = new Set()
  const queue = [metadata.resolve.root]
  while (queue.length) {
    const id = queue.pop()
    if (seen.has(id)) continue
    const node = nodes.get(id)
    if (!node || !packages.has(id)) throw new Error(`Missing resolved native dependency: ${id}`)
    seen.add(id)
    for (const dep of node.deps) {
      const pkg = packages.get(dep.pkg)
      if (linked && pkg && !linked.has(`${pkg.name}@${pkg.version}`)) continue
      if (dep.dep_kinds.some(({ kind }) => kind === null || kind === 'normal' || kind === 'build'))
        queue.push(dep.pkg)
    }
  }
  return [...seen]
    .map((id) => packages.get(id))
    .sort((a, b) => compare(`${a.name}@${a.version}`, `${b.name}@${b.version}`))
}

function readText(path, file, source) {
  if (!lstatSync(path).isFile())
    throw new Error(`Legal text must be a regular file, not a symlink: ${path}`)
  const bytes = readFileSync(path)
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    // an older text saved as Windows-1252 (rav1e 0.8.1's PATENTS, the AOMedia patent licence)
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  if (!text.trim()) throw new Error(`Empty legal text: ${path}`)
  return { file, text, sha256: hash(bytes), bytes: bytes.length, ...(source ? { source } : {}) }
}

function legalTexts(directory, root = directory, legalDirectory = false) {
  const texts = []
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    compare(a.name, b.name),
  )) {
    if (['.git', 'target'].includes(entry.name)) continue
    const path = join(directory, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`Symlink in native legal source: ${path}`)
    if (entry.isDirectory())
      texts.push(
        ...legalTexts(
          path,
          root,
          legalDirectory || /^(?:licen[cs]es?|notices?)(?:[._-]|$)/i.test(entry.name),
        ),
      )
    else if (entry.isFile() && (legalDirectory || legalName.test(entry.name)))
      texts.push(readText(path, slash(relative(root, path))))
  }
  return texts
}

function supplementalTexts(pkg, revision, supplements, directory) {
  const key = `${pkg.name}@${pkg.version}`
  const entry = supplements.packages[key]
  if (!entry) {
    if (Object.keys(supplements.packages).some((name) => name.startsWith(`${pkg.name}@`)))
      throw new Error(`Unreviewed native supplement version: ${key}`)
    return []
  }
  if (!revision || revision !== entry.revision || pkg.license !== entry.license)
    throw new Error(`Native supplement source revision or license mismatch: ${key}`)
  return entry.texts.map(({ file, sha256, source }) => {
    const path = resolve(directory, file)
    const rel = relative(directory, path)
    if (isAbsolute(rel) || rel.startsWith('..'))
      throw new Error(`Supplement escapes its source directory: ${file}`)
    const text = readText(path, `LICENSE-supplement/${file}`, source)
    if (text.sha256 !== sha256) throw new Error(`Native supplement hash mismatch: ${key}/${file}`)
    return text
  })
}

/**
 * GladOffice's own path crates (the spreadsheet engine, the web build's tracer and MP3
 * wrapper the app also links natively; docs/spec/native-compute.md) are covered by the
 * distribution's root licence, as tools/gen-web-notices.mjs `WASM_WRAPPERS`; a vendored
 * crate (vtracer) has no `gladoffice-` name and keeps its notice.
 */
const ownCrate = (pkg) =>
  pkg.source == null && (pkg.name === 'xlsx-sidecar' || pkg.name.startsWith('gladoffice-'))

export function collectNativeInventory({
  metadata,
  target,
  lockBytes,
  supplements,
  supplementalRoot,
  additionalComponents = [],
  linked,
}) {
  // the addon ships on Linux, Windows and macOS (docs/spec/desktop-electron.md, Packaging and signing)
  if (!/^[a-z0-9_]+-[a-z0-9_-]+-(?:linux|windows|darwin)(?:-[a-z0-9_]+)?$/.test(target))
    throw new Error(`A concrete Linux, Windows or macOS target triple is required: ${target}`)
  const components = []
  for (const pkg of nativePackages(metadata, linked)) {
    if (pkg.id === metadata.resolve.root || ownCrate(pkg)) continue
    const directory = dirname(pkg.manifest_path)
    const vcsPath = join(directory, '.cargo_vcs_info.json')
    const revision = existsSync(vcsPath) ? (readJson(vcsPath).git?.sha1 ?? null) : null
    const texts = legalTexts(directory)
    if (pkg.license_file) {
      const path = resolve(directory, pkg.license_file)
      const rel = relative(directory, path)
      if (isAbsolute(rel) || rel.startsWith('..'))
        throw new Error(`Declared license escapes crate: ${pkg.name}`)
      if (!texts.some(({ file }) => file === slash(rel)))
        texts.push(readText(path, `LICENSE-declared/${slash(rel)}`))
    }
    texts.push(...supplementalTexts(pkg, revision, supplements, supplementalRoot))
    if (
      !texts.some(
        ({ file, text }) =>
          (licenseName.test(basename(file)) || file.startsWith('LICENSE-')) &&
          text.trim().length > 200,
      )
    )
      throw new Error(`Missing full license text for native crate ${pkg.name}@${pkg.version}`)
    if (!pkg.license && !pkg.license_file)
      throw new Error(`Missing declared native license: ${pkg.name}@${pkg.version}`)
    // the reviewed set (tools/web-notices/README.md, Licences the Rust graphs may carry)
    if (!allowedLicence(pkg.license))
      throw new Error(
        `Native crate ${pkg.name}@${pkg.version} is ${pkg.license || 'licensed only by a file'}, outside the reviewed licences`,
      )
    const sourceArchive =
      pkg.source === 'registry+https://github.com/rust-lang/crates.io-index'
        ? `https://static.crates.io/crates/${pkg.name}/${pkg.name}-${pkg.version}.crate`
        : null
    if (pkg.license?.includes('MPL-2.0') && !sourceArchive)
      throw new Error(`MPL source location requires review: ${pkg.name}`)
    components.push({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      source: pkg.source,
      repository: pkg.repository,
      sourceArchive,
      sourceRevision: revision,
      texts,
    })
  }
  components.push(...additionalComponents)
  components.sort((a, b) => compare(`${a.name}@${a.version}`, `${b.name}@${b.version}`))
  const mplSourceComponents = components
    .filter(({ license }) => license?.includes('MPL-2.0'))
    .map(({ name, version, sourceArchive, sourceRevision }) => ({
      name,
      version,
      sourceArchive,
      sourceRevision,
    }))
  const inventory = {
    schemaVersion: 1,
    target,
    lockfileSha256: hash(lockBytes),
    scope:
      'Reachable locked normal/build Cargo dependencies and active Rust standard-library notices. Dev-only edges are excluded; build/code generators are conservatively included. This is not a complete native installer compliance certification.',
    components: components.map(({ texts, ...component }) => ({
      ...component,
      texts: texts.map(({ text: _text, ...provenance }) => provenance),
    })),
    mplSourceComponents,
  }
  let text = `GladOffice native dependency notices\n\nTarget: ${target}\nCargo.lock SHA-256: ${inventory.lockfileSha256}\n${inventory.scope}\n\nOriginal license and copyright texts follow unchanged. Browser notices are separate.\nSystem libraries and packaging helpers require separate distribution review.\n\nMPL source availability\nThe following original crate archives provide the corresponding Source Code Form\nunder MPL-2.0. Retain source notices and make any covered modifications available\nwhen distributing executables. Metadata alone is not compliance certification.\n`
  for (const component of mplSourceComponents)
    text += `${component.name}@${component.version}: ${component.sourceArchive}\n`
  for (const component of components) {
    text += `\n${'='.repeat(78)}\n${component.name}@${component.version}\nLicense: ${component.license}\n`
    if (component.repository) text += `Repository: ${component.repository}\n`
    if (component.sourceArchive) text += `Original crate source: ${component.sourceArchive}\n`
    if (component.sourceRevision) text += `Published source revision: ${component.sourceRevision}\n`
    for (const original of component.texts) {
      text += `\n--- ${original.file} ---\n`
      if (original.source) text += `Provenance: ${original.source}\n`
      text += original.text + (original.text.endsWith('\n') ? '' : '\n')
    }
  }
  inventory.noticesSha256 = hash(text)
  return { inventory, text, components }
}

function run(command, args, cwd) {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
  }).trim()
}

function standardLibrary(root, rustc) {
  const sysroot = run(rustc, ['--print', 'sysroot'], root)
  const directory = join(sysroot, 'share/doc/rust')
  const texts = [readText(join(directory, 'COPYRIGHT-library.html'), 'COPYRIGHT-library.html')]
  const licenses = join(directory, 'licenses')
  for (const name of readdirSync(licenses).sort(compare))
    texts.push(readText(join(licenses, name), `licenses/${name}`))
  return {
    name: 'Rust standard library',
    version: run(rustc, ['--version'], root),
    license: 'MIT OR Apache-2.0, with original third-party exceptions',
    repository: 'https://github.com/rust-lang/rust',
    texts,
  }
}

/** The crates `manifest`'s package builds with for `target`, as `name@version` (`cargo tree`). */
export function linkedCrates({ root = defaultRoot, manifest, target, cargo = 'cargo' }) {
  const tree = run(
    cargo,
    [
      'tree',
      '--manifest-path',
      manifest,
      '-e',
      'normal,build',
      '--target',
      target,
      '--prefix',
      'none',
      '--format',
      '{p}',
      '--locked',
      '--offline',
    ],
    root,
  )
  return new Set(
    tree.split('\n').map((line) => {
      const [name, version] = line.split(' ')
      return `${name}@${version.replace(/^v/, '')}`
    }),
  )
}

function generateNativeNotices({ root = defaultRoot, target, output, manifest } = {}) {
  root = resolve(root)
  const cargo = process.env.CARGO || 'cargo'
  const rustc = process.env.RUSTC || 'rustc'
  target ||= process.env.CARGO_BUILD_TARGET || run(rustc, ['-vV'], root).match(/^host: (.+)$/m)?.[1]
  manifest = resolve(manifest || join(root, 'apps/desktop/native/node/Cargo.toml'))
  const metadata = JSON.parse(
    run(
      cargo,
      [
        'metadata',
        '--format-version',
        '1',
        '--locked',
        '--offline',
        '--filter-platform',
        target,
        '--manifest-path',
        manifest,
      ],
      root,
    ),
  )
  const result = collectNativeInventory({
    metadata,
    target,
    lockBytes: readFileSync(join(metadata.workspace_root, 'Cargo.lock')),
    supplements: readJson(join(here, 'native-notices/provenance.json')),
    supplementalRoot: join(here, 'native-notices'),
    additionalComponents: [standardLibrary(root, rustc)],
    linked: linkedCrates({ root, manifest, target, cargo }),
  })
  output = resolve(output || join(root, 'apps/desktop/native/target/native-notices'))
  if (existsSync(output)) {
    if (!lstatSync(output).isDirectory())
      throw new Error('Native output must be a regular directory')
    const expected = new Set(['THIRD-PARTY-NATIVE-NOTICES.txt', 'native-inventory.json'])
    for (const name of readdirSync(output)) {
      if (!expected.has(name) || !lstatSync(join(output, name)).isFile())
        throw new Error(`Unrelated or non-regular native output entry: ${name}`)
    }
  }
  mkdirSync(dirname(output), { recursive: true })
  const temporary = mkdtempSync(join(dirname(output), '.native-notices-'))
  try {
    const files = {
      'THIRD-PARTY-NATIVE-NOTICES.txt': result.text,
      'native-inventory.json': `${JSON.stringify(result.inventory, null, 2)}\n`,
    }
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(temporary, name), text, { flag: 'wx' })
    mkdirSync(output, { recursive: true })
    for (const name of Object.keys(files)) renameSync(join(temporary, name), join(output, name))
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
  return {
    output,
    target,
    components: result.inventory.components.length,
    mplSourceComponents: result.inventory.mplSourceComponents,
    noticesSha256: result.inventory.noticesSha256,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = {}
    for (let index = 2; index < process.argv.length; index += 2) {
      const flag = process.argv[index]
      if (
        !['--target', '--output', '--root', '--manifest'].includes(flag) ||
        !process.argv[index + 1]
      )
        throw new Error(`Unknown or incomplete argument: ${flag}`)
      options[flag.slice(2)] = process.argv[index + 1]
    }
    console.log(JSON.stringify(generateNativeNotices(options), null, 2))
  } catch (error) {
    console.error(`Native notices failed: ${error.stderr?.toString().trim() || error.message}`)
    process.exitCode = 1
  }
}

/** Validate a generated pair, including stale/incomplete publication detection. */
export function readNativeNoticeDirectory(directory, lockfileSha256, others = []) {
  if (!lstatSync(directory).isDirectory())
    throw new Error('Native notices must be a regular directory')
  const expected = ['THIRD-PARTY-NATIVE-NOTICES.txt', 'native-inventory.json']
  const names = [...expected, ...others].sort(compare)
  if (JSON.stringify(readdirSync(directory).sort(compare)) !== JSON.stringify(names))
    throw new Error('Missing or extra native notice payload files')
  const files = expected.map((file) => readText(join(directory, file), file))
  const inventory = JSON.parse(files[1].text)
  if (
    inventory.schemaVersion !== 1 ||
    !Array.isArray(inventory.components) ||
    !inventory.components.length
  )
    throw new Error('Native notice inventory is missing component provenance')
  if (inventory.noticesSha256 !== files[0].sha256)
    throw new Error('Native notice inventory/text hash mismatch')
  if (lockfileSha256 && inventory.lockfileSha256 !== lockfileSha256)
    throw new Error('Native notice Cargo.lock hash mismatch')
  return { inventory, files: files.map(({ file, sha256 }) => ({ path: file, sha256 })) }
}
