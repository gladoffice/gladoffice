// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { VERSION, checkHash, plan } from './onnxruntime.mjs'

const read = (name) => JSON.parse(readFileSync(new URL(`../src-tauri/${name}`, import.meta.url)))

test('each desktop target stages a pinned ONNX Runtime release from Microsoft', () => {
  for (const target of [
    'x86_64-unknown-linux-gnu',
    'aarch64-unknown-linux-gnu',
    'aarch64-apple-darwin',
    'x86_64-pc-windows-msvc',
    'aarch64-pc-windows-msvc',
  ]) {
    const job = plan(target)
    assert.match(
      job.url,
      new RegExp(`^https://github\\.com/microsoft/onnxruntime/releases/download/v${VERSION}/`),
    )
    assert.match(job.sha256, /^[0-9a-f]{64}$/)
    assert.ok(job.files.LICENSE && job.files['ThirdPartyNotices.txt'], target)
    assert.ok(!Object.keys(job.files).some((file) => file.includes('cuda')), `${target}: CPU only`)
  }
  assert.throws(() => plan('riscv64gc-unknown-linux-gnu'), /no ONNX Runtime release/)
})

test('the staged names are the ones the app opens', () => {
  assert.equal(
    plan('x86_64-unknown-linux-gnu').files[`lib/libonnxruntime.so.${VERSION}`],
    'libonnxruntime.so.1',
  )
  assert.equal(
    plan('aarch64-apple-darwin').files[`lib/libonnxruntime.${VERSION}.dylib`],
    'libonnxruntime.dylib',
  )
  assert.equal(plan('x86_64-pc-windows-msvc').files['lib/onnxruntime.dll'], 'onnxruntime.dll')
  const rust = readFileSync(new URL('../src-tauri/src/native/onnx.rs', import.meta.url), 'utf8')
  for (const name of ['libonnxruntime.so.1', 'libonnxruntime.dylib', 'onnxruntime.dll'])
    assert.ok(rust.includes(`"${name}"`), name)
})

test('the CUDA build adds only ONNX Runtime CUDA provider, never NVIDIA libraries', () => {
  const job = plan('x86_64-unknown-linux-gnu', { cuda: true })
  assert.match(job.file, /gpu_cuda13/)
  const staged = Object.values(job.files)
  assert.ok(staged.includes('libonnxruntime_providers_cuda.so'))
  assert.ok(!staged.some((name) => /cudart|cublas|cudnn|tensorrt/.test(name)))
  assert.throws(() => plan('aarch64-apple-darwin', { cuda: true }), /no CUDA build/)
})

test('a download whose hash differs is refused', () => {
  assert.throws(() => checkHash(Buffer.from('x'), '0'.repeat(64), 'a.tgz'), /a\.tgz: SHA-256/)
  checkHash(
    Buffer.from(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'empty',
  )
})

test('the bundles ship the staged folder where the app looks for it', () => {
  const linux = read('tauri.linux.conf.json').bundle.linux
  for (const format of ['deb', 'appimage'])
    assert.equal(linux[format].files['/usr/lib/gladoffice/onnxruntime'], './target/onnxruntime')
  assert.equal(
    read('tauri.macos.conf.json').bundle.macOS.files['Resources/onnxruntime'],
    './target/onnxruntime',
  )
  assert.equal(
    read('tauri.windows.conf.json').bundle.resources['target/onnxruntime/'],
    'onnxruntime/',
  )
  const workflow = readFileSync(
    new URL('../../../.github/workflows/desktop-release.yml', import.meta.url),
    'utf8',
  )
  assert.ok(
    workflow.indexOf('onnxruntime.mjs stage') < workflow.indexOf('- name: Desktop bundle'),
    'staged before the bundle',
  )
})
