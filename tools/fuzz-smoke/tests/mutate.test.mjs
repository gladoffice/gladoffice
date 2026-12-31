// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { hash, REPO, rng } from '../harness.mjs'
import { mutate, mutateXml } from '../mutate.mjs'

test('a damaged XML text is still well-formed, so that a reader gets past its first check', () => {
  const xml =
    '<w><p r="1" bar="1" b="7"><t>one</t></p><s><c bar="2" r="2" b="8"><v>3</v><v/></c></s></w>'
  const parser = new new JSDOM('').window.DOMParser()
  for (let n = 0; n < 400; n++) {
    const damaged = mutateXml(xml, rng(n))
    const error = parser.parseFromString(damaged, 'application/xml').querySelector('parsererror')
    assert.equal(error, null, `${n}: ${damaged}`)
  }
})

test('the campaign refuses a limit that is no number, which would open nothing or never end', () => {
  for (const option of ['jobs', 'timeout', 'rss', 'minutes', 'case']) {
    const { status, stderr } = spawnSync(
      process.execPath,
      [join(REPO, 'tools/fuzz-campaign.mjs'), `--${option}`, '30s'],
      { encoding: 'utf8', timeout: 20_000 },
    )
    assert.equal(status, 1, option)
    assert.match(stderr, new RegExp(`--${option} 30s is not a number`))
  }
})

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
