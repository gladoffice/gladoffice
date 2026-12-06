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
import { corpusFiles } from '../corpus/corpus.mjs'
import {
  CORPUS_ROOT,
  fetchCorpus,
  linkReferencePdfs,
  matches,
  parseManifest,
  selectRows,
} from '../corpus/fetch.mjs'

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

test('Office reference sets (word-pdf/, office-pdf/) are linked from --from, replaced when changed, skipped when absent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-corpus-wordpdf-'))
  try {
    const from = join(dir, 'local')
    const dest = join(dir, 'corpus')
    assert.deepEqual(linkReferencePdfs(from, dest), { present: 0, linked: 0, copied: 0 })
    assert.ok(!existsSync(join(dest, 'word-pdf')))

    const set = join(from, 'word-pdf', 'word-2024-16.0.17932')
    mkdirSync(join(set, 'out'), { recursive: true })
    writeFileSync(join(set, 'manifest.tsv'), 'id\n')
    writeFileSync(join(set, 'out', 'a.docx.pdf'), '%PDF-1 a')
    writeFileSync(join(from, 'other.txt'), 'not a word-pdf file')

    const first = linkReferencePdfs(from, dest)
    assert.equal(first.linked + first.copied, 2)
    const linked = join(dest, 'word-pdf', 'word-2024-16.0.17932', 'out', 'a.docx.pdf')
    assert.equal(readFileSync(linked, 'utf8'), '%PDF-1 a')
    assert.equal(statSync(linked).ino, statSync(join(set, 'out', 'a.docx.pdf')).ino)
    assert.ok(!existsSync(join(dest, 'other.txt')))

    // a second run touches nothing; a changed file under the same name is replaced
    assert.deepEqual(linkReferencePdfs(from, dest), { present: 2, linked: 0, copied: 0 })
    // (the destination file is a hard link: unlink it first, or the write would change the source)
    const stale = join(dest, 'word-pdf', 'word-2024-16.0.17932', 'manifest.tsv')
    rmSync(stale)
    writeFileSync(stale, 'old\n')
    const third = linkReferencePdfs(from, dest)
    assert.equal(third.present, 1)
    assert.equal(third.linked + third.copied, 1)
    assert.equal(
      readFileSync(join(dest, 'word-pdf', 'word-2024-16.0.17932', 'manifest.tsv'), 'utf8'),
      'id\n',
    )

    // the Office export sets come the same way, and `folders` picks which
    const office = join(from, 'office-pdf', 'office-2024-16.0.17932')
    mkdirSync(join(office, 'docs'), { recursive: true })
    writeFileSync(join(office, 'manifest.tsv'), 'path\n')
    writeFileSync(join(office, 'docs', 'a.pdf'), '%PDF-1 a')
    assert.deepEqual(linkReferencePdfs(from, dest, ['office-pdf']), {
      present: 0,
      linked: 2,
      copied: 0,
    })
    assert.ok(
      existsSync(join(dest, 'office-pdf', 'office-2024-16.0.17932', 'docs', 'a.pdf')) &&
        existsSync(join(dest, 'word-pdf', 'word-2024-16.0.17932', 'manifest.tsv')),
    )
    assert.deepEqual(linkReferencePdfs(from, dest, ['word-pdf']), {
      present: 2,
      linked: 0,
      copied: 0,
    })

    // the sweeps do not take Office's PDFs and lists for corpus input (but a folder named on its own is walked)
    mkdirSync(join(dest, 'docx'))
    writeFileSync(join(dest, 'docx', 'a.docx'), 'a')
    const walked = (dirs) =>
      corpusFiles(/\.(docx|pdf|tsv)$/i, dirs).map((path) => path.slice(dest.length + 1))
    assert.deepEqual(walked([dest]), [join('docx', 'a.docx')])
    assert.equal(walked([join(dest, 'word-pdf')]).length, 2)
    assert.equal(walked([join(dest, 'office-pdf')]).length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
