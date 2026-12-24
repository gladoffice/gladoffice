// SPDX-License-Identifier: Apache-2.0
// Packs workspace packages for npm (docs/spec/architecture.md, Publishable packages): each
// listed package is compiled from src/ into <out>/<dir>/dist (ES modules by esbuild, .d.ts by
// tsc) and gets a package.json whose exports point at dist. The monorepo keeps resolving the
// packages' src/ exports; nothing here changes a package in place, and nothing is published.
//
//   node tools/pack-packages.mjs [--out dist-packages] [name ...]
//
// With no names it packs every publishable package. A listed package brings its workspace
// dependencies along (their .d.ts files are needed for its own); a workspace dependency that
// is not publishable fails the run.
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The packages that may be published, by folder under packages/: DOM-free and usable on
 * their own in Node and in bundlers. Every workspace dependency of one is in this list too.
 */
export const PUBLISHABLE = [
  'zip-gate',
  'agent-core',
  'bridge-protocol',
  'ooxml-repair',
  'platform',
  'pptx-engine',
  'pptx-render',
  'math-latex',
  'diagram-core',
  'docx-engine',
  'pptx-ops',
  'pipelines',
  'xlsx-gateway',
  'gladformat',
  'music-core',
]

const SCOPE = '@gladoffice/'
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const PACKAGES = join(repo, 'packages')
const manifest = (dir, root = PACKAGES) => readJson(join(root, dir, 'package.json'))
const folderOf = (name, root = PACKAGES) => {
  const dir = name.startsWith(SCOPE) ? name.slice(SCOPE.length) : name
  if (!existsSync(join(root, dir, 'package.json')))
    throw new Error(`${name}: no such package under packages/`)
  if (manifest(dir, root).name !== SCOPE + dir) throw new Error(`${name}: folder and name differ`)
  return dir
}
const workspaceDeps = (pkg) =>
  Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }).filter((d) => d.startsWith(SCOPE))

/**
 * the listed folders and their workspace dependencies, dependencies first (`root` and
 * `publishable` are for tests)
 */
export function packOrder(names, { root = PACKAGES, publishable = PUBLISHABLE } = {}) {
  const order = []
  const visit = (dir, from) => {
    if (order.includes(dir)) return
    if (!publishable.includes(dir))
      throw new Error(
        `${SCOPE}${dir} is not publishable${from ? ` (a dependency of ${SCOPE}${from})` : ''}`,
      )
    for (const dep of workspaceDeps(manifest(dir, root))) visit(folderOf(dep, root), dir)
    order.push(dir)
  }
  for (const name of names) visit(folderOf(name, root), null)
  return order
}

const SRC_TARGET = /^\.\/src\/(.+)\.(ts|mts|js|mjs)$/

const listFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? listFiles(path) : [path]
  })

/**
 * every `./src/…` file an exports target names; a `*` target stands for each matching file,
 * in subfolders too (`*` in Node's exports also matches `/`), tests and `.d.ts` files aside
 */
function sourceFiles(pkgDir, target) {
  const m = SRC_TARGET.exec(target)
  if (!m) throw new Error(`${pkgDir}: export target ${target} is not a source module under src/`)
  if (!m[1].includes('*')) return [join(pkgDir, target)]
  const [head, tail] = target.slice(2).split('*')
  return listFiles(join(pkgDir, 'src'))
    .map((path) => relative(pkgDir, path).split(sep).join('/'))
    .filter((path) => path.startsWith(head) && path.endsWith(tail))
    .filter((path) => !/\.(test|spec)\.|\.d\.ts$/.test(path))
    .map((path) => join(pkgDir, path))
}

const distOf = (target, ext) => target.replace(SRC_TARGET, (_m, path) => `./dist/${path}${ext}`)

/** an exports value with every source target replaced by its `types` and `import` files */
function mapExports(value) {
  if (typeof value === 'string')
    return { types: distOf(value, '.d.ts'), import: distOf(value, '.js') }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapExports(v)]))
}

const targetsOf = (value) =>
  typeof value === 'string' ? [value] : Object.values(value).flatMap(targetsOf)

/**
 * Exports only the apps use, kept out of the published package because their output needs the
 * app's bundler: content-digest loads its worker by asset URL (docs/spec/architecture.md,
 * Publishable packages).
 */
const WORKSPACE_ONLY = { platform: ['./content-digest'] }

/** the package's module exports, excluding workspace-only JSON data and WORKSPACE_ONLY */
function exportsOf(dir, pkg) {
  const exp = pkg.exports ?? (pkg.main ? { '.': pkg.main } : null)
  if (!exp) throw new Error(`${SCOPE}${dir} has no exports`)
  const entries =
    typeof exp === 'string' || !Object.keys(exp)[0]?.startsWith('.') ? { '.': exp } : exp
  return Object.fromEntries(
    Object.entries(entries).filter(
      ([key, target]) =>
        !(typeof target === 'string' && target.endsWith('.json')) &&
        !WORKSPACE_ONLY[dir]?.includes(key),
    ),
  )
}

/** Vite's `?raw` text imports become strings in the bundle */
const rawText = {
  name: 'raw-text',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (args) => ({
      path: resolve(args.resolveDir, args.path.replace(/\?raw$/, '')),
      namespace: 'raw-text',
    }))
    b.onLoad({ filter: /.*/, namespace: 'raw-text' }, (args) => ({
      contents: readFileSync(args.path, 'utf8'),
      loader: 'text',
    }))
  },
}

/** what a bundler-only feature looks like in the output; such a package is not publishable */
const BUNDLER_ONLY = [
  [/import\.meta\.glob/, 'import.meta.glob'],
  [/import\.meta\.env/, 'import.meta.env'],
  [/new URL\([^)]*import\.meta\.url/, 'an asset URL (new URL(…, import.meta.url))'],
]

/** a bare import's package name: `a` for `a/b`, `@s/a` for `@s/a/b` */
const packageOf = (path) =>
  path
    .split('/')
    .slice(0, path.startsWith('@') ? 2 : 1)
    .join('/')

const NODE_BUILTINS = new Set(builtinModules)

/**
 * Dependencies the monorepo patches (root `patchedDependencies`): npm cannot apply the patch
 * for a consumer, so a packed package bundles the patched code (its ES module entry) and ships
 * its licence as LICENSE-<name> instead of depending on it.
 */
const PATCHED = new Set(
  Object.keys(readJson(join(repo, 'package.json')).patchedDependencies ?? {}).map((key) =>
    key.slice(0, key.lastIndexOf('@')),
  ),
)
const patchedDir = (name) => join(repo, 'node_modules', name)
/** the plugin that bundles them for `pkg`, adding each it bundles to `bundled` */
const bundlePatched = (pkg, bundled) => ({
  name: 'bundle-patched',
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      const name = packageOf(args.path)
      if (!PATCHED.has(name)) return undefined
      // bundled, the import no longer shows in the output: its declaration is checked here
      if (!(name in { ...pkg.dependencies, ...pkg.peerDependencies }))
        throw new Error(`${pkg.name} imports ${name} but does not depend on ${name}`)
      if (args.path !== name)
        throw new Error(`${args.path}: only the main entry of ${name} is bundled`)
      bundled.add(name)
      const { exports: exp, module } = readJson(join(patchedDir(name), 'package.json'))
      const entry = exp?.['.']?.import?.default ?? module
      if (!entry) throw new Error(`${name}: no ES module entry to bundle`)
      return { path: join(patchedDir(name), entry) }
    })
  },
})

/**
 * bundles `entries` of the package `pkg` in `pkgDir` into `distDir`; refuses files of other
 * packages, bundler-only features and bare imports the package does not declare. Returns the
 * patched dependencies it bundled (their licences go with the package).
 */
export async function bundle(pkg, pkgDir, entries, distDir) {
  const bundled = new Set()
  const result = await build({
    absWorkingDir: repo,
    entryPoints: entries,
    outbase: join(pkgDir, 'src'),
    outdir: distDir,
    // the base config, without the package's own `paths` into other packages' src/
    tsconfig: join(repo, 'tsconfig.base.json'),
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    packages: 'external',
    external: ['node:*'],
    chunkNames: 'chunks/[name]-[hash]',
    plugins: [rawText, bundlePatched(pkg, bundled)],
    metafile: true,
    logLevel: 'silent',
  })
  for (const input of Object.keys(result.metafile.inputs)) {
    const path = resolve(repo, input.replace(/^raw-text:/, ''))
    const patched = [...PATCHED].some((name) => path.startsWith(patchedDir(name) + sep))
    if (!patched && !path.startsWith(pkgDir + sep))
      throw new Error(`${pkg.name} imports ${relative(repo, path)}, a file of another package`)
  }
  for (const [file, output] of Object.entries(result.metafile.outputs)) {
    const code = readFileSync(resolve(repo, file), 'utf8')
    for (const [pattern, what] of BUNDLER_ONLY)
      if (pattern.test(code)) throw new Error(`${pkg.name} uses ${what} (${file})`)
    const declared = { ...pkg.dependencies, ...pkg.peerDependencies }
    for (const imp of output.imports) {
      if (!imp.external || imp.path.startsWith('node:') || NODE_BUILTINS.has(imp.path)) continue
      const dep = packageOf(imp.path)
      if (!(dep in declared))
        throw new Error(`${pkg.name} imports ${imp.path} but does not depend on ${dep}`)
    }
  }
  return bundled
}

/**
 * Hand-written declaration files are not emitted by tsc: copied into `distDir`. An ambient
 * `.d.ts` keeps its name; a module's `.d.mts` (beside its `.mjs`) becomes `.d.ts`, the name
 * the manifest's `types` gives it beside the bundled `.js`.
 */
export function copyDeclarations(src, distDir) {
  for (const path of listFiles(src).filter((p) => /\.d\.m?ts$/.test(p))) {
    const to = join(distDir, relative(src, path)).replace(/\.d\.mts$/, '.d.ts')
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(path, to)
  }
}

/** tsc writes the declarations; workspace dependencies resolve to their packed .d.ts files */
function declarations(dir, pkgDir, distDir, out) {
  const paths = {}
  for (const dep of workspaceDeps(manifest(dir))) {
    const depOut = join(out, folderOf(dep))
    for (const [key, value] of Object.entries(readJson(join(depOut, 'package.json')).exports)) {
      const types = typeof value.types === 'string' ? value.types : value.default.types
      paths[dep + key.slice(1)] = [join(depOut, types)]
    }
  }
  const config = join(out, '.tsconfig', `${dir}.json`)
  mkdirSync(dirname(config), { recursive: true })
  // TypeScript 6 includes no @types package unless `types` names it: a package whose tsconfig
  // names none (zip-gate reads ReadableStream from @types/node) gets node's, as it had before
  const ownTypes = /"types"\s*:/.test(readFileSync(join(pkgDir, 'tsconfig.json'), 'utf8'))
  writeFileSync(
    config,
    JSON.stringify(
      {
        extends: join(pkgDir, 'tsconfig.json'),
        compilerOptions: {
          noEmit: false,
          declaration: true,
          emitDeclarationOnly: true,
          declarationDir: distDir,
          rootDir: join(pkgDir, 'src'),
          incremental: false,
          composite: false,
          paths,
          ...(ownTypes ? {} : { types: ['node'] }),
          typeRoots: [join(pkgDir, 'node_modules/@types'), join(repo, 'node_modules/@types')],
        },
        include: [join(pkgDir, 'src')],
        exclude: ['**/*.test.ts', '**/*.spec.ts', '**/__tests__/**'],
      },
      null,
      2,
    ),
  )
  const tsc = spawnSync(
    process.execPath,
    [join(repo, 'node_modules/typescript/bin/tsc'), '-p', config],
    { encoding: 'utf8' },
  )
  if (tsc.status !== 0)
    throw new Error(`${SCOPE}${dir}: declarations failed\n${tsc.stdout}${tsc.stderr}`)
  copyDeclarations(join(pkgDir, 'src'), distDir)
  // relative imports get the file extension Node's own resolution (`node16`, `nodenext`) needs
  for (const path of listFiles(distDir).filter((p) => p.endsWith('.d.ts'))) {
    const code = readFileSync(path, 'utf8')
    const fixed = code.replace(
      /((?:from|import)\s*\(?\s*)(['"])(\.{1,2}\/[^'"]*?)\2/g,
      (all, lead, quote, spec) => {
        if (/\.(js|mjs|json)$/.test(spec)) return all
        const base = resolve(dirname(path), spec)
        if (existsSync(`${base}.d.ts`)) return `${lead}${quote}${spec}.js${quote}`
        if (existsSync(join(base, 'index.d.ts'))) return `${lead}${quote}${spec}/index.js${quote}`
        return all
      },
    )
    if (fixed !== code) writeFileSync(path, fixed)
  }
}

/** the package.json that goes to npm */
export function publishedManifest(dir, pkg = manifest(dir)) {
  const version = (dep) => manifest(folderOf(dep)).version
  // a patched dependency is bundled, not depended on
  const pinned = (deps) =>
    deps &&
    Object.fromEntries(
      Object.entries(deps)
        .filter(([d]) => !PATCHED.has(d))
        .map(([d, v]) => [d, d.startsWith(SCOPE) ? version(d) : v]),
    )
  const exp = exportsOf(dir, pkg)
  const out = {
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    license: pkg.license,
    author: 'Tom Chen & GladOffice contributors',
    type: 'module',
    homepage: 'https://gladoffice.com',
    repository: {
      type: 'git',
      url: 'git+https://github.com/gladoffice/gladoffice.git',
      directory: `packages/${dir}`,
    },
    sideEffects: pkg.sideEffects,
    exports: Object.fromEntries(Object.entries(exp).map(([k, v]) => [k, mapExports(v)])),
    files: ['dist', 'README.md', 'LICENSE*', 'NOTICE.md'],
    dependencies: pinned(pkg.dependencies),
    peerDependencies: pinned(pkg.peerDependencies),
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined))
}

/** README of the package, the licence texts its `license` names, and NOTICE.md for Apache-2.0 */
function copyNotices(pkgDir, pkg, target, bundled = new Set()) {
  const files = []
  if (existsSync(join(pkgDir, 'README.md'))) files.push([join(pkgDir, 'README.md'), 'README.md'])
  const apache = /Apache-2\.0/.test(pkg.license ?? '')
  if (apache) files.push([join(repo, 'LICENSE'), 'LICENSE'])
  // only the templates are MIT (packages/templates/LICENSE): such a package ships its own text
  if (/MIT/.test(pkg.license ?? ''))
    files.push([join(pkgDir, 'LICENSE'), apache ? 'LICENSE-MIT' : 'LICENSE'])
  if (apache) files.push([join(repo, 'NOTICE.md'), 'NOTICE.md'])
  if (files.length === (existsSync(join(pkgDir, 'README.md')) ? 1 : 0))
    throw new Error(`${pkg.name}: license ${pkg.license} has no licence text`)
  // a bundled patched dependency's licence goes with its code
  for (const name of bundled)
    files.push([join(patchedDir(name), 'LICENSE'), `LICENSE-${name.replace('/', '-')}`])
  for (const [from, name] of files) copyFileSync(from, join(target, name))
}

/** packs `names` (folders or package names) and their workspace dependencies into `out` */
export async function packPackages(names, { out = join(repo, 'dist-packages') } = {}) {
  const order = packOrder(names.length ? names : PUBLISHABLE)
  const packed = []
  for (const dir of order) {
    const pkgDir = join(repo, 'packages', dir)
    const pkg = manifest(dir)
    const target = join(out, dir)
    const distDir = join(target, 'dist')
    rmSync(target, { recursive: true, force: true })
    mkdirSync(target, { recursive: true })
    const exp = exportsOf(dir, pkg)
    const entries = [
      ...new Set(
        Object.values(exp)
          .flatMap(targetsOf)
          .flatMap((t) => sourceFiles(pkgDir, t)),
      ),
    ]
    const bundled = await bundle(pkg, pkgDir, entries, distDir)
    writeFileSync(
      join(target, 'package.json'),
      `${JSON.stringify(publishedManifest(dir, pkg), null, 2)}\n`,
    )
    declarations(dir, pkgDir, distDir, out)
    copyNotices(pkgDir, pkg, target, bundled)
    packed.push({ name: pkg.name, version: pkg.version, dir: target })
  }
  rmSync(join(out, '.tsconfig'), { recursive: true, force: true })
  return packed
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--out')
  const out = at >= 0 ? resolve(args.splice(at, 2)[1]) : undefined
  try {
    for (const p of await packPackages(args, { out }))
      console.log(`${p.name}@${p.version} → ${relative(process.cwd(), p.dir)}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
