// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { docxRows, NEUTRAL_FLAGS, parseManifest, seeded, stratifiedSample } from '../select.mjs'

const HEAD =
  'sha256\tpath\tsource\tlicence\tapplication\tappVersion\tsize\tflags\tkind\tcategory\tconfidence\tclass'
const line = (name, flags, confidence = 'high', folder = 'docx', kind = 'docx') =>
  [
    '0'.repeat(64),
    `${folder}/${name}`,
    'src',
    'MIT',
    'Word',
    '16.0',
    '100',
    flags.join(','),
    kind,
    'word',
    confidence,
    '-',
  ].join('\t')

test('parseManifest reads rows with a flag list', () => {
  const rows = parseManifest(
    [HEAD, line('a.docx', ['tables', 'rsid']), line('b.docx', [])].join('\n') + '\n',
  )
  assert.deepEqual(rows[0].flags, ['tables', 'rsid'])
  assert.deepEqual(rows[1].flags, [])
  assert.equal(rows[0].path, 'docx/a.docx')
  assert.equal(rows[0].appVersion, '16.0')
})

test('docxRows keeps the corpus docx folder at the confidence and with the flags', () => {
  const rows = parseManifest(
    [
      HEAD,
      line('a.docx', ['tables']),
      line('b.docx', ['tables'], 'medium'),
      line('c.docx', [], 'high', 'other/docx/wps'),
      line('d.xlsx', [], 'high', 'xlsx', 'xlsx'),
    ].join('\n'),
  )
  assert.deepEqual(
    docxRows(rows).map((r) => r.path),
    ['docx/a.docx'],
  )
  assert.deepEqual(
    docxRows(rows, { confidence: 'any' }).map((r) => r.path),
    ['docx/a.docx', 'docx/b.docx'],
  )
  assert.deepEqual(docxRows(rows, { flags: ['images'] }), [])
})

test('seeded gives the same sequence for a seed', () => {
  const a = seeded(5)
  const b = seeded(5)
  assert.deepEqual([a(), a(), a()], [b(), b(), b()])
  assert.notEqual(seeded(6)(), seeded(5)())
})

function corpus() {
  const rows = []
  const add = (count, flags) => {
    for (let i = 0; i < count; i++)
      rows.push({ path: `docx/${flags.join('-') || 'plain'}-${i}.docx`, flags })
  }
  add(400, ['rsid'])
  add(300, ['rsid', 'tables'])
  add(200, ['tables', 'images', 'rsid'])
  add(5, ['ruby', 'cjk', 'rsid'])
  add(2, ['dropcap'])
  return rows
}

test('stratifiedSample is deterministic and keeps the rare features whole', () => {
  const rows = corpus()
  const a = stratifiedSample(rows, 60, 1)
  const b = stratifiedSample(rows, 60, 1)
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, stratifiedSample(rows, 60, 2))
  assert.equal(a.length, 60)
  assert.equal(new Set(a.map((r) => r.path)).size, 60)
  assert.equal(a.filter((r) => r.flags.includes('ruby')).length, 5)
  assert.equal(a.filter((r) => r.flags.includes('dropcap')).length, 2)
  // the three big strata share what is left evenly, not by size
  const plain = a.filter((r) => r.flags.join() === 'rsid').length
  assert.ok(plain <= 20 && plain >= 15, String(plain))
  assert.deepEqual(
    a.map((r) => r.path),
    [...a.map((r) => r.path)].sort((x, y) => x.localeCompare(y)),
  )
})

test('stratifiedSample returns everything when asked for more, and a neutral flag picks no stratum', () => {
  const rows = corpus()
  assert.equal(stratifiedSample(rows, 5000, 1).length, rows.length)
  assert.ok(NEUTRAL_FLAGS.has('rsid'))
  const small = stratifiedSample(
    [
      { path: 'a', flags: ['rsid'] },
      { path: 'b', flags: ['rsid'] },
    ],
    1,
    1,
  )
  assert.equal(small.length, 1)
})
