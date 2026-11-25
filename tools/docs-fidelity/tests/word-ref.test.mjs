// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readWordReference } from '../word-ref.mjs'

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
