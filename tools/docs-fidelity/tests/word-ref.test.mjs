// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readWordReference, wordReferenceDir } from '../word-ref.mjs'

test('the Word reference maps corpus paths to exported PDFs; the last log row wins and printed ones are marked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'word-ref-'))
  try {
    mkdirSync(join(dir, 'out'))
    writeFileSync(
      join(dir, 'manifest.tsv'),
      'id\tpath\tsha256\tbytes\tfile\tpdf\n' +
        'a\tdocx/a.docx\tx\t1\ta\ta.pdf\n' +
        'b\tdocx/b.docx\tx\t1\tb\tb.pdf\n' +
        'c\tdocx/c.docx\tx\t1\tc\tc.pdf\n',
    )
    writeFileSync(
      join(dir, 'out/log.tsv'),
      'id\tstatus\tseconds\tpages\tword_version\terror\tmethod\n' +
        'a\tok\t1\t3\t16.0\t\texport\n' +
        'b\terror\t1\t\t16.0\tfailed\t\n' +
        'b\tok\t2\t1\t16.0\tfallback\tprint\n' +
        'c\terror\t1\t\t16.0\tfailed\t\n',
    )
    for (const name of ['a.pdf', 'b.pdf']) writeFileSync(join(dir, 'out', name), '%PDF')
    const ref = readWordReference(dir)
    assert.equal(ref.size, 2)
    assert.deepEqual(ref.pdfFor('docx/a.docx'), {
      pdf: join(dir, 'out/a.pdf'),
      pages: 3,
      print: false,
      version: '16.0',
    })
    assert.equal(ref.pdfFor('docx/b.docx')?.print, true)
    assert.equal(ref.pdfFor('docx/c.docx'), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the reference folder: option, then env, then the newest fixtures folder; none turns it off', () => {
  const root = mkdtempSync(join(tmpdir(), 'word-ref-root-'))
  const saved = process.env.DOCS_FIDELITY_WORD_PDFS
  try {
    delete process.env.DOCS_FIDELITY_WORD_PDFS
    assert.equal(wordReferenceDir(undefined, root), null)
    for (const name of ['word-2016-16.0.1', 'word-2024-16.0.17932', 'empty']) {
      mkdirSync(join(root, 'fixtures/corpus/word-pdf', name), { recursive: true })
      if (name !== 'empty')
        writeFileSync(join(root, 'fixtures/corpus/word-pdf', name, 'manifest.tsv'), 'id\n')
    }
    assert.equal(
      wordReferenceDir(undefined, root),
      join(root, 'fixtures/corpus/word-pdf/word-2024-16.0.17932'),
    )
    process.env.DOCS_FIDELITY_WORD_PDFS = '/elsewhere'
    assert.equal(wordReferenceDir(undefined, root), '/elsewhere')
    assert.equal(wordReferenceDir('/given', root), '/given')
    assert.equal(wordReferenceDir('none', root), null)
  } finally {
    if (saved === undefined) delete process.env.DOCS_FIDELITY_WORD_PDFS
    else process.env.DOCS_FIDELITY_WORD_PDFS = saved
    rmSync(root, { recursive: true, force: true })
  }
})

test('a flat Word reference folder keeps the PDFs and log beside the manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'word-ref-flat-'))
  try {
    writeFileSync(join(dir, 'manifest.tsv'), 'id\tpath\tpdf\na\tdocx/a.docx\ta.pdf\n')
    writeFileSync(
      join(dir, 'log.tsv'),
      'id\tstatus\tseconds\tpages\tword_version\terror\tmethod\na\tok\t1\t2\t16.0\t\texport\n',
    )
    writeFileSync(join(dir, 'a.pdf'), '%PDF')
    assert.equal(readWordReference(dir).pdfFor('docx/a.docx')?.pdf, join(dir, 'a.pdf'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
