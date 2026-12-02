// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'

const root = fileURLToPath(new URL('../../', import.meta.url))
const formats = [
  { format: 'docx', app: 'docs', extension: 'docx', fixture: 'fixtures/generated/simple.docx' },
  { format: 'workbook', app: 'sheets', extension: 'xlsx', fixture: 'fixtures/blank/blank.xlsx' },
  { format: 'pdf', app: 'pdf', extension: 'pdf' },
]

function runCorpus({ app }, directory) {
  const reportPath = join(directory, 'report.json')
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'node_modules/vitest/vitest.mjs'),
      'run',
      app === 'pdf' ? 'tests/engine/corpus-roundtrip.test.ts' : 'tests/corpus-roundtrip.test.ts',
      '--maxWorkers=1',
    ],
    {
      cwd: join(root, 'apps', app),
      env: {
        ...process.env,
        CORPUS_DIRS: directory,
        CORPUS_REPORT: reportPath,
        CORPUS_LIMIT: '0',
        CORPUS_PROGRESS: '',
        NO_COLOR: '1',
      },
      encoding: 'utf8',
      timeout: 120_000,
      maxBuffer: 2 << 20,
    },
  )
  assert.ifError(result.error)
  assert.equal(result.signal, null, result.stderr)
  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  assert.equal(report.files, 1)
  return { result, report, counts: app === 'sheets' ? report.kinds.xlsx : report }
}

for (const format of formats) {
  test(`${format.format} corpus fails unreadable files after writing the failure report`, () => {
    const directory = mkdtempSync(join(tmpdir(), 'gladoffice-corpus-invalid-'))
    try {
      const file = join(directory, `invalid.${format.extension}`)
      writeFileSync(file, 'This is not an office document.')
      const { result, report, counts } = runCorpus(format, directory)
      assert.equal(counts.opened, 0)
      assert.equal(counts.crashes, 1)
      assert.equal(report.crashFiles[0].file, file)
      assert.equal(result.status, 1, `The corpus accepted an unreadable file:\n${result.stdout}`)
      assert.match(result.stderr, new RegExp(`invalid\\.${format.extension}`))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test(`${format.format} corpus accepts a preserved file and edit`, async () => {
    const directory = mkdtempSync(join(tmpdir(), 'gladoffice-corpus-valid-'))
    try {
      const file = join(directory, `valid.${format.extension}`)
      if (format.fixture) copyFileSync(join(root, format.fixture), file)
      else {
        const pdf = await PDFDocument.create()
        pdf.addPage().drawText('Corpus text survives saving and adding a note.')
        writeFileSync(file, await pdf.save())
      }
      const { result, report, counts } = runCorpus(format, directory)
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
      assert.equal(counts.opened, 1)
      assert.equal(counts.unchangedOk, 1)
      assert.equal(counts.editedOk, 1)
      assert.equal(counts.crashes, 0)
      assert.deepEqual(report.hangs, [])
      assert.deepEqual(report.problemFiles, [])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
}

test('a part only an orphan part points at is an orphan too', async () => {
  const { referencedParts } = await import('../corpus/corpus.mjs')
  const enc = (s) => new TextEncoder().encode(s)
  const rel = (id, target) => `<Relationship Id="${id}" Type="t" Target="${target}"/>`
  const rels = (...items) => enc(`<Relationships>${items.join('')}</Relationships>`)
  const used = referencedParts({
    '_rels/.rels': rels(rel('rId1', 'word/document.xml')),
    'word/document.xml': enc('<w:document><a:blip r:embed="rId1"/></w:document>'),
    'word/_rels/document.xml.rels': rels(
      rel('rId1', 'media/used.png'),
      rel('rId2', 'diagrams/drawing1.xml'),
    ),
    'word/diagrams/drawing1.xml': enc('<dsp:drawing><a:blip r:embed="rId1"/></dsp:drawing>'),
    'word/diagrams/_rels/drawing1.xml.rels': rels(rel('rId1', '../media/orphan.png')),
  })
  assert.deepEqual([...used].sort(), ['word/document.xml', 'word/media/used.png'])
})

// creating symlinks needs a privilege Windows CI runners lack (EPERM)
test(
  'a corpus sample follows file symlinks and skips linked directories',
  { skip: process.platform === 'win32' },
  async () => {
    const { corpusFiles } = await import('../corpus/corpus.mjs')
    const directory = mkdtempSync(join(tmpdir(), 'gladoffice-corpus-sample-'))
    try {
      const link = join(directory, 'sample.docx')
      const document = join(directory, 'original')
      writeFileSync(document, 'sample')
      symlinkSync(document, link, 'file')
      symlinkSync(directory, join(directory, 'loop.docx'), 'junction')
      assert.deepEqual(corpusFiles(/\.docx$/, [directory]), [link])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  },
)
