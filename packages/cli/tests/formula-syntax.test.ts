// SPDX-License-Identifier: Apache-2.0
// Formulas no spreadsheet parses are refused; written formulas that evaluate to an error are
// reported (docs/spec/ai.md, Outside agents: CLI and MCP).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formulaSyntaxError } from '../src/formats/formula-syntax'
import { makeWorkbook, run, tempDir } from './helpers'

describe('formula syntax', () => {
  it('finds only the mistakes no spreadsheet parses', () => {
    expect(formulaSyntaxError('=SUM(B2:B3')).toBe('1 "(" not closed')
    expect(formulaSyntaxError('=A1)')).toBe('a ")" has no "(" before it')
    expect(formulaSyntaxError('=')).toBe('nothing follows "="')
    expect(formulaSyntaxError('=A1+')).toBe('it ends with an operator')
    expect(formulaSyntaxError('=[@Cost]*2')).toContain('has no table before it')
    expect(formulaSyntaxError("=Items[@Cost]*2+[1]Sheet1!A1+'[Book 2.xlsx]A'!A1")).toBeUndefined()
    expect(formulaSyntaxError('="abc')).toBe('a text in double quotes is not closed')
    for (const ok of [
      '=SUM(B2:B3)',
      '=IF(A1="(",1,2)',
      "='My (sheet)'!A1*2",
      '=SUMM(A1:A2)',
      '=Table1[[#This Row],[Price]]',
      '=A1%',
      '={1,2;3,4}',
      '=SUM({1;2},A1)&";"',
      "='a;b'!A1",
      '=SUM(Table1[a;b])',
    ])
      expect(formulaSyntaxError(ok), ok).toBeUndefined()
  })

  it('refuses a ";" between arguments, which a file never holds, with the way to write it', async () => {
    for (const bad of ['=SUM(C2;C5)', '=IF(A1;{1;2};3)', '=IF(A1=";";1,2)'])
      expect(formulaSyntaxError(bad), bad).toMatch(/";" between arguments.*with ","/)
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const before = readFileSync(book)
    const ops = join(dir, 'ops.json')
    for (const op of [
      { op: 'setFormula', address: 'C2', formula: '=SUM(B2;B3)' },
      { op: 'setCell', address: 'C2', value: '=SUM(B2;B3)' },
      { op: 'addDefinedName', name: 'Both', ref: 'SUM(Sales!B2;Sales!B3)' },
      {
        op: 'setDataValidation',
        range: 'B2:B3',
        validation: { kind: 'formula', formula: '=AND(B2>1;B2<5)' },
      },
      ...[
        { kind: 'formula', formula: '=AND(B2>1;B2<5)', format: { bold: true } },
        { kind: 'dataBar', max: { type: 'formula', value: '=MAX(B2;B3)' } },
        {
          kind: 'iconSet',
          icons: '3Arrows',
          thresholds: [
            { type: 'percent', value: 33 },
            { type: 'formula', value: '=MAX(B2;B3)' },
          ],
        },
      ].map((rule) => ({ op: 'addConditionalFormat', range: 'B2:B3', rule })),
    ]) {
      writeFileSync(ops, JSON.stringify([op]))
      const r = (await run(['sheet', 'apply', book, '--ops', ops, '--json'])).json()
      expect(r, op.op).toMatchObject({ status: 'error', code: 'op_rejected' })
      expect(r.message).toContain('";" between arguments')
    }
    expect(readFileSync(book).equals(before)).toBe(true)
  })

  it('refuses an unparseable formula and writes nothing, in ops, cells and new workbooks', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const before = readFileSync(book)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setFormula', address: 'C2', formula: '=SUM(A2:B2' }]))
    const r = (await run(['sheet', 'apply', book, '--ops', ops, '--json'])).json()
    expect(r).toMatchObject({ status: 'error', code: 'op_rejected' })
    expect(r.message).toContain('formula "=SUM(A2:B2" cannot be parsed: 1 "(" not closed')
    const cells = join(dir, 'cells.json')
    writeFileSync(cells, JSON.stringify([{ cell: 'C3', value: '=A3*(B3+1' }]))
    const c = (await run(['sheet', 'apply', book, '--cells', cells, '--json'])).json()
    expect(c).toMatchObject({ status: 'error', code: 'invalid_argument' })
    expect(c.message).toContain('cells[0]: formula "=A3*(B3+1" cannot be parsed')
    expect(readFileSync(book).equals(before)).toBe(true)
    // literal text stays possible
    writeFileSync(cells, JSON.stringify([{ cell: 'C3', value: '=(', type: 'text' }]))
    expect((await run(['sheet', 'apply', book, '--cells', cells, '--json'])).json().status).toBe(
      'ok',
    )
    const data = join(dir, 'data.json')
    writeFileSync(
      data,
      JSON.stringify([
        ['a', 'b'],
        [1, '=SUM(A2'],
      ]),
    )
    const created = (
      await run([
        'create',
        '--type',
        'xlsx',
        '--from',
        data,
        '--out',
        join(dir, 'n.xlsx'),
        '--json',
      ])
    ).json()
    expect(created.message).toContain('formula "=SUM(A2" cannot be parsed')
  })

  it('warns when a written formula evaluates to #DIV/0!', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const cells = join(dir, 'cells.json')
    writeFileSync(cells, JSON.stringify([{ cell: 'G2', value: '=1/0' }]))
    const r = (await run(['sheet', 'apply', book, '--cells', cells, '--json'])).json()
    expect(r.status).toBe('ok')
    const warning = (r.warnings ?? []).find((w: { code: string }) => w.code === 'formula_error')
    expect(warning?.message).toMatch(/evaluate to an error \(.*G2 #DIV\/0!\)/)
  })
})
