// SPDX-License-Identifier: Apache-2.0
/** Reproduce notices from the shipped web graph, never the desktop dependency tree. */
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { allowedLicence, requireActiveRustc } from './web-notices/rust-licences.mjs'

export { allowedLicence, requireActiveRustc }

const HERE = dirname(fileURLToPath(import.meta.url))
const LEGAL = /^(?:licen[cs]e|copying|notice|copyright|ofl|patents)(?:[._-]|$)/i
// also a content-hashed gzip such as RareHan.ttf-<hash>.gz
const FONT = /\.(?:otf|ttf|woff2?|pfb)(?:[-.][\w-]*\.gz)?$/i
const slash = (path) => path.replaceAll('\\', '/')
const sorted = (items) => [...items].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
const read = (path) => readFileSync(path, 'utf8')

/**
 * A dictionary's README as text: many are in the 8-bit encoding their affix file names on its
 * SET line (README_ru_RU.txt in KOI8-R beside ru_RU.aff), else Windows-1252.
 */
export function dictionaryReadme(path) {
  const bytes = readFileSync(path)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    const name = basename(path)
      .replace(/^README[_-]/, '')
      .replace(/\.txt$/, '')
    const aff = [`${name}.aff`, `${name.replace('_', '-')}.aff`]
      .map((file) => join(dirname(path), file))
      .find((file) => existsSync(file))
    const set = aff && /^SET\s+(\S+)/m.exec(readFileSync(aff, 'latin1'))?.[1]
    for (const label of [set, 'windows-1252']) {
      if (!label || /^utf-?8$/i.test(label)) continue
      try {
        return new TextDecoder(label).decode(bytes)
      } catch {
        // an encoding name TextDecoder does not know
      }
    }
    return new TextDecoder('windows-1252').decode(bytes)
  }
}
const json = (path) => JSON.parse(read(path))
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')

function walk(directory, skip = new Set()) {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (skip.has(entry.name) || entry.isSymbolicLink()) return []
    const path = join(directory, entry.name)
    return entry.isDirectory() ? walk(path, skip) : [path]
  })
}

function textsAt(directory, recursive = false) {
  const paths = recursive
    ? walk(directory, new Set(['node_modules', '.git', 'target', 'tests', 'test', '__tests__']))
    : readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(directory, entry.name))
  return sorted(paths.filter((path) => LEGAL.test(basename(path))))
    .map((path) => ({ file: slash(relative(directory, path)), text: read(path) }))
    .filter(({ text }) => text.trim())
}

/**
 * The design editor's self-hosted fonts: every file is listed with its
 * sha256 in packages/fonts/hosted/<family>/faces.json and each family keeps
 * upstream license and any recorded local modifications.
 */
function designFontCatalog(root) {
  const fonts = join(root, 'packages/fonts/hosted')
  const byHash = new Map()
  if (!existsSync(join(fonts, 'manifest.json'))) return byHash
  const manifest = json(join(fonts, 'manifest.json'))
  for (const [name, family] of Object.entries(manifest.families)) {
    const faces = json(join(fonts, family.slug, 'faces.json'))
    for (const face of faces.faces)
      byHash.set(face.sha256, {
        name,
        slug: family.slug,
        license: family.license,
        licenseFile: family.licenseFile,
        source: family.source,
      })
  }
  return byHash
}

/**
 * The named legal files of an asset group (README, Licence files the asset groups need):
 * each must be there and not empty, so one cannot hide another's absence.
 */
function legalFiles(directory, names) {
  return names.map((file) => {
    const path = join(directory, file)
    if (!existsSync(path) || !read(path).trim())
      throw new Error(
        `Missing licence ${file} in ${directory}; the asset group needs every one it names.`,
      )
    return { file, text: read(path) }
  })
}
const SPEECH_LICENCES = [
  'LICENSE-kokoro.txt',
  'en/LICENSE-cmudict.txt',
  'zh/LICENSE-jieba.txt',
  'zh/LICENSE-pypinyin.txt',
]

export function requireLicense(label, texts) {
  // A metadata SPDX identifier, URL, copyright line, or NOTICE is not a license.
  const licenses = texts.filter(({ file }) =>
    // a prefixed name too: a font's own Hanazono-LICENSE.txt or NotoSans-OFL.txt
    /(?:^|[._-])(?:licen[cs]e|copying|ofl)(?:[._-]|$)/i.test(basename(file)),
  )
  if (!licenses.some(({ text }) => text.trim().length > 200)) {
    throw new Error(
      `Missing full license text for ${label}. Add a verified, version-bound upstream license; no SPDX-only fallback is allowed.`,
    )
  }
}

export function graphModules(graph) {
  if (
    !graph ||
    !graph.modules ||
    typeof graph.modules !== 'object' ||
    Array.isArray(graph.modules)
  ) {
    throw new Error('A successful web build graph with a modules object is required.')
  }
  const groups = Object.values(graph.modules)
  if (
    !groups.length ||
    groups.some((group) => !Array.isArray(group) || group.some((id) => typeof id !== 'string'))
  ) {
    throw new Error('Web graph modules must contain nonempty chunk-to-module arrays.')
  }
  const modules = sorted(new Set(groups.flat()))
  if (!modules.length) throw new Error('Refusing an empty or failed web build graph.')
  return modules
}

function modulePath(root, id) {
  const clean = (id.includes('\0') ? id.slice(id.lastIndexOf('\0') + 1) : id)
    .replace(/\?.*$/, '')
    .replace(/^commonjs-(?:proxy|external):/, '')
  return isAbsolute(clean) ? clean : resolve(root, clean)
}

export function npmPackages(root, modules) {
  const packages = new Map()
  for (const id of modules) {
    const path = slash(modulePath(root, id))
    const match = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)(?:\/|$)/.exec(path)
    if (!match) continue
    const directory = resolve(match[1], match[2])
    const manifest = join(directory, 'package.json')
    if (!existsSync(manifest))
      throw new Error(`Cannot resolve bundled npm package from module: ${id}`)
    const pkg = json(manifest)
    const canonical = realpathSync(directory)
    if (!packages.has(canonical)) packages.set(canonical, { directory, pkg })
  }
  return [...packages.values()].sort((a, b) =>
    `${a.pkg.name}@${a.pkg.version}`.localeCompare(`${b.pkg.name}@${b.pkg.version}`),
  )
}

/** The installed package `name` as Node resolves it from the directory `from`, or null. */
function installedPackage(from, name) {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dirname(directory) === directory) return null
  }
}

const provenance = () => json(join(HERE, 'web-notices/provenance.json'))

/**
 * The package a source-map path belongs to: the innermost `node_modules/<name>/` (pnpm writes
 * `.pnpm/<name>@<version>/node_modules/<name>/`); a bundler that wrote a package's own
 * `src/` as `node_modules/src` (html2canvas) means the package before it.
 */
export function sourcePackage(source) {
  const names = [...source.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)]
    .map((match) => match[1])
    .filter((name) => !name.startsWith('.') && name !== 'src')
  return names.at(-1)
}

/**
 * The packages a prebuilt file of the graph carries inside it (tools/web-notices/README.md,
 * Bundles that carry other packages): those its source map names, else the reviewed list in
 * provenance.json `embedded` with their dependencies. Each comes with the package carrying it.
 * A carried package that is not installed must be in `carried`: the carrying package's
 * reviewed supplements hold its notice. The CLI build lists them too (packages/cli/build.mjs).
 */
export function carriedPackages(root, modules, packages = npmPackages(root, modules)) {
  const { embedded = {}, carried = {} } = provenance()
  const files = modules.map((id) => slash(modulePath(root, id)))
  const found = []
  const add = (from, name, host, withDependencies) => {
    const directory = installedPackage(from, name)
    if (!directory) {
      if (carried[host]?.includes(name)) return
      throw new Error(
        `Cannot find ${name}, inside ${host}; install it or review a supplement for its notice.`,
      )
    }
    // by place, not name: csso's own css-tree 2.2.1 is carried beside SVGO's 3.2.1
    const canonical = realpathSync(directory)
    if (found.some((other) => other.canonical === canonical)) return
    const pkg = json(join(directory, 'package.json'))
    found.push({ directory, canonical, pkg, host })
    if (withDependencies)
      for (const dependency of Object.keys(pkg.dependencies ?? {}))
        add(directory, dependency, host, true)
  }
  for (const { directory, pkg } of packages) {
    const host = `${pkg.name}@${pkg.version}`
    if (!embedded[host] && Object.keys(embedded).some((key) => key.startsWith(`${pkg.name}@`)))
      throw new Error(
        `Unreviewed list of the packages inside ${host}; review its prebuilt file and update provenance.`,
      )
    const prefix = `${slash(directory)}/`
    const maps = files.filter((file) => file.startsWith(prefix) && existsSync(`${file}.map`))
    const names = new Set()
    for (const map of maps)
      for (const source of json(`${map}.map`).sources ?? []) {
        const name = sourcePackage(source)
        if (name && name !== pkg.name) names.add(name)
      }
    for (const name of sorted(names)) add(directory, name, host, false)
    for (const name of embedded[host] ?? []) add(directory, name, host, true)
  }
  return found
}

/** The extracted-comments files (webpack's `<file>.LICENSE.txt`) beside the graph's files. */
function bundleCommentFiles(root, directory, modules) {
  const prefix = `${slash(directory)}/`
  return sorted(
    new Set(
      modules
        .map((id) => `${slash(modulePath(root, id))}.LICENSE.txt`)
        .filter((file) => file.startsWith(prefix) && existsSync(file)),
    ),
  ).map((file) => ({ file: file.slice(prefix.length), text: read(file) }))
}

/** Every npm package of the graph, and every package carried inside one, as notice components. */
function npmComponents(root, modules, packages = npmPackages(root, modules)) {
  const components = []
  const seen = new Set()
  for (const { directory, pkg, host } of [
    ...packages,
    ...carriedPackages(root, modules, packages),
  ]) {
    const canonical = realpathSync(directory)
    if (seen.has(canonical)) continue
    seen.add(canonical)
    const name = `npm: ${pkg.name}@${pkg.version}${host ? ` (inside ${host})` : ''}`
    const supplements = versionedSupplement(pkg.name, pkg.version)
    // A nested dependency's LICENSE cannot stand in for the containing npm
    // package's own license. Additional embedded notices are still retained.
    requireLicense(name, [...textsAt(directory), ...supplements])
    const texts = [
      ...textsAt(directory, true),
      ...bundleCommentFiles(root, directory, modules),
      ...supplements,
    ]
    const description = host
      ? `Carried inside a prebuilt file of ${host}; the installed release its version range allows.`
      : ''
    components.push({ name, license: spdx(pkg), source: repository(pkg), texts, description })
  }
  return components
}

/**
 * Modules of the graph outside node_modules whose header names another licence than
 * Apache-2.0 (tools/web-notices/README.md, Derived source outside vendor/): each needs a
 * reviewed `derived` entry whose marker its header carries; the template library's own MIT
 * code is GladOffice's.
 */
function derivedComponents(root, modules) {
  const entries = provenance().derived ?? []
  const byEntry = new Map()
  for (const id of modules) {
    const path = modulePath(root, id)
    const local = slash(relative(root, path))
    if (local.startsWith('..') || /(?:^|\/)(?:node_modules|vendor)\//.test(local)) continue
    if (local.startsWith('packages/templates/') || !existsSync(path)) continue
    const head = read(path).split('\n', 6).join('\n')
    const licence = /SPDX-License-Identifier:\s*([A-Za-z0-9.+-]+)/.exec(head)?.[1]
    if (!licence || licence.startsWith('Apache-2.0')) continue
    const entry = entries.find(({ marker }) => head.includes(marker))
    if (!entry)
      throw new Error(
        `${local} says ${licence} but names no reviewed upstream; add its licence to provenance.json derived.`,
      )
    byEntry.set(entry, [...(byEntry.get(entry) ?? []), local])
  }
  return [...byEntry].map(([entry, files]) => {
    const text = read(join(HERE, 'web-notices', entry.file))
    if (hash(text) !== entry.sha256)
      throw new Error(`Changed derived-source license ${entry.file}; review provenance.`)
    return {
      name: `Derived source: ${entry.name}`,
      license: entry.license,
      source: entry.source,
      texts: [{ file: `LICENSE-supplement-${basename(entry.file)}`, text }],
      description: `GladOffice code adapted from ${entry.name}; these files keep its licence:\n${sorted(new Set(files)).join('\n')}`,
    }
  })
}

/** Include target-selected dependencies and code generators, excluding dev-only edges. */
export function rustPackages(metadata) {
  if (!metadata.resolve?.root || !Array.isArray(metadata.resolve.nodes)) {
    throw new Error('Cargo metadata must include the resolved WASM root and dependency graph.')
  }
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]))
  const seen = new Set()
  const queue = [metadata.resolve.root]
  while (queue.length) {
    const id = queue.shift()
    if (seen.has(id)) continue
    seen.add(id)
    const node = nodes.get(id)
    if (!node) throw new Error(`Cargo resolve node missing: ${id}`)
    for (const dep of node.deps) {
      if (dep.dep_kinds.some(({ kind }) => kind !== 'dev')) queue.push(dep.pkg)
    }
  }
  return metadata.packages
    .filter((pkg) => seen.has(pkg.id))
    .sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`))
}

function cargoMetadata(root, manifest) {
  try {
    return JSON.parse(
      execFileSync(
        process.env.CARGO || 'cargo',
        [
          'metadata',
          '--format-version',
          '1',
          '--locked',
          '--offline',
          '--filter-platform',
          'wasm32-unknown-unknown',
          '--manifest-path',
          join(root, manifest),
        ],
        {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      ),
    )
  } catch (error) {
    throw new Error(
      `WASM notices require cargo metadata and the exact locked crate sources. Use the same Cargo environment as build:wasm. ${/** @type {{ stderr?: Buffer }} */ (error).stderr?.toString().trim() || /** @type {Error} */ (error).message}`,
      { cause: error },
    )
  }
}

function rustStandardLibrary(root) {
  const rustc =
    process.env.RUSTC ||
    (process.env.CARGO?.includes('/') ? join(dirname(process.env.CARGO), 'rustc') : 'rustc')
  const run = (args) =>
    execFileSync(rustc, args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  const sysroot = run(['--print', 'sysroot'])
  const directory = join(sysroot, 'share/doc/rust')
  const copyright = join(directory, 'COPYRIGHT-library.html')
  if (!existsSync(copyright)) {
    throw new Error(
      `Missing Rust standard-library copyright inventory in ${directory}. Install the matching Rust distribution legal documentation.`,
    )
  }
  const licenses = join(directory, 'licenses')
  return {
    name: `Rust standard library: ${run(['--version'])}`,
    commit: /^commit-hash: ([0-9a-f]{40})$/m.exec(run(['-vV']))?.[1],
    texts: [
      {
        file: 'COPYRIGHT-library.html (original compiler-distribution inventory)',
        text: read(copyright),
      },
      ...sorted(walk(licenses)).map((path) => ({
        file: `LICENSE-${basename(path)}`,
        text: read(path),
      })),
    ],
  }
}

function samePublishedRevision(first, second) {
  const revision = (directory) => {
    const path = join(directory, '.cargo_vcs_info.json')
    return existsSync(path) ? json(path).git?.sha1 : undefined
  }
  const expected = revision(first)
  return Boolean(expected && expected === revision(second))
}

function versionedSupplement(name, version) {
  const manifest = provenance()
  const entry = manifest.packages[`${name}@${version}`]
  if (!entry && Object.keys(manifest.packages).some((key) => key.startsWith(`${name}@`))) {
    throw new Error(
      `Unreviewed supplemental licenses for ${name}@${version}; review the new version and update provenance.`,
    )
  }
  if (!entry) return []
  return entry.map(({ file, sha256, source }) => {
    const text = read(join(HERE, 'web-notices', file))
    if (hash(text) !== sha256)
      throw new Error(`Changed supplemental license ${file}; review provenance before shipping.`)
    return { file: `LICENSE-supplement-${basename(file)}`, text: `Source: ${source}\n\n${text}` }
  })
}

function spdx(pkg) {
  if (pkg.name === 'ot-text-unicode' && pkg.version === '4.0.0') {
    return 'Published README terms (described there as MIT; package.json says ISC)'
  }
  return typeof pkg.license === 'string'
    ? pkg.license
    : pkg.license?.type || 'See original license texts'
}

function repository(pkg) {
  return (
    (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) ||
    pkg.homepage ||
    ''
  )
}

/** GladOffice's own WASM wrapper crates: covered by the distribution's root licences. */
const WASM_WRAPPERS = [
  'gladoffice-xlsx-wasm',
  'xlsx-sidecar',
  'gladoffice-mp3-wasm',
  'gladoffice-trace-wasm',
]

/** packages/xlsx-wasm/rust/no-zopfli, our own code under the name of a crate it replaces. */
const isStandIn = (pkg) => pkg.name === 'zopfli' && !pkg.source

/**
 * The Rust standard library and every locked wasm32 crate of the given WASM manifests
 * (relative to `root`) as notice components, the wrapper crates left out; `crates` counts the
 * crates. The web build's notices and the CLI package's THIRD-PARTY-LICENSES.txt both use it.
 */
export function rustComponents(root, manifests, wrappers = WASM_WRAPPERS) {
  const crates = [
    ...new Map(
      manifests
        .flatMap((manifest) => rustPackages(cargoMetadata(root, manifest)))
        .map((pkg) => [pkg.id, pkg]),
    ).values(),
  ].filter((pkg) => !wrappers.includes(pkg.name) && !isStandIn(pkg))
  for (const pkg of crates)
    if (!allowedLicence(pkg.license))
      throw new Error(
        `Rust/WASM: ${pkg.name}@${pkg.version} is ${pkg.license || 'without a licence expression'}, outside the reviewed licences (tools/web-notices/README.md).`,
      )
  const standardLibrary = rustStandardLibrary(root)
  const components = [
    {
      name: standardLibrary.name,
      license: 'MIT OR Apache-2.0, with original third-party exceptions',
      source: 'https://github.com/rust-lang/rust',
      texts: standardLibrary.texts,
      description:
        'Complete standard-library notice inventory from the active Rust toolchain, conservatively including its platform-specific components. The wasm32 binary uses a subset.',
    },
  ]
  const byName = new Map(crates.map((pkg) => [pkg.name, pkg]))
  for (const pkg of crates) {
    const directory = dirname(pkg.manifest_path)
    let texts = textsAt(directory, true)
    if (pkg.license_file && !texts.some(({ file }) => file === pkg.license_file)) {
      texts.push({
        file: `LICENSE (${pkg.license_file})`,
        text: read(resolve(directory, pkg.license_file)),
      })
    }
    if (pkg.name === 'bitcode_derive' && pkg.version === '0.6.9' && !texts.length) {
      const parent = byName.get('bitcode')
      if (
        parent?.version === pkg.version &&
        parent.repository?.replace(/\/$/, '') === pkg.repository?.replace(/\/$/, '') &&
        samePublishedRevision(directory, dirname(parent.manifest_path))
      ) {
        texts = textsAt(dirname(parent.manifest_path))
      }
    }
    if (pkg.name === 'flo_curves' && pkg.version === '0.3.1' && !texts.length) {
      // The 0.3.1 release (Apache-2.0 in its manifest) predates the repository's LICENSE
      // file; the same repository's later release in the lock carries that Apache-2.0 text.
      const later = crates.find(
        (other) =>
          other.name === 'flo_curves' &&
          other.version !== '0.3.1' &&
          other.repository?.replace(/\/$/, '') === pkg.repository?.replace(/\/$/, ''),
      )
      if (later) texts = textsAt(dirname(later.manifest_path))
    }
    components.push({
      name: `Rust/WASM: ${pkg.name}@${pkg.version}`,
      license:
        ['bitcode', 'bitcode_derive'].includes(pkg.name) && pkg.version === '0.6.9'
          ? 'MIT (selected from MIT OR Apache-2.0)'
          : spdx(pkg),
      source: repository(pkg),
      texts,
      directory,
      description:
        'Locked wasm32 dependency or build/code-generation dependency. Original license texts retain upstream ownership.',
    })
  }
  return { components, crates: crates.length, rustc: standardLibrary.commit }
}

export function generateWebNotices({
  root = resolve(HERE, '..'),
  graph,
  output,
  dist = join(root, 'dist'),
  // the GladOffice font files the build serves outside dist (the font site, or the
  // dist/fonts/ folder written after the notices; docs/spec/architecture.md, Fonts site)
  fonts,
  // Remove Background's runtime and model, written into cutout/ after the notices
  // (apps/web/config/heavy-files.ts; docs/spec/architecture.md, Heavy files on use)
  cutout = false,
  // speech's model, voices and G2P data, written into tts/ after the notices when the build
  // ships them (packages/tts/files/; docs/spec/tts.md, 1 and 6), and speech to text's models
  // (packages/stt/files/; docs/spec/stt.md, 3)
  speech = false,
  // the desktop app's spelling dictionaries, served from the font site's dict/ when the build
  // has them (packages/fonts/dict/; docs/spec/desktop-electron.md, Spelling in the documents
  // editor)
  dictionaries = false,
  // lottie-web, inlined into the content origin's Lottie page (apps/web/config/usercontent.ts;
  // docs/spec/architecture.md, Outside content)
  contentSite = false,
}) {
  root = resolve(root)
  dist = resolve(dist)
  output = resolve(output || join(dist, 'licenses/THIRD-PARTY-NOTICES.txt'))
  graph = typeof graph === 'string' ? json(resolve(graph)) : graph
  const modules = graphModules(graph)
  const files = sorted(walk(dist))
  const components = []
  const add = (name, license, source, texts, description = '') => {
    requireLicense(name, texts)
    components.push({ name, license, source, texts, description })
  }
  const packages = npmPackages(root, modules)
  const pdfCopied = files.filter((path) => slash(relative(dist, path)).startsWith('pdfjs/'))
  if (pdfCopied.length && !packages.some(({ pkg }) => pkg.name === 'pdfjs-dist')) {
    const directory = join(root, 'node_modules/pdfjs-dist')
    packages.push({ directory, pkg: json(join(directory, 'package.json')) })
  }
  // HarfBuzz's subsetter wasm is a copied asset, not a module of the graph: its package
  // (and the native engine notices the reviewed supplement carries) must still be listed.
  const hbCopied = files.some((path) => /[/\\]harfbuzz-subset[^/\\]*\.wasm$/.test(path))
  if (hbCopied && !packages.some(({ pkg }) => pkg.name === 'harfbuzzjs')) {
    const directory = join(root, 'node_modules/harfbuzzjs')
    packages.push({ directory, pkg: json(join(directory, 'package.json')) })
  }
  if (contentSite && !packages.some(({ pkg }) => pkg.name === 'lottie-web')) {
    const directory = join(root, 'node_modules/lottie-web')
    packages.push({ directory, pkg: json(join(directory, 'package.json')) })
  }
  if (cutout && !packages.some(({ pkg }) => pkg.name === 'onnxruntime-web')) {
    const directory = join(root, 'node_modules/onnxruntime-web')
    packages.push({ directory, pkg: json(join(directory, 'package.json')) })
  }
  components.push(...npmComponents(root, modules, packages), ...derivedComponents(root, modules))

  if (cutout) {
    const assets = join(root, 'packages/cutout/assets')
    const licences = (...names) => legalFiles(assets, names)
    add(
      'Model: U²-Net small (u2netp), fp16 (Remove Background)',
      'Apache-2.0 (weights); MIT (ONNX export, rembg)',
      'https://github.com/xuebinqin/U-2-Net',
      licences('LICENSE-U-2-Net', 'LICENSE-rembg.txt'),
      'U-2-Net weights by Xuebin Qin et al. (Apache-2.0), in the ONNX export published with rembg (MIT); converted to fp16 weights by GladOffice (ASSET-MODIFICATIONS.md).',
    )
    add(
      'Model: Real-ESRGAN realesr-general-x4v3, fp16 (Smart Upscale & Enhance)',
      'BSD-3-Clause',
      'https://github.com/xinntao/Real-ESRGAN',
      licences('LICENSE-Real-ESRGAN'),
      'Real-ESRGAN weights by Xintao Wang (BSD-3-Clause), converted to ONNX with fp16 weights by GladOffice (ASSET-MODIFICATIONS.md). Trained by its authors on DF2K (DIV2K and Flickr2K) and OST; DIV2K is made available for academic research purpose only, and Flickr2K and OST state no licence.',
    )
    add(
      'Model: MI-GAN 512 (Places2), fp16 (image editor AI fill)',
      'MIT (code and weights)',
      'https://github.com/Picsart-AI-Research/MI-GAN',
      legalFiles(join(assets, 'inpaint'), ['LICENSE-MI-GAN']),
      'MI-GAN by Picsart AI Research, its ONNX pipeline converted to fp16 weights by GladOffice (ASSET-MODIFICATIONS.md). Trained on Places2, offered for academic research and education purposes.',
    )
    add(
      'Model: NAFNet-SIDD-width32, fp16 (image editor Smart Denoise)',
      'MIT (code); Apache-2.0 (BasicSR parts)',
      'https://github.com/megvii-research/NAFNet',
      legalFiles(join(assets, 'denoise'), ['LICENSE-NAFNet']),
      'NAFNet by Megvii Research, converted to ONNX with fp16 weights by GladOffice (ASSET-MODIFICATIONS.md). Trained on SIDD, which its authors publish under the MIT License.',
    )
    add(
      'Models: PP-OCRv6 small, PP-OCRv5 mobile and PP-LCNet page orientation (Recognize text in the desktop app)',
      'Apache-2.0 (code and weights)',
      'https://github.com/PaddlePaddle/PaddleOCR',
      legalFiles(join(assets, 'ppocr'), ['LICENSE-PaddleOCR']),
      'PaddleOCR models by the PaddlePaddle authors, their first and last steps moved into the ONNX graphs by GladOffice, the weights unchanged (ASSET-MODIFICATIONS.md).',
    )
  }

  // the README of each dictionary names its authors and licence
  const dictionarySources = join(root, 'packages/fonts/dict/source')
  if (dictionaries && existsSync(dictionarySources)) {
    const readmes = sorted(walk(dictionarySources))
      .filter((path) => /^README/.test(basename(path)))
      .map((path) => ({
        file: slash(relative(dictionarySources, path)),
        text: dictionaryReadme(path),
      }))
    add(
      "Spelling dictionaries: Chromium's hunspell_dictionaries (desktop app, served from the font site's dict/)",
      'GPL-2.0, GPL-3.0, LGPL-2.1, LGPL-3.0 or MPL-1.1 for most; Apache-2.0, MIT or BSD-like for some; see each README',
      'https://chromium.googlesource.com/chromium/deps/hunspell_dictionaries',
      [...textsAt(dictionarySources, true), ...readmes],
      "Chromium's .bdic builds of the dictionaries, unchanged; each dictionary's .dic, .aff and .dic_delta sources are served beside them in dict/source/ (tools/spell-dicts.mjs).",
    )
  }

  const speechFiles = join(root, 'packages/tts/files')
  if (speech && existsSync(join(speechFiles, 'model.onnx'))) {
    add(
      'Model: Kokoro-82M v1.1-zh, its voices and the speech G2P data (text to speech)',
      'Apache-2.0 (model and voices); see the texts for the G2P data',
      'https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh',
      [
        ...legalFiles(speechFiles, SPEECH_LICENCES),
        ...textsAt(speechFiles, true).filter(({ file }) => !SPEECH_LICENCES.includes(file)),
      ],
      "Kokoro-82M v1.1-zh by hexgrad (Apache-2.0), in the onnx-community ONNX export; its model card says the Chinese speakers' data was licensed from LongMaoData. One English voice (am_adam) is from Kokoro-82M v1.0 (Apache-2.0). Quantised and packed by GladOffice (ASSET-MODIFICATIONS.md). Traditional Chinese is looked up with a character table from OpenCC (https://github.com/BYVoid/OpenCC, Apache-2.0).",
    )
  }

  const sttFiles = join(root, 'packages/stt/files')
  if (speech && existsSync(join(sttFiles, 'vad.onnx.gz'))) {
    add(
      'Model: Whisper base, small and large-v3-turbo (desktop app), Silero VAD v6, OpenCC character tables (speech to text)',
      'MIT (Whisper and Silero VAD, code and weights); Apache-2.0 (OpenCC data)',
      'https://github.com/openai/whisper',
      textsAt(sttFiles),
      'Whisper by OpenAI, exported to ONNX and quantised to 8 bits by GladOffice (ASSET-MODIFICATIONS.md), trained on audio and transcripts collected from the internet (not published). Silero VAD v6 by the Silero Team (MIT), unmodified. Chinese is put into one script with single-character tables from OpenCC (https://github.com/BYVoid/OpenCC, Apache-2.0), shipped in the worker.',
    )
  }

  const translateFiles = join(root, 'packages/translate/files')
  if (existsSync(join(translateFiles, 'engine.wasm.gz'))) {
    add(
      'Model: Bergamot translation engine and the Firefox Translations models (offline translation)',
      'MPL-2.0',
      'https://github.com/mozilla/translations',
      textsAt(translateFiles),
      'By Mozilla, unmodified but for the packing (ASSET-MODIFICATIONS.md). The source of the engine is at the address above.',
    )
  }

  // PDF.js copies CMaps, standard fonts and codec binaries, each with its own
  // copyright/license. Read the files actually copied into this distribution.
  for (const directory of sorted(
    new Set(pdfCopied.filter((path) => LEGAL.test(basename(path))).map(dirname)),
  )) {
    add(
      `PDF.js assets: ${slash(relative(dist, directory))}`,
      'See original license texts',
      'https://github.com/mozilla/pdf.js',
      textsAt(directory),
    )
  }
  for (const path of pdfCopied.filter(
    (path) => FONT.test(path) || path.endsWith('.wasm') || path.endsWith('.bcmap'),
  )) {
    if (!textsAt(dirname(path)).some(({ file }) => /^(?:license|copying)/i.test(file))) {
      throw new Error(`Copied PDF.js asset has no accompanying license: ${relative(dist, path)}`)
    }
  }

  // Vendored source has its own license; it is not relicensed as GladOffice's Apache-2.0.
  const vendors = new Set()
  for (const id of modules) {
    const path = modulePath(root, id)
    const local = slash(relative(root, path))
    // the outermost vendored directory: foliate-js keeps its own vendor/ inside
    const match = /^(.*?\/vendor\/[^/]+)\//.exec(local)
    if (match && !local.startsWith('..')) vendors.add(match[1])
  }
  for (const directory of sorted(vendors)) {
    const absolute = join(root, directory)
    const texts = textsAt(absolute, true)
    const readme = join(absolute, 'README.md')
    if (existsSync(readme))
      texts.push({ file: 'README.md (source and modification history)', text: read(readme) })
    add(`Vendored source: ${directory}`, 'See original license texts', directory, texts)
  }

  const fontAssets = files.filter(
    (path) => FONT.test(path) && !slash(relative(dist, path)).startsWith('pdfjs/'),
  )
  if (fonts) fontAssets.push(...sorted(walk(resolve(fonts))).filter((path) => FONT.test(path)))
  if (fontAssets.length) {
    const catalog = json(join(HERE, 'web-notices/font-provenance.json'))
    const byHash = new Map(catalog.fonts.map((font) => [font.sha256, font]))
    const design = designFontCatalog(root)
    const designUsed = new Map()
    const used = new Map()
    for (const path of fontAssets) {
      const digest = hash(readFileSync(path))
      const designFamily = design.get(digest)
      if (designFamily) {
        designUsed.set(designFamily.slug, designFamily)
        continue
      }
      const font = byHash.get(digest)
      if (!font)
        throw new Error(
          `Unreviewed bundled font ${relative(dist, path)} (sha256 ${digest}); update verified font provenance.`,
        )
      if (!used.has(font.source)) used.set(font.source, font)
    }
    for (const font of [...used.values()].sort((a, b) => a.source.localeCompare(b.source))) {
      const licenseFile =
        font.licenseFile ??
        (font.license === 'OFL-1.1' ? 'apps/docs/src/renderer/fonts/LICENSE-OFL.txt' : 'LICENSE')
      add(
        `Font: ${basename(font.source)}`,
        font.license,
        font.source,
        [
          { file: 'Embedded font copyright and license records', text: font.notices },
          { file: licenseFile, text: read(join(root, licenseFile)) },
        ],
        font.description || '',
      )
    }
    for (const family of [...designUsed.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const directory = `packages/fonts/hosted/${family.slug}`
      add(
        `Font: ${family.name} (design fonts)`,
        family.license,
        directory,
        [{ file: family.licenseFile, text: read(join(root, directory, family.licenseFile)) }],
        family.source
          ? `Source: ${family.source.url}, ${family.source.version}\n` +
              family.source.files.map((file) => `${file.file} SHA-256: ${file.sha256}`).join('\n') +
              `\n${family.source.modification}`
          : 'Unmodified Google Fonts files, verified by the sha256 in faces.json.',
      )
    }
  }

  const manifests = []
  if (
    files.some((path) => /gladoffice_xlsx_wasm_bg[^/]*\.wasm$/.test(path)) ||
    modules.some((id) => /packages\/xlsx-wasm\//.test(slash(id)))
  )
    manifests.push('packages/xlsx-wasm/rust/Cargo.toml')
  if (
    files.some((path) => /rusty_mp3[^/]*\.wasm$/.test(path)) ||
    modules.some((id) => /packages\/audio-core\/src\/encoders\/mp3\.ts/.test(slash(id)))
  )
    manifests.push('tools/mp3-wasm/Cargo.toml')
  if (
    files.some((path) => /trace[^/]*\.wasm$/.test(path)) ||
    modules.some((id) => /packages\/trace-wasm\//.test(slash(id)))
  )
    manifests.push('packages/trace-wasm/rust/Cargo.toml')
  let rustCrates = 0
  if (manifests.length) {
    const rust = rustComponents(root, manifests)
    rustCrates = rust.crates
    // the crates' own WASM, not PDF.js's prebuilt qcms (README, Rust toolchain)
    const built = files.filter(
      (path) =>
        !slash(relative(dist, path)).startsWith('pdfjs/') &&
        /(?:gladoffice_xlsx_wasm_bg|rusty_mp3|trace)[^/\\]*\.wasm$/.test(path),
    )
    if (rust.rustc)
      requireActiveRustc(
        built.map((path) => [slash(relative(dist, path)), readFileSync(path)]),
        rust.rustc,
      )
    for (const c of rust.components) add(c.name, c.license, c.source, c.texts, c.description)
  }

  // the bundled AAC encoder (tools/aac-wasm): a copied asset built from a C library, so no
  // npm or Cargo graph lists it; its licence is kept beside its build script
  if (
    files.some((path) => /fdk_aac[^/\\]*\.wasm$/.test(path)) ||
    modules.some((id) => /packages\/audio-core\/src\/encoders\/fdk-aac\.ts/.test(slash(id)))
  )
    add(
      'fdk-aac-free 2.0.3 (Third-Party Modified Version of the Fraunhofer FDK AAC Codec Library for Android)',
      'FDK-AAC',
      'https://src.fedoraproject.org/rpms/fdk-aac-free (source archive offered in NOTICE.md)',
      [
        {
          file: 'LICENSE-FDK-AAC.txt',
          text: read(join(root, 'tools/aac-wasm/LICENSE-FDK-AAC.txt')),
        },
      ],
      'The AAC-LC encoder only, unmodified, compiled to WebAssembly (fdk_aac.wasm) with GladOffice’s Apache-2.0 interface (tools/aac-wasm); used where the browser cannot encode AAC.',
    )

  const unicode = () => [
    {
      file: 'LICENSE-UNICODE.txt',
      text: read(join(HERE, 'web-notices/licenses/unicode-license-v3.txt')),
    },
  ]
  if (packages.some(({ pkg }) => pkg.name === 'harfbuzzjs')) {
    add(
      'Unicode Character Database 17.0.0',
      'Unicode-3.0',
      'https://www.unicode.org/Public/17.0.0/ucd/ (HarfBuzz character tables)',
      unicode(),
    )
  }
  // GladOffice's own JSON, so no package lists it (tools/windows-zones.mjs)
  if (modules.some((id) => /packages\/viewer-calendar\/src\/windows-zones\.json/.test(slash(id))))
    add(
      'Unicode CLDR 48: Windows time zone names',
      'Unicode-3.0',
      'https://github.com/unicode-org/cldr (common/supplemental/windowsZones.xml)',
      unicode(),
      'The "001" rows of windowsZones.xml, the names unchanged, in packages/viewer-calendar/src/windows-zones.json (tools/windows-zones.mjs): the Calendar viewer maps Windows time zone names to IANA time zones with them.',
    )
  // packages/tools-core/tools/zone-places.mjs
  if (modules.some((id) => /packages\/tools-core\/src\/zones\/places\.json/.test(slash(id))))
    add(
      'Unicode CLDR 49.1: time zones and their cities',
      'Unicode-3.0',
      'https://github.com/unicode-org/cldr-json (cldr-bcp47, cldr-core, cldr-dates-full)',
      unicode(),
      'The zones with their countries and exemplar cities, the names unchanged, in packages/tools-core/src/zones (packages/tools-core/tools/zone-places.mjs): Tools names the time zones with them.',
    )
  if (modules.some((id) => /packages\/tools-core\/src\/holidays\/data\//.test(slash(id))))
    add(
      'Public holidays: python-holidays 0.111 and AHCal',
      'MIT AND Unicode-3.0',
      'https://github.com/vacanza/holidays',
      [
        ...['python-holidays', 'ahcal'].map((name) => ({
          file: `LICENSE-${name}.txt`,
          text: read(join(HERE, `web-notices/licenses/${name}.txt`)),
        })),
        ...unicode(),
      ],
      'The public holidays of each country or region in packages/tools-core/src/holidays/data (tools/holidays.mjs), from python-holidays through the generator of AHCal, which adds Chinese names and computed lunar dates; names of states from Unicode CLDR.',
    )
  writeNotices(
    output,
    'GladOffice web distribution',
    'Generated from the emitted browser module graph, copied assets, and locked\nwasm32 Cargo dependency graph. Desktop runtimes and installer-only packages\nare not seeds. Original license and copyright texts follow unchanged.\nThe inventory includes Rust code-generation dependencies conservatively; it\ndoes not claim every build-time crate is statically linked.',
    components,
  )
  return {
    output,
    npmPackages: packages.length,
    rustCrates,
    components: components.length,
  }
}

/**
 * The npm packages of a bundle other than the web build's, such as the desktop main process
 * (docs/spec/desktop-native-notices.md, The main process's JavaScript): `modules` are its
 * input files, as esbuild's metafile names them.
 */
export function generateBundleNotices({ root = resolve(HERE, '..'), modules, output, title }) {
  root = resolve(root)
  if (!Array.isArray(modules) || !modules.length)
    throw new Error("A bundle notice needs the bundle's input files.")
  const components = [...npmComponents(root, modules), ...derivedComponents(root, modules)]
  writeNotices(
    resolve(output),
    title,
    "Generated from the bundle's input files. Original license and copyright texts follow unchanged.",
    components,
  )
  return { output, components: components.length }
}

function writeNotices(output, title, about, components) {
  components.sort((a, b) => a.name.localeCompare(b.name))
  const rule = '='.repeat(78)
  let text = `${title}: third-party software notices\n\n${about}\n\nComponents: ${components.length}\n\n`
  for (const component of components) {
    text += `${rule}\n${component.name}\nLicense: ${component.license}\n`
    if (component.source) text += `Source: ${component.source}\n`
    if (component.description) text += `${component.description}\n`
    for (const { file, text: original } of component.texts) {
      text += `\n--- ${file} ---\n${original}${original.endsWith('\n') ? '' : '\n'}`
    }
    text += '\n'
  }
  // Do not replace a previous artifact with partial or invalid output.
  mkdirSync(dirname(output), { recursive: true })
  const temporary = `${output}.tmp-${process.pid}`
  writeFileSync(temporary, text)
  renameSync(temporary, output)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /** @type {Record<string, string>} */
  const options = {}
  const argv = process.argv.filter(
    (arg) => !['--cutout', '--speech', '--dictionaries', '--content-site'].includes(arg),
  )
  for (let index = 2; index < argv.length; index += 2) {
    const flag = argv[index]
    if (
      !['--root', '--graph', '--output', '--dist', '--fonts'].includes(flag) ||
      !argv[index + 1]
    ) {
      console.error(
        'Usage: node tools/gen-web-notices.mjs [--root REPO] [--graph dist/gladoffice-build.json] [--dist DIST] [--fonts FONT_DIR] [--output FILE] [--cutout] [--speech] [--dictionaries] [--content-site]',
      )
      process.exit(1)
    }
    options[flag.slice(2)] = resolve(argv[index + 1])
  }
  options.root ||= resolve(HERE, '..')
  options.dist ||= join(options.root, 'dist')
  options.graph ||= join(options.dist, 'gladoffice-build.json')
  try {
    console.log(
      JSON.stringify(
        generateWebNotices(
          /** @type {Parameters<typeof generateWebNotices>[0]} */ ({
            ...options,
            // as the web build does: Remove Background's runtime and model are shipped
            cutout: process.argv.includes('--cutout'),
            speech: process.argv.includes('--speech'),
            dictionaries: process.argv.includes('--dictionaries'),
            contentSite: process.argv.includes('--content-site'),
          }),
        ),
      ),
    )
  } catch (error) {
    console.error(`Web notice generation failed: ${/** @type {Error} */ (error).message}`)
    process.exit(1)
  }
}
