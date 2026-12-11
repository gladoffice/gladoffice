// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { BUILD, library, plan, stage, stageArchive } from './pdfium.mjs'

const read = (name) => JSON.parse(readFileSync(new URL(`../src-tauri/${name}`, import.meta.url)))
const TARGETS = [
  'x86_64-unknown-linux-gnu',
  'aarch64-unknown-linux-gnu',
  'aarch64-apple-darwin',
  'x86_64-apple-darwin',
  'x86_64-pc-windows-msvc',
  'aarch64-pc-windows-msvc',
]

test('each desktop target stages a pinned PDFium build from pdfium-binaries', () => {
  for (const target of TARGETS) {
    const { url, sha256 } = plan(target)
    assert.ok(
      url.startsWith(
        `https://github.com/bblanchon/pdfium-binaries/releases/download/chromium%2F${BUILD}/pdfium-`,
      ),
      url,
    )
    assert.match(sha256, /^[0-9a-f]{64}$/)
  }
  assert.throws(() => plan('riscv64gc-unknown-linux-gnu'), /no PDFium build/)
})

test('the staged library names are the ones the app opens, at the API pdfium-render binds', () => {
  const rust = readFileSync(
    new URL('../native/core/src/native/pdf_render.rs', import.meta.url),
    'utf8',
  )
  for (const target of TARGETS) assert.ok(rust.includes(`"${library(target)[1]}"`), target)
  const cargo = readFileSync(new URL('../native/core/Cargo.toml', import.meta.url), 'utf8')
  assert.ok(cargo.includes(`"pdfium_${BUILD}"`))
  assert.ok(rust.includes(`PDFIUM_BUILD: &str = "${BUILD}"`))
})

/** a release archive as pdfium-binaries lays it out */
function archive(work) {
  const src = join(work, 'src')
  mkdirSync(join(src, 'lib'), { recursive: true })
  mkdirSync(join(src, 'licenses'), { recursive: true })
  writeFileSync(join(src, 'lib/libpdfium.so'), 'SO')
  writeFileSync(join(src, 'LICENSE'), 'MIT')
  writeFileSync(join(src, 'licenses/pdfium.txt'), 'BSD')
  writeFileSync(join(src, 'licenses/zlib.txt'), 'Zlib')
  writeFileSync(join(src, 'VERSION'), 'BUILD=8179')
  const tar = spawnSync('tar', [
    '-czf',
    join(work, 'a.tgz'),
    '-C',
    src,
    'lib',
    'LICENSE',
    'licenses',
    'VERSION',
  ])
  assert.equal(tar.status, 0)
  return readFileSync(join(work, 'a.tgz'))
}

test('a download whose hash differs is refused', async () => {
  const work = mkdtempSync(join(tmpdir(), 'pdfium-stage-'))
  try {
    const folder = join(work, 'out')
    await assert.rejects(
      stage('x86_64-unknown-linux-gnu', folder, async () => archive(work)),
      /SHA-256 [0-9a-f]{64}, expected/,
    )
    assert.throws(() => readdirSync(folder), 'nothing staged')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('the library and every licence are staged from the release archive', () => {
  const work = mkdtempSync(join(tmpdir(), 'pdfium-stage-'))
  try {
    const folder = join(work, 'out')
    const staged = stageArchive('x86_64-unknown-linux-gnu', archive(work), folder)
    assert.deepEqual(staged, ['libpdfium.so', 'LICENSE', 'LICENSE-pdfium.txt', 'LICENSE-zlib.txt'])
    assert.equal(readFileSync(join(folder, 'libpdfium.so'), 'utf8'), 'SO')
    assert.equal(readFileSync(join(folder, 'LICENSE-pdfium.txt'), 'utf8'), 'BSD')
    assert.deepEqual(readdirSync(folder).sort(), [
      'LICENSE',
      'LICENSE-pdfium.txt',
      'LICENSE-zlib.txt',
      'libpdfium.so',
    ])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('the bundles ship the staged folder where the app looks for it', () => {
  const linux = read('tauri.linux.conf.json').bundle.linux
  for (const format of ['deb', 'appimage'])
    assert.equal(linux[format].files['/usr/lib/gladoffice/pdfium'], './target/pdfium')
  assert.equal(
    read('tauri.macos.conf.json').bundle.macOS.files['Resources/pdfium'],
    './target/pdfium',
  )
  assert.equal(read('tauri.windows.conf.json').bundle.resources['target/pdfium/'], 'pdfium/')
  const workflow = readFileSync(
    new URL('../../../.github/workflows/desktop-release.yml', import.meta.url),
    'utf8',
  )
  assert.ok(
    workflow.indexOf('pdfium.mjs stage') > 0 &&
      workflow.indexOf('pdfium.mjs stage') < workflow.indexOf('- name: Desktop packages'),
    'staged before the packages',
  )
})
