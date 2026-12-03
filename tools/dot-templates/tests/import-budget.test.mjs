// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { unpack } from '../lib/delivery.mjs'
import { readKit } from '../../model-library/sources/kenney.mjs'

test('reserves the total before extracting a delivery or model kit', (t) => {
  const zip = zipSync({ 'License.txt': Uint8Array.of(1, 2), 'REPORT.md': Uint8Array.of(3, 4) })
  const dir = mkdtempSync(join(tmpdir(), 'asset-import-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'kit.zip')
  writeFileSync(file, zip)
  const caps = { count: 2, entry: 2, total: 4 }
  assert.deepEqual([...unpack(zip, caps).files['REPORT.md']], [3, 4])
  assert.deepEqual([...readKit(file, caps).get('License.txt')], [1, 2])
  caps.total--
  assert.throws(() => unpack(zip, caps), /limit/)
  assert.throws(() => readKit(file, caps), /limit/)
})
