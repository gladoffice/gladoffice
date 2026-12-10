// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { inspectSources, probeEnvironment, readSources } from './preflight.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const sources = readSources(root)

test('desktop associations have shell routes in production sources', () => {
  assert.deepEqual(
    inspectSources(sources).filter((check) => !check.ok),
    [],
  )
})

test('desktop preflight detects missing shell routes', () => {
  const checks = inspectSources({
    ...sources,
    shell: sources.shell.replace("'tsv'", "'unsupported'"),
  })
  assert.ok(
    checks.some(
      (check) => !check.ok && check.id === 'shell-routes' && check.detail.includes('tsv'),
    ),
  )
})

test('desktop preflight reports missing native dependencies without running a build', () => {
  const calls = []
  const probe = (command, args) => {
    calls.push([command, args])
    if (command === 'pkg-config') return { ok: false, detail: `missing ${args[1]}` }
    if (command === 'rustc') return { ok: true, detail: 'rustc 1.99.0' }
    return { ok: true, detail: 'available' }
  }
  const checks = probeEnvironment({
    root,
    platform: 'linux',
    nodeVersion: '24.0.0',
    minimumRust: '1.88',
    probe,
  })
  assert.ok(checks.some((check) => !check.ok && check.id === 'native-webkit2gtk-4.1'))
  assert.ok(checks.some((check) => !check.ok && check.id === 'native-gtk+-3.0'))
  assert.ok(calls.every(([, args]) => !args.some((arg) => /^(build|install|dev|ci)$/.test(arg))))
})

// rav1e's x86-64 assembly (docs/spec/native-compute.md, Image encoding)
test('desktop preflight requires NASM on Linux', () => {
  const calls = []
  const checks = probeEnvironment({
    root,
    platform: 'linux',
    nodeVersion: '22.12.0',
    minimumRust: '1.88',
    probe: (command, args) => {
      calls.push([command, args])
      if (command === 'nasm') return { ok: false, detail: 'not found' }
      return { ok: true, detail: command === 'rustc' ? 'rustc 1.88.0' : '1.4.2' }
    },
  })
  assert.ok(checks.some((check) => !check.ok && check.id === 'nasm'))
  assert.deepEqual(
    calls.find(([command]) => command === 'nasm'),
    ['nasm', ['-v']],
  )
})

test('desktop preflight detects unsupported Node and Rust versions', () => {
  const checks = probeEnvironment({
    root,
    platform: 'win32',
    nodeVersion: '20.0.0',
    minimumRust: '1.88',
    probe: (command) => ({ ok: true, detail: command === 'rustc' ? 'rustc 1.80.0' : 'available' }),
  })
  assert.ok(checks.some((check) => !check.ok && check.id === 'node'))
  assert.ok(checks.some((check) => !check.ok && check.id === 'rustc'))
})

// Tool availability does not certify that a package has been built or installed.
test('desktop preflight accepts adequate installed build prerequisites', () => {
  const checks = probeEnvironment({
    root,
    platform: 'linux',
    nodeVersion: '22.12.0',
    minimumRust: '1.88',
    probe: (command) => ({
      ok: true,
      detail: command === 'rustc' ? 'rustc 1.88.0' : command === 'bun' ? '1.4.2' : 'available',
    }),
  })
  assert.deepEqual(
    checks.filter((check) => !check.ok),
    [],
  )
})

test('desktop preflight requires the custom MIME and existing license directory mappings', () => {
  assert.deepEqual(sources.config.bundle.linux.deb.files, {
    '/usr/share/mime/packages/gladoffice.xml': './resources/gladoffice.xml',
    '/usr/share/doc/gladoffice/licenses': '../../../dist/licenses',
    '/usr/share/doc/gladoffice/native-licenses': './target/native-notices',
    // the apt repository's key, which the postinst installs (docs/spec/desktop.md, Apt repository)
    '/usr/share/gladoffice/gladoffice.gpg': '../apt/gladoffice.gpg',
    // ONNX Runtime, staged by scripts/onnxruntime.mjs (docs/spec/native-compute.md)
    '/usr/lib/gladoffice/onnxruntime': './target/onnxruntime',
    // Tesseract, built by scripts/tesseract.mjs (docs/spec/native-compute.md, OCR)
    '/usr/lib/gladoffice/tesseract': './target/tesseract',
    // PDFium, staged by scripts/pdfium.mjs (docs/spec/native-compute.md, PDF rendering)
    '/usr/lib/gladoffice/pdfium': './target/pdfium',
  })
  const config = structuredClone(sources.config)
  config.bundle.linux.deb.files = {}
  const checks = inspectSources({ ...sources, config })
  assert.ok(checks.some((check) => !check.ok && check.id === 'linux-payload-mapping'))
})

test('desktop preflight requires the Linux native notice hook and separate payload', () => {
  const config = structuredClone(sources.config)
  delete config.build.beforeBundleCommand
  delete config.bundle.linux.deb.files['/usr/share/doc/gladoffice/native-licenses']
  assert.ok(
    inspectSources({ ...sources, config }).some(
      ({ id, ok }) => id === 'native-notice-mapping' && !ok,
    ),
  )
})
