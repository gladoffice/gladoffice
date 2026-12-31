// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { hash, REPO, rng } from '../harness.mjs'
import { mutate } from '../mutate.mjs'

for (const path of [
  'fixtures/sheets/08-formulas-basic-shared.xlsx',
  'e2e/fixtures/conversion-matrix/matrix.pdf',
  'e2e/fixtures/conversion-matrix/viewers/drawing.svg',
  'e2e/fixtures/conversion-matrix/matrix.mid',
])
  test(`case n of ${path} is the same file every time, and another than case n+1`, (t) => {
    const original = new Uint8Array(readFileSync(join(REPO, path)))
    const cases = () =>
      Array.from({ length: 12 }, (_, n) =>
        Buffer.from(mutate(path, original, rng(hash(`1:${path}:${n}`)))).toString('base64'),
      )
    const first = cases()
    // a zip holds the time it was made, in steps of two seconds
    t.mock.method(Date, 'now', () => 1_900_000_000_000)
    assert.deepEqual(cases(), first)
    assert.ok(new Set(first).size > 9)
  })
