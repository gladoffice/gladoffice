// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOOLS } from '../src/mcp/tools'
import { run, tempDir } from './helpers'

function file(content: string | Buffer, name = 'notes.md'): string {
  const path = join(tempDir(), name)
  writeFileSync(path, content)
  return path
}

async function apply(path: string, ops: unknown[], extra: string[] = []) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['text', 'apply', path, '--ops', opsFile, ...extra, '--json'])
}

describe('gladoffice text', () => {
  it('reads numbered lines with the file conventions', async () => {
    const path = file('one\r\ntwo\r\nthree\r\n')
    const r = await run(['text', 'read', path, '--range', '2-3', '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({
      lines: 3,
      eol: 'crlf',
      bom: false,
      finalNewline: true,
      range: [2, 3],
      content: [
        { line: 2, text: 'two' },
        { line: 3, text: 'three' },
      ],
    })
    const human = await run(['text', 'read', path])
    expect(human.stdout).toContain('2│two')
    const capped = await run(['text', 'read', path, '--max-lines', '1', '--json'])
    expect(capped.json().detail.truncated).toBe(true)
    expect((await run(['text', 'read', path, '--range', '9', '--json'])).json().code).toBe(
      'out_of_range',
    )
    const binary = file(Buffer.from([0x50, 0x4b, 0x00, 0x01]), 'x.bin')
    expect((await run(['text', 'read', binary, '--json'])).json().code).toBe('unsupported')
  })

  it('refuses an empty --out= and leaves the input as it was', async () => {
    const path = file('one\n', 'notes.txt')
    const r = await apply(path, [{ op: 'replaceText', find: 'one', replace: 'two' }], ['--out='])
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('missing --out <path>')
    expect(readFileSync(path, 'utf8')).toBe('one\n')
  })

  it('refuses a file that is not UTF-8 and leaves its bytes alone', async () => {
    // "café" in Windows-1252: a lenient decoder would write U+FFFD back in place
    const bytes = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])
    const path = file(bytes, 'menu.txt')
    const read = await run(['text', 'read', path, '--json'])
    expect(read.code).not.toBe(0)
    expect(read.json()).toMatchObject({ code: 'unsupported' })
    expect(read.stdout).toContain('not UTF-8')
    const r = await apply(path, [{ op: 'replaceText', find: 'caf', replace: 'CAF' }])
    expect(r.code).not.toBe(0)
    expect(r.json().code).toBe('unsupported')
    expect(readFileSync(path)).toEqual(bytes)
    // one broken byte in a UTF-8 file, its BOM included, is refused as well
    const broken = Buffer.from([0xef, 0xbb, 0xbf, 0x63, 0x61, 0x66, 0xc3, 0xa9, 0xe9, 0x0a])
    const log = file(broken, 'server.log')
    expect((await apply(log, [{ op: 'replaceText', find: 'caf', replace: 'CAF' }])).code).not.toBe(
      0,
    )
    expect(readFileSync(log)).toEqual(broken)
  })

  it('replaces line ranges, inserts and replaces exact text, keeping CRLF and the BOM', async () => {
    const path = file('﻿a\r\nb\r\nc\r\n')
    const r = await apply(path, [
      { op: 'replaceLines', from: 2, to: 2, text: 'B1\nB2' },
      { op: 'insert', line: 1, text: 'top' },
      { op: 'insert', line: 6, text: 'end\n' },
      { op: 'replaceText', find: 'c', replace: 'C' },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('﻿top\r\na\r\nB1\r\nB2\r\nC\r\nend\r\n')

    const del = await apply(path, [{ op: 'replaceLines', from: 1, to: 2, text: '' }])
    expect(del.code).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('﻿B1\r\nB2\r\nC\r\nend\r\n')
  })

  it("keeps each line's own terminator in a file with mixed line endings", async () => {
    const path = file('a\r\nb\nc\r\nd\ne\r\nf\r\n')
    const r = await apply(path, [
      { op: 'replaceLines', from: 2, to: 2, text: 'B' },
      { op: 'insert', line: 5, text: 'new' },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('a\r\nB\r\nc\r\nd\nnew\r\ne\r\nf\r\n')
  })

  it('text apply keeps untouched terminators after a long deletion and another edit', async () => {
    const path = file(
      `HEAD\n${Array.from({ length: 65 }, (_, i) => `delete ${i}\n`).join('')}KEEP\r\nLAST\n`,
    )
    const result = await apply(path, [
      { op: 'replaceLines', from: 2, to: 66, text: '' },
      { op: 'replaceText', find: 'LAST', replace: 'last' },
    ])
    expect(result.code, result.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('HEAD\nKEEP\r\nlast\n')
  })

  it("text apply keeps the surviving repeated line's own terminator", async () => {
    const path = file('HEAD\nrepeat\nrepeat\r\nLAST\n')
    const result = await apply(path, [
      { op: 'replaceLines', from: 2, to: 2, text: '' },
      { op: 'replaceText', find: 'LAST', replace: 'last' },
    ])
    expect(result.code, result.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('HEAD\nrepeat\r\nlast\n')
  })

  it('text apply keeps unchanged diff context terminators after a long deletion', async () => {
    const removed = Array.from({ length: 65 }, (_, i) => `delete ${i}`)
    const path = file(`HEAD\n${removed.join('\n')}\nKEEP\r\nLAST\n`)
    const result = await apply(path, [
      {
        op: 'applyDiff',
        diff: [
          '@@ -1,68 +1,3 @@',
          ' HEAD',
          ...removed.map((line) => `-${line}`),
          ' KEEP',
          '-LAST',
          '+last',
        ].join('\n'),
      },
    ])
    expect(result.code, result.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('HEAD\nKEEP\r\nlast\n')
  })

  it('applies a unified diff, also when the hunk moved', async () => {
    const path = file('x\ny\nalpha\nbeta\ngamma\n')
    const diff = [
      '--- a/notes.md',
      '+++ b/notes.md',
      '@@ -1,3 +1,3 @@',
      ' alpha',
      '-beta',
      '+BETA',
      ' gamma',
      '@@ -3,0 +4,1 @@',
      '+delta',
      '',
    ].join('\n')
    const r = await apply(path, [{ op: 'applyDiff', diff }])
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('x\ny\nalpha\nBETA\ngamma\ndelta\n')

    const stale = await apply(path, [{ op: 'applyDiff', diff: '@@ -1,1 +1,1 @@\n-nope\n+yes\n' }])
    expect(stale.json()).toMatchObject({ code: 'target_not_found' })
  })

  it('is atomic and explains rejected ops', async () => {
    const path = file('same\nsame\n')
    const twice = await apply(path, [
      { op: 'insert', line: 1, text: 'new' },
      { op: 'replaceText', find: 'same', replace: 'x' },
    ])
    expect(twice.code).toBe(1)
    expect(twice.json().detail.failures[0]).toMatchObject({ index: 1, op: 'replaceText' })
    expect(readFileSync(path, 'utf8')).toBe('same\nsame\n')
    const all = await apply(path, [{ op: 'replaceText', find: 'same', replace: 'x', all: true }])
    expect(all.code).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('x\nx\n')

    const range = await apply(path, [{ op: 'replaceLines', from: 1, to: 9, text: '' }])
    expect(range.json()).toMatchObject({ code: 'out_of_range' })
    const unknown = await apply(path, [{ op: 'insrt', line: 1, text: '' }])
    expect(unknown.json().detail.failures[0].did_you_mean).toBe('insert')
    const out = join(tempDir(), 'copy.md')
    expect((await apply(path, [{ op: 'insert', line: 1, text: 'h' }], ['--out', out])).code).toBe(0)
    expect(readFileSync(out, 'utf8')).toBe('h\nx\nx\n')
    expect(readFileSync(path, 'utf8')).toBe('x\nx\n')
  })

  it('replaceText with regex replaces matches with their groups, line by line', async () => {
    const path = file('let a = 1\r\nlet b = 2\r\nconst c = 3\r\n')
    const r = await apply(path, [
      {
        op: 'replaceText',
        find: '^let (?<name>\\w+) = (\\d)$',
        replace: 'var $<name> = $2$2',
        regex: true,
        all: true,
      },
      { op: 'replaceText', find: 'c = \\d', replace: '[$&] $$', regex: true },
    ])
    expect(r.code, r.stdout).toBe(0)
    // the file keeps its CRLF
    expect(readFileSync(path, 'utf8')).toBe('var a = 11\r\nvar b = 22\r\nconst [c = 3] $\r\n')
    const twice = await apply(path, [
      { op: 'replaceText', find: 'var', replace: 'let', regex: true },
    ])
    expect(twice.json().detail.failures[0]).toMatchObject({
      op: 'replaceText',
      code: 'op_rejected',
    })
    const bad = await apply(path, [{ op: 'replaceText', find: '(', replace: '', regex: true }])
    expect(bad.json().detail.failures[0].message).toMatch(/not a regular expression/)
    // without regex, the pattern is plain text
    const plain = await apply(path, [{ op: 'replaceText', find: '[c = 3]', replace: 'c' }])
    expect(plain.code, plain.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('var a = 11\r\nvar b = 22\r\nconst c $\r\n')
  })

  it('text read counts the whole file, whatever the range', async () => {
    const path = file('One two. Three?\r\n\r\n中文\r\n')
    const r = await run(['text', 'read', path, '--range', '1', '--json'])
    expect(r.json().detail).toMatchObject({
      lines: 3,
      counts: {
        words: 5,
        characters: 20,
        charactersNoSpaces: 15,
        sentences: 3,
        paragraphs: 2,
        readingSeconds: 1,
      },
    })
    const long = await run(['text', 'read', file('word '.repeat(200_001)), '--json'])
    expect(long.json().detail).not.toHaveProperty('counts')
  })

  it('changeCase, sortLines and the cleaning of lines change all lines or a range', async () => {
    const path = file('TITLE of the book\nitem 10\nitem 2\n')
    const r = await apply(path, [
      { op: 'changeCase', case: 'title', to: 1 },
      { op: 'sortLines', from: 2 },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('TITLE of the Book\nitem 2\nitem 10\n')
    expect(r.json().detail.records).toEqual([
      { op: 'changeCase', lines: 3, changed: 1 },
      { op: 'sortLines', lines: 3, changed: 2 },
    ])
    const turkish = file('istanbul')
    await apply(turkish, [{ op: 'changeCase', case: 'upper', language: 'tr' }])
    expect(readFileSync(turkish, 'utf8')).toBe('İSTANBUL')
    const messy = file('  b\na \n\nb\nb\n\n')
    const clean = await apply(messy, [
      { op: 'trimLines' },
      { op: 'removeDuplicateLines' },
      { op: 'removeEmptyLines' },
      { op: 'sortLines', descending: true },
    ])
    expect(readFileSync(messy, 'utf8')).toBe('b\na\n')
    expect(clean.json().detail.records.map((x: { changed: number }) => x.changed)).toEqual([
      2, 2, 2, 0,
    ])
    const nothing = file('\n \n')
    await apply(nothing, [{ op: 'removeEmptyLines' }])
    expect(readFileSync(nothing, 'utf8')).toBe('')
  })

  it('the line ops keep the terminators of the lines they keep', async () => {
    const path = file('b\r\n\nb\na\r\nc\r\n')
    await apply(path, [{ op: 'removeDuplicateLines' }, { op: 'removeEmptyLines' }])
    expect(readFileSync(path, 'utf8')).toBe('b\r\na\r\nc\r\n')
    // a progress line with lone carriage returns stays one line
    const log = file('z 1%\rz 2%\na\n')
    await apply(log, [{ op: 'sortLines' }])
    expect(readFileSync(log, 'utf8')).toBe('a\nz 1%\rz 2%\n')
  })

  it('the line ops say the lines and the final newline that the file then has', async () => {
    for (const [before, op, after] of [
      ['\nalpha', { op: 'sortLines', descending: true }, '\nalpha'],
      ['alpha\n\nbeta', { op: 'sortLines', descending: true }, '\nbeta\nalpha'],
      ['\n5', { op: 'sortLines' }, '\n5'],
      ['b\na\n\n', { op: 'sortLines' }, '\na\nb\n'],
      ['a\n  ', { op: 'trimLines' }, 'a\n'],
      ['b\na', { op: 'sortLines' }, 'a\nb'],
    ] as const) {
      const path = file(before)
      const r = await apply(path, [op])
      expect(readFileSync(path, 'utf8'), JSON.stringify(before)).toBe(after)
      const now = (await run(['text', 'read', path, '--json'])).json().detail
      expect(r.json().detail.records[0].lines, JSON.stringify(before)).toBe(now.lines)
    }
  })

  it('the line ops refuse a wrong range, case and language', async () => {
    const path = file('a\nb\n')
    const failure = async (op: object) => (await apply(path, [op])).json().detail.failures[0]
    expect(await failure({ op: 'sortLines', from: 2, to: 9 })).toMatchObject({
      code: 'out_of_range',
    })
    expect((await failure({ op: 'trimLines', from: 2, to: 1 })).message).toMatch(/before from/)
    expect((await failure({ op: 'changeCase', case: 'camel' })).message).toMatch(/upper/)
    expect((await failure({ op: 'sortLines', language: 'not a tag' })).message).toMatch(
      /not a language tag/,
    )
    expect(readFileSync(path, 'utf8')).toBe('a\nb\n')
  })

  it('has a guide and MCP tools', async () => {
    const guide = (await run(['guide', 'text', '--json'])).json().detail
    expect(guide.ops.map((o: { op: string }) => o.op)).toEqual([
      'replaceLines',
      'insert',
      'replaceText',
      'applyDiff',
      'changeCase',
      'sortLines',
      'removeDuplicateLines',
      'removeEmptyLines',
      'trimLines',
    ])
    expect(TOOLS.map((t) => t.name)).toEqual(
      expect.arrayContaining(['text_read', 'text_apply', 'text_diff']),
    )
  })

  it('text diff prints a unified diff from --from to the file', async () => {
    const older = file('one\ntwo\n', 'old.txt')
    const path = file('one\r\nTWO\r\nthree\r\n', 'new.txt')
    const r = await run(['text', 'diff', path, '--from', older, '--json'])
    expect(r.code, r.stdout).toBe(0)
    const { diff, changed } = r.json().detail
    expect(changed).toBe(true)
    expect(diff).toBe('--- old.txt\n+++ new.txt\n@@ -1,2 +1,3 @@\n one\n-two\n+TWO\n+three\n')
    const human = await run(['text', 'diff', path, '--from', older])
    expect(human.stdout).toContain('+three')
    const blank = file('one\ntwo\n\n', 'blank.txt')
    const added = await run(['text', 'diff', blank, '--from', older, '--json'])
    expect(added.json().detail.diff).toContain('+\n')
    const same = await run(['text', 'diff', path, '--from', path, '--json'])
    expect(same.json().detail).toMatchObject({ changed: false, diff: '' })
    const missing = await run(['text', 'diff', path, '--json'])
    expect(missing.json().code).toBe('missing_argument')
  })
})

it('reads and converts legacy CSV without rewriting its encoding', async () => {
  for (const bytes of [
    Buffer.from('city,count\nAgaña,1\nRéunion,2\nLaâyoune,3', 'latin1'),
    Buffer.from('\ufeffcity,count\nAgaña,1', 'utf16le'),
  ]) {
    const path = file(bytes, 'names.csv')
    const out = join(tempDir(), 'names.json')
    expect((await run(['convert', path, '--to', 'json', '--out', out])).code).toBe(0)
    expect(readFileSync(out, 'utf8')).toContain('Agaña')
    expect((await run(['text', 'read', path])).stdout).toContain('Agaña')
    expect((await run(['text', 'diff', path, '--from', file('old')])).stdout).toContain('Agaña')
    expect((await apply(path, [{ op: 'insert', line: 1, text: 'new' }])).json().code).toBe(
      'unsupported',
    )
    expect(readFileSync(path)).toEqual(bytes)
  }
})
