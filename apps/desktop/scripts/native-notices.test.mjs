// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  collectNativeInventory,
  linkedCrates,
  nativePackages,
  readNativeNoticeDirectory,
} from './native-notices.mjs'

const license = 'Original copyright and complete permission terms.\n'.repeat(20)
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-native-notices-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const crate = (name, declared = 'MIT') => {
    const directory = join(root, name)
    mkdirSync(directory)
    writeFileSync(join(directory, 'Cargo.toml'), '')
    writeFileSync(join(directory, 'LICENSE'), license)
    writeFileSync(
      join(directory, '.cargo_vcs_info.json'),
      JSON.stringify({ git: { sha1: 'abc123' } }),
    )
    return {
      id: name,
      name,
      version: '1.0.0',
      license: declared,
      manifest_path: join(directory, 'Cargo.toml'),
      source: 'registry+https://github.com/rust-lang/crates.io-index',
      repository: 'https://example.invalid/source',
    }
  }
  const packages = [
    crate('gladoffice-desktop'),
    crate('normal'),
    crate('build'),
    crate('dev'),
    crate('unrelated'),
  ]
  const metadata = {
    packages,
    resolve: {
      root: 'gladoffice-desktop',
      nodes: packages.map(({ id }) => ({
        id,
        deps:
          id === 'gladoffice-desktop'
            ? ['normal', 'build', 'dev'].map((name) => ({
                pkg: name,
                dep_kinds: [{ kind: name === 'normal' ? null : name }],
              }))
            : [],
      })),
    },
  }
  return {
    root,
    metadata,
    options: {
      metadata,
      target: 'x86_64-unknown-linux-gnu',
      lockBytes: Buffer.from('locked'),
      supplements: { packages: {} },
      supplementalRoot: root,
    },
  }
}

test('native graph includes reachable normal and build dependencies but excludes dev-only nodes', (t) => {
  const { metadata } = fixture(t)
  assert.deepEqual(
    nativePackages(metadata).map((pkg) => pkg.name),
    // sorted by name and version; the root has no special place
    ['build', 'gladoffice-desktop', 'normal'],
  )
})
test('native graph keeps only the crates the root builds with', (t) => {
  const { metadata } = fixture(t)
  const linked = new Set(
    metadata.packages
      .filter(({ name }) => name !== 'normal')
      .map(({ name, version }) => `${name}@${version}`),
  )
  assert.deepEqual(
    nativePackages(metadata, linked).map((pkg) => pkg.name),
    ['build', 'gladoffice-desktop'],
  )
})
test('the CLI addon links the encoders but none of the desktop shell', () => {
  const manifest = fileURLToPath(new URL('../native/cli/Cargo.toml', import.meta.url))
  const names = [...linkedCrates({ manifest, target: 'x86_64-unknown-linux-gnu' })].map(
    (crate) => crate.split('@')[0],
  )
  for (const linked of ['ravif', 'rav1e', 'vtracer', 'gladoffice-desktop-core'])
    assert.ok(names.includes(linked), linked)
  for (const shell of ['keyring', 'gix', 'reqwest', 'rustls', 'minisign-verify'])
    assert.ok(!names.includes(shell), shell)
})
test('native graph rejects a missing root or missing resolved dependency', (t) => {
  const { metadata } = fixture(t)
  assert.throws(() => nativePackages({ packages: [], resolve: null }), /root/)
  metadata.resolve.nodes = metadata.resolve.nodes.filter(({ id }) => id !== 'normal')
  assert.throws(() => nativePackages(metadata), /missing.*normal/i)
})
test('native notices retain original license and copyright bytes and deterministic provenance', (t) => {
  const { root, options } = fixture(t)
  const copyright = '\ufeffOriginal copyright\r\n'
  writeFileSync(join(root, 'normal', 'COPYRIGHT'), copyright)
  const first = collectNativeInventory(options)
  const second = collectNativeInventory(options)
  assert.deepEqual(first, second)
  assert.equal(first.inventory.lockfileSha256, sha256('locked'))
  const normal = first.components.find(({ name }) => name === 'normal')
  assert.equal(normal.texts.find(({ file }) => file === 'LICENSE').text, license)
  assert.equal(normal.texts.find(({ file }) => file === 'COPYRIGHT').text, copyright)
  assert.equal(normal.texts.find(({ file }) => file === 'COPYRIGHT').sha256, sha256(copyright))
})
test('a Windows-1252 legal text (rav1e’s PATENTS) is kept with its quotes, not refused', (t) => {
  const { root, options } = fixture(t)
  const bytes = Buffer.from([0x93, 0x41, 0x94, 0x0a])
  writeFileSync(join(root, 'normal', 'PATENTS'), bytes)
  const normal = collectNativeInventory(options).components.find(({ name }) => name === 'normal')
  const patents = normal.texts.find(({ file }) => file === 'PATENTS')
  assert.equal(patents.text, '“A”\n')
  assert.equal(patents.sha256, sha256(bytes))
})
test('native notices fail closed when a full license text is unavailable', (t) => {
  const { root, options } = fixture(t)
  writeFileSync(join(root, 'normal', 'LICENSE'), 'MIT')
  assert.throws(() => collectNativeInventory(options), /full license.*normal/i)
})
test('native notices refuse a crate licence outside the reviewed set', (t) => {
  const { metadata, options } = fixture(t)
  metadata.packages.find(({ name }) => name === 'normal').license = 'GPL-3.0-only'
  assert.throws(() => collectNativeInventory(options), /normal@1\.0\.0 is GPL-3\.0-only/)
  metadata.packages.find(({ name }) => name === 'normal').license = 'MIT OR GPL-3.0-only'
  assert.doesNotThrow(() => collectNativeInventory(options))
})
test('native notices leave out the app’s own crates but keep a vendored one', (t) => {
  const { root, metadata, options } = fixture(t)
  const local = (name) => {
    const pkg = metadata.packages.find((p) => p.name === name)
    pkg.source = null
    rmSync(join(root, name, '.cargo_vcs_info.json'))
    return pkg
  }
  const own = local('normal')
  own.name = 'gladoffice-trace-wasm'
  rmSync(join(root, 'normal', 'LICENSE'))
  local('build')
  const names = collectNativeInventory(options).components.map(({ name }) => name)
  assert.ok(!names.includes('gladoffice-trace-wasm'))
  assert.ok(names.includes('build'), 'a path crate of another name, as vendored vtracer')
})
test('native supplements require exact versions source revisions and text hashes', (t) => {
  const { root, options } = fixture(t)
  rmSync(join(root, 'normal', 'LICENSE'))
  writeFileSync(join(root, 'supplement.txt'), license)
  const supplement = {
    revision: 'abc123',
    license: 'MIT',
    texts: [
      {
        file: 'supplement.txt',
        source: 'https://example.invalid/revision/LICENSE',
        sha256: sha256(license),
      },
    ],
  }
  options.supplements.packages['normal@1.0.0'] = supplement
  assert.equal(
    collectNativeInventory(options).components.find(({ name }) => name === 'normal').texts[0].text,
    license,
  )
  supplement.revision = 'different'
  assert.throws(() => collectNativeInventory(options), /revision/i)
  supplement.revision = 'abc123'
  supplement.texts[0].sha256 = 'wrong'
  assert.throws(() => collectNativeInventory(options), /hash/i)
  options.metadata.packages.find(({ name }) => name === 'normal').version = '2.0.0'
  assert.throws(() => collectNativeInventory(options), /unreviewed.*version/i)
})
test(
  'native notices reject symlinked legal text inputs',
  { skip: process.platform === 'win32' },
  (t) => {
    const { root, options } = fixture(t)
    rmSync(join(root, 'normal', 'LICENSE'))
    symlinkSync(join(root, 'build', 'LICENSE'), join(root, 'normal', 'LICENSE'))
    assert.throws(() => collectNativeInventory(options), /symlink/i)
  },
)
test('native notices identify MPL source availability separately from compliance approval', (t) => {
  const { options } = fixture(t)
  options.metadata.packages.find(({ name }) => name === 'normal').license = 'MPL-2.0'
  const { inventory, text } = collectNativeInventory(options)
  assert.equal(
    inventory.mplSourceComponents[0].sourceArchive,
    'https://static.crates.io/crates/normal/normal-1.0.0.crate',
  )
  assert.match(text, /Source Code Form.*MPL-2.0/s)
  assert.match(text, /not.*compliance certification/i)
})
test('native generation leaves the web notice inventory unchanged', (t) => {
  const { root, options } = fixture(t)
  const web = join(root, 'dist/licenses/THIRD-PARTY-NOTICES.txt')
  mkdirSync(dirname(web), { recursive: true })
  writeFileSync(web, 'Unchanged browser notice bytes\r\n')
  collectNativeInventory(options)
  assert.equal(readFileSync(web, 'utf8'), 'Unchanged browser notice bytes\r\n')
})

test('native payload validation rejects stale locks incomplete pairs and unrelated files', (t) => {
  const { root, options } = fixture(t)
  const { inventory, text } = collectNativeInventory(options)
  const directory = join(root, 'generated')
  mkdirSync(directory)
  writeFileSync(join(directory, 'native-inventory.json'), JSON.stringify(inventory))
  writeFileSync(join(directory, 'THIRD-PARTY-NATIVE-NOTICES.txt'), text)
  assert.equal(
    readNativeNoticeDirectory(directory, sha256('locked')).inventory.target,
    options.target,
  )
  assert.throws(() => readNativeNoticeDirectory(directory, sha256('changed')), /Cargo.lock hash/)
  writeFileSync(join(directory, 'THIRD-PARTY-NATIVE-NOTICES.txt'), 'incomplete publication')
  assert.throws(() => readNativeNoticeDirectory(directory), /hash mismatch/)
  writeFileSync(join(directory, 'THIRD-PARTY-NATIVE-NOTICES.txt'), text)
  writeFileSync(join(directory, 'unexpected.txt'), 'unrelated')
  assert.throws(() => readNativeNoticeDirectory(directory), /extra/)
})
