// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Publishable packages
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir as systemTmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  bundle,
  copyDeclarations,
  packOrder,
  packPackages,
  publishedManifest,
} from '../pack-packages.mjs'

// the real path: macOS's temp folder is a link (/var → /private/var), and the bundler
// resolves a package's files to their real path, outside a package named by the link
const tmpdir = () => realpathSync(systemTmpdir())

const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })

describe('pack-packages', () => {
  let out
  let pkgDir
  let manifest
  before(async () => {
    out = mkdtempSync(join(tmpdir(), 'pack-packages-'))
    await packPackages(['zip-gate'], { out })
    pkgDir = join(out, 'zip-gate')
    manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  })
  after(() => rmSync(out, { recursive: true, force: true }))

  it('packs a package into dist with exports that point at existing .js and .d.ts files', () => {
    assert.equal(manifest.name, '@gladoffice/zip-gate')
    assert.equal(manifest.private, undefined)
    for (const value of Object.values(manifest.exports)) {
      assert.match(value.types, /^\.\/dist\/.+\.d\.ts$/)
      assert.match(value.import, /^\.\/dist\/.+\.js$/)
      assert.ok(existsSync(join(pkgDir, value.types)), value.types)
      assert.ok(existsSync(join(pkgDir, value.import)), value.import)
    }
    assert.match(readFileSync(join(pkgDir, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/)
    assert.ok(existsSync(join(pkgDir, 'NOTICE.md')))
  })

  it('the packed ES modules import in Node without TypeScript', async () => {
    const mod = await import(pathToFileURL(join(pkgDir, manifest.exports['.'].import)).href)
    assert.equal(typeof mod.decompressionStream, 'function')
    assert.equal(typeof mod.streamBytes, 'function')
  })

  it('the packed package names no src/ path and holds no TypeScript sources', () => {
    for (const path of files(pkgDir)) {
      assert.doesNotMatch(path, /\.ts$(?<!\.d\.ts$)/, path)
      if (/\.(js|d\.ts|json)$/.test(path))
        assert.doesNotMatch(readFileSync(path, 'utf8'), /['"]\.{0,2}\/?src\//, path)
    }
  })
})

it('packs ooxml-repair: its JSON data export is left out and the bundle carries the table', async (t) => {
  const out = mkdtempSync(join(tmpdir(), 'pack-ooxml-repair-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))
  await packPackages(['ooxml-repair'], { out })

  const pkgDir = join(out, 'ooxml-repair')
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  const workspace = JSON.parse(
    readFileSync(new URL('../../packages/ooxml-repair/package.json', import.meta.url), 'utf8'),
  )
  assert.ok('./order.json' in workspace.exports)
  assert.deepEqual(
    Object.keys(manifest.exports).sort(),
    Object.keys(workspace.exports)
      .filter((key) => key !== './order.json')
      .sort(),
  )
  for (const { types, import: js } of Object.values(manifest.exports)) {
    assert.ok(existsSync(join(pkgDir, types)), types)
    assert.ok(existsSync(join(pkgDir, js)), js)
  }

  const dist = join(pkgDir, 'dist')
  assert.ok(!existsSync(join(dist, 'order.json')))
  assert.ok(!existsSync(join(dist, 'order.js')))
  const modules = files(dist).filter((path) => path.endsWith('.js'))
  assert.ok(modules.some((path) => readFileSync(path, 'utf8').includes('pPrChange')))
  for (const path of files(pkgDir)) {
    if (/\.(js|d\.ts|json)$/.test(path))
      assert.doesNotMatch(readFileSync(path, 'utf8'), /['"](?:[^'"\s]*\/)?src\//, path)
  }
})

it('bundles a dependency the monorepo patches, so the packed package keeps the patch', async (t) => {
  // fflate carries the stored-block length check (patches/fflate@0.8.3.patch); ooxml-repair
  // unzips with it
  const out = mkdtempSync(join(tmpdir(), 'pack-patched-'))
  t.after(() => rmSync(out, { recursive: true, force: true }))
  await packPackages(['ooxml-repair'], { out })
  const pkgDir = join(out, 'ooxml-repair')
  const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  assert.equal(manifest.dependencies?.fflate, undefined)
  assert.match(readFileSync(join(pkgDir, 'LICENSE-fflate'), 'utf8'), /MIT/)
  const modules = files(join(pkgDir, 'dist')).filter((p) => p.endsWith('.js'))
  for (const path of modules)
    assert.doesNotMatch(readFileSync(path, 'utf8'), /from\s*['"]fflate['"]/, path)
  assert.ok(
    modules.some((path) => readFileSync(path, 'utf8').includes('invalid stored block lengths')),
  )
})

it('a hand-written .d.mts module declaration is packed as the .d.ts its manifest names', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'pack-decl-'))
  try {
    const src = join(tmp, 'src')
    mkdirSync(join(src, 'sub'), { recursive: true })
    writeFileSync(join(src, 'mod.d.mts'), 'export type A = 1\n')
    writeFileSync(join(src, 'sub', 'ambient.d.ts'), 'declare module "x"\n')
    copyDeclarations(src, join(tmp, 'dist'))
    assert.ok(existsSync(join(tmp, 'dist', 'mod.d.ts')))
    assert.ok(existsSync(join(tmp, 'dist', 'sub', 'ambient.d.ts')))
    assert.ok(!existsSync(join(tmp, 'dist', 'mod.d.mts')))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  // platform's picture-mediums.mjs export: its types are that copied file
  const exp = publishedManifest('platform').exports['./picture-mediums.mjs']
  assert.deepEqual(exp, {
    types: './dist/picture-mediums.d.ts',
    import: './dist/picture-mediums.js',
  })
})

describe('pack-packages manifests', () => {
  it('a workspace-only export is left out of the published manifest', () => {
    // platform's content-digest loads its worker by asset URL, which only the app's bundler serves
    assert.equal(publishedManifest('platform').exports['./content-digest'], undefined)
    assert.ok(publishedManifest('platform').exports['./same-bytes'])
  })

  it('a workspace dependency is pinned to the version of that package and the private flag is dropped', () => {
    const m = publishedManifest('docx-engine')
    assert.equal(m.private, undefined)
    assert.equal(m.devDependencies, undefined)
    assert.equal(m.scripts, undefined)
    assert.match(m.dependencies['@gladoffice/pptx-engine'], /^\d+\.\d+\.\d+/)
    assert.match(m.dependencies['@gladoffice/zip-gate'], /^\d+\.\d+\.\d+/)
  })

  it('a package that is not publishable, or depends on one, is refused', () => {
    assert.throws(() => packOrder(['docs-core']), /not publishable/)
    const root = mkdtempSync(join(tmpdir(), 'pack-packages-order-'))
    try {
      const write = (dir, pkg) => {
        mkdirSync(join(root, dir))
        writeFileSync(join(root, dir, 'package.json'), JSON.stringify(pkg))
      }
      write('a', { name: '@gladoffice/a', dependencies: { '@gladoffice/b': '*' } })
      write('b', { name: '@gladoffice/b' })
      assert.throws(
        () => packOrder(['a'], { root, publishable: ['a'] }),
        /@gladoffice\/b is not publishable \(a dependency of @gladoffice\/a\)/,
      )
      assert.deepEqual(packOrder(['a'], { root, publishable: ['a', 'b'] }), ['b', 'a'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('a bare import the package does not declare is refused; Node built-ins are not', async () => {
    const pkgDir = mkdtempSync(join(tmpdir(), 'pack-packages-imports-'))
    try {
      mkdirSync(join(pkgDir, 'src'))
      const entry = join(pkgDir, 'src', 'index.ts')
      writeFileSync(
        entry,
        [
          "import pad from 'left-pad'",
          "import { readFileSync } from 'node:fs'",
          "import { join } from 'path'",
          'export const used = [pad, readFileSync, join]',
        ].join('\n'),
      )
      const dist = join(pkgDir, 'dist')
      await assert.rejects(
        bundle({ name: '@gladoffice/fixture' }, pkgDir, [entry], dist),
        /imports left-pad but does not depend on left-pad/,
      )
      const pkg = { name: '@gladoffice/fixture', dependencies: { 'left-pad': '1.3.0' } }
      await bundle(pkg, pkgDir, [entry], dist)
      assert.ok(existsSync(join(dist, 'index.js')))
    } finally {
      rmSync(pkgDir, { recursive: true, force: true })
    }
  })

  it('a patched dependency is bundled only when declared, and named for its licence', async () => {
    const pkgDir = mkdtempSync(join(tmpdir(), 'pack-packages-patched-'))
    try {
      mkdirSync(join(pkgDir, 'src'))
      const entry = join(pkgDir, 'src', 'index.ts')
      writeFileSync(entry, "import { zipSync } from 'fflate'\nexport const used = zipSync\n")
      const dist = join(pkgDir, 'dist')
      await assert.rejects(
        bundle({ name: '@gladoffice/fixture' }, pkgDir, [entry], dist),
        /imports fflate but does not depend on fflate/,
      )
      const pkg = { name: '@gladoffice/fixture', peerDependencies: { fflate: '0.8.3' } }
      assert.deepEqual([...(await bundle(pkg, pkgDir, [entry], dist))], ['fflate'])
      assert.doesNotMatch(readFileSync(join(dist, 'index.js'), 'utf8'), /from\s*['"]fflate['"]/)
    } finally {
      rmSync(pkgDir, { recursive: true, force: true })
    }
  })

  it('dependencies are packed before the packages that use them', () => {
    const order = packOrder(['pptx-ops'])
    assert.deepEqual(order.slice(-1), ['pptx-ops'])
    for (const dep of ['zip-gate', 'pptx-engine', 'docx-engine'])
      assert.ok(order.indexOf(dep) < order.indexOf('pptx-ops'), dep)
    assert.ok(order.indexOf('zip-gate') < order.indexOf('pptx-engine'))
  })

  it('a package that depends on gladformat packs it first', () => {
    const order = packOrder(['music-core'])
    assert.deepEqual(
      order.filter((name) => name === 'gladformat' || name === 'music-core'),
      ['gladformat', 'music-core'],
    )
  })
})
