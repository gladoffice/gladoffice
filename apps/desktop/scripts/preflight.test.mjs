// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inspectSources, probeEnvironment, readSources } from './preflight.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const sources = readSources(root)

test('desktop associations have native and shell routes in production sources', () => {
  assert.deepEqual(
    inspectSources(sources).filter((check) => !check.ok),
    [],
  )
  assert.match(
    readFileSync(new URL('../src-tauri/src/lib.rs', import.meta.url), 'utf8'),
    /pub use launch_files::openable_paths/,
  )
})

test('desktop preflight detects missing native and shell routes', () => {
  const checks = inspectSources({
    ...sources,
    native: sources.native.replace('"xlsm",', ''),
    shell: sources.shell.replace("'tsv'", "'unsupported'"),
  })
  assert.ok(
    checks.some(
      (check) => !check.ok && check.id === 'native-routes' && check.detail.includes('xlsm'),
    ),
  )
  assert.ok(
    checks.some(
      (check) => !check.ok && check.id === 'shell-routes' && check.detail.includes('tsv'),
    ),
  )
})

test('desktop preflight rejects launcher and bundle drift', () => {
  const checks = inspectSources({
    ...sources,
    desktop: sources.desktop.replace(' %F', ''),
    config: { ...sources.config, bundle: { ...sources.config.bundle, targets: ['appimage'] } },
  })
  assert.ok(checks.some((check) => !check.ok && check.id === 'desktop-template'))
  assert.ok(checks.some((check) => !check.ok && check.id === 'bundle-targets'))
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
      detail: command === 'rustc' ? 'rustc 1.88.0' : command === 'npm' ? '10.0.0' : 'available',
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
