// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPackage } from '@electron/asar'
import { measure, strayFiles } from './sizes.mjs'

const MiB = 1024 * 1024

test('the sizes script measures Electron, the addon and engine, and each package against its budget', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-sizes-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = (path, bytes) => {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), Buffer.alloc(bytes))
  }
  // electron-builder's unpacked Linux app: Electron's files, and what the app adds to resources/
  file('linux-unpacked/gladoffice', 1000)
  file('linux-unpacked/locales/en-US.pak', 200)
  file('linux-unpacked/resources/app.asar', 5000)
  file('linux-unpacked/resources/app.asar.unpacked/native/gladoffice-desktop-node.node', 300)
  file('linux-unpacked/resources/gladoffice-engine', 400)
  file('linux-unpacked/resources/onnxruntime/libonnxruntime.so.1', 700)
  file('linux-unpacked/resources/licenses/LICENSES.chromium.html', 50)
  file('linux-unpacked/resources/package-type', 3)
  file('GladOffice-linux-amd64.deb', 2000)
  file('GladOffice-linux-x86_64.AppImage', 491 * MiB)
  file('GladOffice-linux-x86_64.rpm', 3000)
  file('latest-linux.yml', 10)
  const rows = measure(root)
  assert.deepEqual(
    rows.map(({ what, bytes, ok }) => [what, bytes, ok]),
    [
      ['Electron runtime (linux-unpacked)', 1203, true],
      ['Addon + gladoffice-engine (linux-unpacked)', 700, true],
      ['GladOffice-linux-amd64.deb', 2000, true],
      ['GladOffice-linux-x86_64.AppImage', 491 * MiB, false],
      ['GladOffice-linux-x86_64.rpm', 3000, true],
    ],
  )
  // the budgets of desktop-electron.md, Sizes and memory (the runtime, .deb and AppImage:
  // owner decision, 2026-12-11)
  assert.deepEqual(
    rows.map(({ budget }) => budget),
    [285 * MiB, 30e6, 425 * MiB, 490 * MiB, 425 * MiB],
  )
})

test('Windows has budgets of its own for the runtime, larger there, and the installer', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-sizes-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'win-unpacked/resources'), { recursive: true })
  writeFileSync(join(root, 'win-unpacked/gladoffice.exe'), Buffer.alloc(1000))
  writeFileSync(join(root, 'GladOffice-windows-x64-setup.exe'), Buffer.alloc(500))
  assert.deepEqual(
    measure(root).map(({ what, budget }) => [what, budget]),
    [
      ['Electron runtime (win-unpacked)', 342 * MiB],
      ['Addon + gladoffice-engine (win-unpacked)', 30e6],
      ['GladOffice-windows-x64-setup.exe', 401 * MiB],
    ],
  )
})

test('the packed asar holds only the bundles in out/ and no file over 60 MB', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-asar-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = (path, bytes) => {
    mkdirSync(join(root, 'app', path, '..'), { recursive: true })
    writeFileSync(join(root, 'app', path), Buffer.alloc(bytes))
  }
  for (const bundle of ['main', 'preload', 'compute']) file(`out/${bundle}.cjs`, 10)
  file('dist/index.html', 10)
  file('dist/convert/soffice.wasm', 1000)
  const packed = join(root, 'linux-unpacked/resources/app.asar')
  await createPackage(join(root, 'app'), packed)
  assert.deepEqual(strayFiles(root, 500), ['/dist/convert/soffice.wasm: 1,000 B, over 500 B'])
  // a development run's addon and engine left in out/ (another output folder: the asar
  // module caches each archive's header by its path)
  file('out/gladoffice-desktop-node.node', 10)
  file('out/gladoffice-engine', 10)
  await createPackage(join(root, 'app'), join(root, 'second/linux-unpacked/resources/app.asar'))
  assert.deepEqual(strayFiles(join(root, 'second'), 2000), [
    '/out/gladoffice-desktop-node.node: not one of the bundles',
    '/out/gladoffice-engine: not one of the bundles',
  ])
})
