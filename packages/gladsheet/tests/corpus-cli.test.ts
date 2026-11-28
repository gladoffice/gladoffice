// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readCorpusManifest } from '../../../tools/corpus/office-manifest'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'excel-corpus-'))
  copyFileSync(
    new URL('../../../fixtures/blank/blank.xlsx', import.meta.url),
    join(dir, 'book.xlsx'),
  )
  const row = (path: string, kind: string, confidence: string) =>
    ['', path, '', '', '', '', '', 'tables,,charts', kind, '', confidence].join('\t')
  writeFileSync(
    join(dir, 'MANIFEST.tsv'),
    [
      'header',
      row('other.docx', 'docx', 'high'),
      row('low.xlsx', 'xlsx', 'low'),
      row('book.xlsx', 'xlsx', 'high'),
      row('later.xlsx', 'xlsx', 'high'),
      '',
    ].join('\n'),
  )
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('reads low-confidence rows in manifest order with --all', () => {
  const { files, flag } = readCorpusManifest('xlsx', [dir, '--all', '--limit', '2'])
  expect(files.map((f) => f.path)).toEqual([join(dir, 'low.xlsx'), join(dir, 'book.xlsx')])
  expect(flag('--limit')).toBe('2')
})

it('sweeps the selected workbooks from the manifest and reports their flags', () => {
  const report = join(dir, 'report.json')
  execFileSync('bun', ['tools/excel-corpus.ts', dir, '--limit', '1', '--out', report], {
    cwd: new URL('../', import.meta.url),
  })
  expect(JSON.parse(readFileSync(report, 'utf8'))).toEqual([
    expect.objectContaining({
      path: join(dir, 'book.xlsx'),
      flags: ['tables', 'charts'],
      ok: true,
    }),
  ])
})
