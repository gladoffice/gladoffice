// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { CORPUS_ROOT, fetchCorpus, matches, parseManifest, selectRows } from '../corpus/fetch.mjs'

const HEAD = 'sha256\tpath\tsource\tlicence\tsize\tkind\turl'
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const line = (bytes, path, url = `https://example.test/${path}`) =>
  [sha(bytes), path, 'src', 'MIT', bytes.length, 'docx', url].join('\t')
const response = (bytes, status = 200) => new Response(status === 200 ? bytes : null, { status })

test('the committed manifest parses and every row has a url', () => {
  const rows = parseManifest(readFileSync(join(CORPUS_ROOT, 'MANIFEST.tsv'), 'utf8'))
  assert.ok(rows.length > 9000)
  assert.ok(rows.every((row) => row.url.startsWith('https://')))
})

test('the manifest parser refuses unsafe paths, bad hashes and missing columns', () => {
  const good = Buffer.from('a')
  assert.equal(parseManifest(`${HEAD}\n${line(good, 'docx/a.docx')}\n`)[0].size, 1)
  assert.throws(() => parseManifest(`${HEAD}\n${line(good, 'docx/../../x')}`), /outside/)
  assert.throws(() => parseManifest(`${HEAD}\n${line(good, '/etc/x')}`), /outside/)
  assert.throws(() => parseManifest(`${HEAD}\n${line(good, 'other/docx/../a.docx')}`), /outside/)
  assert.throws(() => parseManifest(`${HEAD}\n${line(good, 'docx/a', 'http://x/a')}`), /https/)
  assert.throws(
    () => parseManifest(`${HEAD}\n${line(good, 'docx/a').replace(/^[0-9a-f]+/, 'zz')}`),
    /sha256/,
  )
  assert.throws(
    () => parseManifest(`${HEAD}\n${line(good, 'docx/a')}\n${line(good, 'docx/a')}`),
    /twice/,
  )
  assert.throws(() => parseManifest('sha256\tpath\n'), /lacks column/)
  const rows = parseManifest(`${HEAD}\n${line(good, 'docx/a')}\n${line(good, 'other/xlsx/wps/b')}`)
  assert.deepEqual(
    selectRows(rows, { kinds: ['other'] }).map((r) => r.path),
    ['other/xlsx/wps/b'],
  )
})

test('fetching skips correct files, links local copies, retries and refuses changed bytes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-corpus-fetch-'))
  try {
    const a = Buffer.from('file a')
    const b = Buffer.from('file b')
    const c = Buffer.from('file c')
    const rows = parseManifest(
      [HEAD, line(a, 'docx/a.docx'), line(b, 'xlsx/b.xlsx'), line(c, 'docx/c.docx')].join('\n'),
    )
    const dest = join(dir, 'corpus')
    const from = join(dir, 'local')
    mkdirSync(join(from, 'docx'), { recursive: true })
    writeFileSync(join(from, 'docx', 'a.docx'), a)
    const calls = []
    let busy = 1
    const fetchImpl = async (url) => {
      calls.push(url)
      if (url.endsWith('b.xlsx')) return busy-- > 0 ? response(null, 503) : response(b)
      return response(Buffer.from('file C'))
    }
    const first = await fetchCorpus(rows, { dest, from, fetchImpl, jobs: 2, retryMs: 1 })
    assert.equal(first.linked + first.copied, 1)
    assert.equal(first.downloaded, 1)
    assert.deepEqual(
      first.failed.map((f) => f.row.path),
      ['docx/c.docx'],
    )
    assert.match(first.failed[0].reason, /other bytes/)
    assert.ok(matches(join(dest, 'docx', 'a.docx'), rows[0]))
    assert.ok(matches(join(dest, 'xlsx', 'b.xlsx'), rows[1]))
    assert.ok(!existsSync(join(dest, 'docx', 'c.docx')))
    assert.ok(!existsSync(join(dest, 'docx', 'c.docx.part')))
    assert.equal(
      statSync(join(dest, 'docx', 'a.docx')).ino,
      statSync(join(from, 'docx', 'a.docx')).ino,
    )

    // a second run touches nothing that is already correct; a damaged file is fetched again
    writeFileSync(join(dest, 'xlsx', 'b.xlsx'), 'damaged')
    calls.length = 0
    const second = await fetchCorpus(rows.slice(0, 2), { dest, from, fetchImpl, retryMs: 1 })
    assert.equal(second.present, 1)
    assert.equal(second.downloaded, 1)
    assert.equal(calls.length, 1)
    assert.equal(second.failed.length, 0)

    const offline = await fetchCorpus(rows.slice(2), { dest, download: false })
    assert.match(offline.failed[0].reason, /downloads are off/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
