// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { measure } from './sizes.mjs'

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
  file('latest-linux.yml', 10)
  const rows = measure(root)
  assert.deepEqual(
    rows.map(({ what, bytes, ok }) => [what, bytes, ok]),
    [
      ['Electron runtime (linux-unpacked)', 1203, true],
      ['Addon + gladoffice-engine (linux-unpacked)', 700, true],
      ['GladOffice-linux-amd64.deb', 2000, true],
      ['GladOffice-linux-x86_64.AppImage', 491 * MiB, false],
    ],
  )
  // the budgets of desktop-electron.md, Sizes and memory (the runtime, .deb and AppImage:
  // owner decision, 2026-12-11)
  assert.deepEqual(
    rows.map(({ budget }) => budget),
    [285 * MiB, 30e6, 425 * MiB, 490 * MiB],
  )
})
