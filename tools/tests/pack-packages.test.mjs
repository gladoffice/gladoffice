// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Publishable packages
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import { packOrder, packPackages, publishedManifest } from '../pack-packages.mjs'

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
    assert.ok(existsSync(join(pkgDir, 'LICENSE-APACHE')))
    assert.ok(existsSync(join(pkgDir, 'NOTICE')))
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

describe('pack-packages manifests', () => {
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
  })

  it('dependencies are packed before the packages that use them', () => {
    const order = packOrder(['pptx-ops'])
    assert.deepEqual(order.slice(-1), ['pptx-ops'])
    for (const dep of ['zip-gate', 'pptx-engine', 'docx-engine'])
      assert.ok(order.indexOf(dep) < order.indexOf('pptx-ops'), dep)
    assert.ok(order.indexOf('zip-gate') < order.indexOf('pptx-engine'))
  })
})
