// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { docxRows, fileId, parseManifest, stratifiedSample } from '../select.mjs'
import {
  buildKit,
  importKit,
  kitEntries,
  lastLogRows,
  listFile,
  manifestTsv,
  referenceName,
  selectKitRows,
} from '../word-ref/make-kit.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const HEAD = 'sha256\tpath\tsource\tlicence\tapplication\tappVersion\tsize\tflags\tkind\tconfidence'
const corpusRow = (name, bytes, { flags = '', kind = 'docx', confidence = 'high' } = {}) =>
  [
    sha(bytes),
    `docx/${name}`,
    'src',
    'MIT',
    'Word',
    '16.0',
    bytes.length,
    flags,
    kind,
    confidence,
  ].join('\t')

/** a temp folder that is removed when `body` ends */
async function inTemp(body) {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-word-kit-'))
  try {
    return await body(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** a corpus folder with a MANIFEST.tsv and the files it lists */
function fakeCorpus(dir, files) {
  const lines = [HEAD]
  for (const [name, text, options] of files) {
    const bytes = Buffer.from(text)
    lines.push(corpusRow(name, bytes, options))
    mkdirSync(join(dir, 'docx'), { recursive: true })
    writeFileSync(join(dir, 'docx', name), bytes)
  }
  writeFileSync(join(dir, 'MANIFEST.tsv'), lines.join('\n') + '\n')
  return parseManifest(readFileSync(join(dir, 'MANIFEST.tsv'), 'utf8'))
}

const ENV = [
  'Generated: 2026-11-25 10:28:56 +01:00',
  'Windows: Windows 10 Education | version 25H2',
  'Word: Microsoft Word | Version 16.0 | Build 16.0.17932',
  'Office Click-to-Run: products ProjectPro2024Volume,ProPlus2024Volume,VisioPro2024Volume | version 16.0.17932.21140 | channel http://example.test/x | platform x64',
  'Word active printer: Microsoft Print to PDF',
].join('\n')

test('convert.ps1 is ASCII (Windows PowerShell 5.1 reads it as ANSI) and carries the licence line', () => {
  const text = readFileSync(join(HERE, '../word-ref/convert.ps1'), 'latin1')
  assert.equal(
    [...text].some((char) => char.charCodeAt(0) > 127),
    false,
  )
  assert.ok(text.startsWith('# SPDX-License-Identifier: Apache-2.0\n'))
})

test('the kit file names keep .docx and never exceed the harness file id', () => {
  const long = {
    sha256: 'a'.repeat(64),
    path: `docx/${'b'.repeat(80)}.docx`,
    size: '10',
  }
  const [a, b] = kitEntries([{ sha256: sha('x'), path: 'docx/aaaa-Table 1.docx', size: '3' }, long])
  assert.equal(a.id, `${sha('x').slice(0, 12)}-aaaa-Table_1.docx`)
  assert.equal(a.file, a.id)
  assert.equal(a.pdf, `${a.id}.pdf`)
  assert.equal(b.id, fileId(long))
  assert.equal(b.id.endsWith('.docx'), false)
  assert.equal(b.file, `${b.id}.docx`)
  assert.equal(b.pdf, `${b.id}.pdf`)
  assert.equal(
    manifestTsv([a]).split('\n')[0],
    'id\tpath\tsha256\tbytes\tfile\tpdf',
    'the columns the harness reads',
  )
})

test('the default selection is the harness sample; a list picks its own files, sorted', () => {
  const rows = parseManifest(
    [
      HEAD,
      ...['d', 'a', 'c', 'b'].map((n) => corpusRow(`${n}.docx`, Buffer.from(n))),
      corpusRow('m.docx', Buffer.from('m'), { confidence: 'medium' }),
      corpusRow('x.xlsx', Buffer.from('x'), { kind: 'xlsx' }),
    ].join('\n'),
  )
  assert.deepEqual(
    selectKitRows(rows, { sample: 3, seed: 7 }).map((r) => r.path),
    stratifiedSample(docxRows(rows, { confidence: 'high' }), 3, 7).map((r) => r.path),
  )
  assert.equal(selectKitRows(rows, { sample: 99 }).length, 4)
  assert.deepEqual(
    selectKitRows(rows, { list: ['docx/c.docx', 'docx/a.docx', 'docx/c.docx', 'docx/m.docx'] }).map(
      (r) => r.path,
    ),
    ['docx/a.docx', 'docx/c.docx', 'docx/m.docx'],
  )
  assert.throws(() => selectKitRows(rows, { list: ['docx/a.docx', 'docx/x.xlsx'] }), /x\.xlsx/)
  assert.deepEqual(listFile('# head\ndocx/a.docx  # note\r\n\n  docx/b.docx\n'), [
    'docx/a.docx',
    'docx/b.docx',
  ])
})

test('a kit holds the checked documents, the manifest, the converter and the readme', async () => {
  await inTemp((dir) => {
    const corpus = join(dir, 'corpus')
    mkdirSync(corpus)
    const rows = fakeCorpus(corpus, [
      ['aa11-one.docx', 'one'],
      ['bb22-two.docx', 'two'],
    ])
    const out = join(dir, 'kit')
    const entries = buildKit(rows, { corpusDir: corpus, outDir: out })
    assert.deepEqual(readdirSync(out).sort(), ['README.md', 'convert.ps1', 'docs', 'manifest.tsv'])
    assert.deepEqual(readdirSync(join(out, 'docs')).sort(), entries.map((e) => e.file).sort())
    const manifest = parseManifest(readFileSync(join(out, 'manifest.tsv'), 'utf8'))
    assert.equal(manifest.length, 2)
    assert.equal(manifest[0].path, 'docx/aa11-one.docx')
    assert.equal(manifest[0].bytes, '3')
    assert.equal(manifest[0].sha256, sha('one'))
    assert.equal(readFileSync(join(out, 'docs', manifest[0].file), 'utf8'), 'one')
    assert.equal(
      readFileSync(join(out, 'convert.ps1'), 'utf8'),
      readFileSync(join(HERE, '../word-ref/convert.ps1'), 'utf8'),
    )

    // a kit is not rewritten by accident, and its out/ is never touched
    mkdirSync(join(out, 'out'))
    writeFileSync(join(out, 'out', 'a.pdf'), '%PDF-1')
    assert.throws(() => buildKit(rows, { corpusDir: corpus, outDir: out }), /already a kit/)
    buildKit(rows, { corpusDir: corpus, outDir: out, force: true })
    assert.ok(existsSync(join(out, 'out', 'a.pdf')))

    // a corpus file that is gone or changed stops the build
    writeFileSync(join(corpus, 'docx', 'bb22-two.docx'), 'changed')
    assert.throws(
      () => buildKit(rows, { corpusDir: corpus, outDir: join(dir, 'kit2') }),
      /1 corpus file\(s\) missing or changed, e\.g\. docx\/bb22-two\.docx/,
    )
  })
})

test('the set is named from env.txt: Office product year and Word build', () => {
  assert.equal(referenceName(ENV), 'word-2024-16.0.17932')
  assert.equal(
    referenceName(ENV.replace(/products [^|]*/, 'products O365ProPlusRetail ')),
    'word-365-16.0.17932',
  )
  assert.throws(() => referenceName('Word: Microsoft Word'), /Office product and the Word build/)
})

test('the last log row of an id wins', () => {
  const log = lastLogRows(
    'id\tstatus\tseconds\tpages\tword_version\terror\tmethod\r\n' +
      'a\ttimeout\t300\t\t\tkilled after timeout\t\r\n' +
      'a\tok\t231.0\t392\t16.0\t\texport\r\n',
  )
  assert.equal(log.get('a').status, 'ok')
  assert.equal(log.get('a').method, 'export')
})

/** a finished kit: three documents, one printed, one retried, with env.txt and a stray temp file */
function finishedKit(dir, { skip = [] } = {}) {
  const ids = ['i1', 'i2', 'i3']
  const kit = join(dir, 'kit')
  mkdirSync(join(kit, 'out'), { recursive: true })
  writeFileSync(
    join(kit, 'manifest.tsv'),
    manifestTsv(
      ids.map((id) => ({
        id,
        path: `docx/${id}.docx`,
        sha256: sha(id),
        bytes: 1,
        file: `${id}.docx`,
        pdf: `${id}.pdf`,
      })),
    ),
  )
  for (const id of ids)
    if (!skip.includes(id)) writeFileSync(join(kit, 'out', `${id}.pdf`), `%PDF-1 ${id}`)
  writeFileSync(
    join(kit, 'out', 'log.tsv'),
    [
      'id\tstatus\tseconds\tpages\tword_version\terror\tmethod',
      'i1\tok\t1\t1\t16.0\t\texport',
      'i2\terror\t2\t\t16.0\texport failed\t',
      'i2\tok\t3\t2\t16.0\tconverted with fallback method 4 (print)\tprint',
      ...(skip.includes('i3')
        ? ['i3\tpassword\t1\t\t16.0\tpassword\t']
        : ['i3\tok\t1\t1\t16.0\t\texport']),
    ].join('\n') + '\n',
  )
  writeFileSync(join(kit, 'out', 'env.txt'), ENV + '\n')
  writeFileSync(join(kit, 'out', 'report.md'), '# report\n')
  writeFileSync(join(kit, 'out', 'msoFA19.tmp'), 'junk')
  writeFileSync(join(kit, 'out', 'i1.pdf.partial.pdf'), 'half')
  return kit
}

test('an import checks every PDF, lists the printed ones and copies the set', async () => {
  await inTemp((dir) => {
    const kit = finishedKit(dir)
    const dest = join(dir, 'word-pdf')
    // the kit folder and its out/ folder name the same set
    const result = importKit(kit, { dest })
    assert.equal(result.folder, 'word-2024-16.0.17932')
    assert.equal(result.imported, 3)
    assert.deepEqual(result.byMethod, { export: 2, print: 1 })
    assert.deepEqual(
      result.printed.map((e) => e.path),
      ['docx/i2.docx'],
    )
    assert.deepEqual(readdirSync(join(dest, result.folder)).sort(), [
      'env.txt',
      'i1.pdf',
      'i2.pdf',
      'i3.pdf',
      'log.tsv',
      'manifest.tsv',
      'report.md',
    ])

    // a set is not replaced without --force; the out/ folder gives the same result
    assert.throws(() => importKit(kit, { dest }), /already holds a set/)
    assert.equal(importKit(join(kit, 'out'), { dest, force: true }).imported, 3)
    assert.equal(importKit(kit, { dest, name: 'word-x', force: true }).target, join(dest, 'word-x'))
  })
})

test('an import with a PDF missing copies nothing unless allowed', async () => {
  await inTemp((dir) => {
    const kit = finishedKit(dir, { skip: ['i3'] })
    const dest = join(dir, 'word-pdf')
    const refused = importKit(kit, { dest })
    assert.equal(refused.imported, 0)
    assert.deepEqual(
      refused.failed.map((e) => [e.path, e.status]),
      [['docx/i3.docx', 'password']],
    )
    assert.ok(!existsSync(dest))
    const partial = importKit(kit, { dest, allowMissing: true })
    assert.equal(partial.imported, 2)
    assert.ok(!existsSync(join(partial.target, 'i3.pdf')))
  })
})

test('an import refuses a manifest whose pdf name leads out of the folder', async () => {
  await inTemp((dir) => {
    const kit = finishedKit(dir)
    writeFileSync(
      join(kit, 'manifest.tsv'),
      'id\tpath\tsha256\tbytes\tfile\tpdf\nx\tdocx/x.docx\t0\t1\tx.docx\t../x.pdf\n',
    )
    assert.throws(() => importKit(kit, { dest: join(dir, 'word-pdf') }), /bad pdf name/)
  })
})
