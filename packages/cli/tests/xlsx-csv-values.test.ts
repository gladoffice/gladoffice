// SPDX-License-Identifier: Apache-2.0
// Workbook to CSV values in the CLI (docs/spec/conversions.md, Workbook to CSV values): a CSV
// carries each cell's value unless --formatted asks for the shown text, and the sheets a
// one-sheet file leaves out are named.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

/** Money (82,000 EUR, a date shown as 31 Jan 2027, a formula) and a second sheet. */
async function budget(dir: string): Promise<string> {
  const table = join(dir, 'budget.json')
  writeFileSync(
    table,
    JSON.stringify({
      sheets: [
        {
          name: 'Money',
          rows: [
            ['item', 'amount', 'when', 'half'],
            ['Cafe', 82000, 46418, '=B2/2'],
          ],
        },
        { name: 'Notes', rows: [['note'], ['hello']] },
      ],
    }),
  )
  const out = join(dir, 'budget.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
  const ops = join(dir, 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'formatRange', sheet: 'Money', range: 'B2', format: { numberFormat: '#,##0 "EUR"' } },
      { op: 'formatRange', sheet: 'Money', range: 'C2', format: { numberFormat: 'd mmm yyyy' } },
      { op: 'formatRange', sheet: 'Money', range: 'D2', format: { numberFormat: '#,##0.00' } },
    ]),
  )
  const applied = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
  expect(applied.code, applied.stdout).toBe(0)
  return out
}

describe('workbook to CSV values', () => {
  it('convert xlsx→csv writes raw numbers and ISO dates, and --formatted the shown text', async () => {
    const dir = tempDir()
    const book = await budget(dir)
    const raw = join(dir, 'raw.csv')
    const r = await run([
      'convert',
      book,
      '--to',
      'csv',
      '--sheet',
      'Money',
      '--out',
      raw,
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(raw, 'utf8').slice(1)).toBe(
      'item,amount,when,half\r\nCafe,82000,2027-01-31,41000\r\n',
    )
    const shown = join(dir, 'shown.csv')
    const f = await run([
      'convert',
      book,
      '--to',
      'csv',
      '--sheet',
      'Money',
      '--formatted',
      '--out',
      shown,
      '--json',
    ])
    expect(f.code, f.stdout).toBe(0)
    expect(readFileSync(shown, 'utf8').slice(1)).toBe(
      'item,amount,when,half\r\nCafe,"82,000 EUR",31 Jan 2027,"41,000.00"\r\n',
    )
    // JSON writes the date as the CSV does (conversions.md, 6)
    const json = join(dir, 'raw.json')
    const j = await run(['convert', book, '--to', 'json', '--sheet', 'Money', '--out', json])
    expect(j.code, j.stdout).toBe(0)
    expect(JSON.parse(readFileSync(json, 'utf8'))).toEqual([
      { item: 'Cafe', amount: 82000, when: '2027-01-31', half: 41000 },
    ])
  })

  it('convert xlsx→csv names the sheets it left out', async () => {
    const dir = tempDir()
    const book = await budget(dir)
    const r = await run(['convert', book, '--to', 'csv', '--out', join(dir, 'a.csv'), '--json'])
    expect(r.code, r.stdout).toBe(0)
    const warning = (r.json().warnings as { code: string; message: string }[]).find(
      (w) => w.code === 'other_sheets_not_exported',
    )
    expect(warning?.message).toContain('Notes')
    const one = await run([
      'convert',
      book,
      '--to',
      'csv',
      '--sheet',
      'Notes',
      '--out',
      join(dir, 'b.csv'),
      '--json',
    ])
    expect(one.json().warnings ?? []).toEqual([])
  })
})
