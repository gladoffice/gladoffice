// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { readWordReference, wordReferenceDirs } from '../word-ref.mjs'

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

test('the reference folders: option, then env, then the newest Office set and the newest Word set; none turns it off', () => {
  const root = mkdtempSync(join(tmpdir(), 'word-ref-root-'))
  const saved = process.env.DOCS_FIDELITY_WORD_PDFS
  try {
    delete process.env.DOCS_FIDELITY_WORD_PDFS
    assert.deepEqual(wordReferenceDirs(undefined, root), [])
    const sets = [
      'word-pdf/word-2016-16.0.1',
      'word-pdf/word-2024-16.0.17932',
      'word-pdf/empty',
      'office-pdf/office-2024-16.0.17932',
    ]
    for (const name of sets) {
      mkdirSync(join(root, 'fixtures/corpus', name), { recursive: true })
      if (!name.endsWith('empty'))
        writeFileSync(join(root, 'fixtures/corpus', name, 'manifest.tsv'), 'id\n')
    }
    // the full Office set first, then the Word kit set (the fallback)
    assert.deepEqual(wordReferenceDirs(undefined, root), [
      join(root, 'fixtures/corpus/office-pdf/office-2024-16.0.17932'),
      join(root, 'fixtures/corpus/word-pdf/word-2024-16.0.17932'),
    ])
    process.env.DOCS_FIDELITY_WORD_PDFS = '/elsewhere'
    assert.deepEqual(wordReferenceDirs(undefined, root), ['/elsewhere'])
    assert.deepEqual(wordReferenceDirs(['/a', '/b'].join(delimiter), root), ['/a', '/b'])
    assert.deepEqual(wordReferenceDirs('none', root), [])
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

test('an Office export set reads its status per file (docx and xlsx) and has the first say over a Word kit set', () => {
  const dir = mkdtempSync(join(tmpdir(), 'word-ref-office-'))
  try {
    // the full Office set: no log.tsv, a status and a PDF path (relative to the set) per file
    const office = join(dir, 'office')
    mkdirSync(join(office, 'docs'), { recursive: true })
    mkdirSync(join(office, 'sheets'))
    mkdirSync(join(office, 'manual-timeouts'))
    writeFileSync(
      join(office, 'manifest.tsv'),
      'path\tsha256\tkind\tstatus\tpages\tpdf\tnote\n' +
        'docx/a.docx\tx\tdocx\tok\t4\tdocs/a.pdf\t\n' +
        'docx/b.docx\tx\tdocx\tfailed\t\t\tThe file appears to be corrupted.\n' +
        'xlsx/s.xlsx\tx\txlsx\tok\t0\tsheets/s.pdf\t\n' +
        'xlsx/t.xlsx\tx\txlsx\tmanual\t5\tmanual-timeouts/t.pdf\tby hand\n' +
        'docx/lost.docx\tx\tdocx\tok\t1\tdocs/lost.pdf\t\n',
    )
    for (const name of ['docs/a.pdf', 'sheets/s.pdf', 'manual-timeouts/t.pdf'])
      writeFileSync(join(office, name), '%PDF')
    // the Word kit set: b was printed there, a was exported
    const word = join(dir, 'word')
    mkdirSync(join(word, 'out'), { recursive: true })
    writeFileSync(
      join(word, 'manifest.tsv'),
      'id\tpath\tpdf\na\tdocx/a.docx\ta.pdf\nb\tdocx/b.docx\tb.pdf\n',
    )
    writeFileSync(
      join(word, 'out/log.tsv'),
      'id\tstatus\tseconds\tpages\tword_version\terror\tmethod\n' +
        'a\tok\t1\t9\t16.0\t\texport\nb\tok\t1\t2\t16.0\t\tprint\n',
    )
    for (const name of ['a.pdf', 'b.pdf']) writeFileSync(join(word, 'out', name), '%PDF')

    const alone = readWordReference(office)
    // only status ok counts: not a failure, not a PDF made by hand, not a PDF that is not there
    assert.equal(alone.size, 2)
    assert.deepEqual(alone.pdfFor('docx/a.docx'), {
      pdf: join(office, 'docs/a.pdf'),
      pages: 4,
      print: false,
    })
    assert.equal(alone.pdfFor('xlsx/s.xlsx')?.pdf, join(office, 'sheets/s.pdf'))
    assert.equal(alone.pdfFor('xlsx/s.xlsx')?.pages, undefined)
    for (const path of ['docx/b.docx', 'xlsx/t.xlsx', 'docx/lost.docx'])
      assert.equal(alone.pdfFor(path), null)

    const both = readWordReference([office, word])
    assert.equal(both.size, 3)
    // the first set wins where it has a PDF; the second fills what the first lacks
    assert.equal(both.pdfFor('docx/a.docx')?.pdf, join(office, 'docs/a.pdf'))
    assert.equal(both.pdfFor('docx/b.docx')?.pdf, join(word, 'out/b.pdf'))
    assert.equal(both.pdfFor('docx/b.docx')?.print, true)
    assert.equal(readWordReference([word, office]).pdfFor('docx/a.docx')?.pages, 9)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
