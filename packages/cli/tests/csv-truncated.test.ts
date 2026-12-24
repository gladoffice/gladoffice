// SPDX-License-Identifier: Apache-2.0
// docs/spec/conversions.md, CSV to a workbook in the CLI: what a sheet cannot hold is left out
// with a warning, never silently.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const warningsOf = (r: Awaited<ReturnType<typeof run>>) =>
  (r.json().warnings ?? []) as { code: string; message: string }[]

it('columns past XFD are left out with a csv_truncated warning', async () => {
  const dir = tempDir()
  const csv = join(dir, 'wide.csv')
  writeFileSync(csv, `${Array.from({ length: 16_385 }, (_, i) => `c${i}`).join(',')}\n`)
  const r = await run(['convert', csv, '--to', 'xlsx', '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const truncated = warningsOf(r).filter((w) => w.code === 'csv_truncated')
  expect(truncated).toHaveLength(1)
  expect(truncated[0]!.message).toContain('columns past XFD')
  const sheet = strFromU8(
    unzipSync(readFileSync(join(dir, 'wide.xlsx')))['xl/worksheets/sheet1.xml']!,
  )
  expect(sheet).toContain('r="XFD1"')
  expect(sheet).not.toMatch(/r="[A-Z]{4}1"/)
}, 120_000)

it('rows past row 1,048,576 are left out with a csv_truncated warning', async () => {
  const dir = tempDir()
  const csv = join(dir, 'long.csv')
  writeFileSync(csv, '1\n'.repeat(1_048_579))
  const r = await run(['convert', csv, '--to', 'xlsx', '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const truncated = warningsOf(r).filter((w) => w.code === 'csv_truncated')
  expect(truncated).toHaveLength(1)
  expect(truncated[0]!.message).toContain('3 row(s) past row 1,048,576')
}, 300_000)

it('a field over 32,767 characters is cut with a cell_text_cut warning, by convert and create', async () => {
  const dir = tempDir()
  const csv = join(dir, 'text.csv')
  writeFileSync(csv, `n,${'x'.repeat(32_767)}\n1,${'y'.repeat(40_000)}\n`)
  const created = join(dir, 'created.xlsx')
  for (const [args, out] of [
    [['convert', csv, '--to', 'xlsx'], join(dir, 'text.xlsx')],
    [['create', '--type', 'xlsx', '--from', csv, '--out', created], created],
  ] as const) {
    const r = await run([...args, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(warningsOf(r).filter((w) => w.code === 'cell_text_cut')).toHaveLength(1)
    const parts = Object.entries(unzipSync(readFileSync(out)))
    const xml = parts.map(([name, data]) => (/\.xml$/.test(name) ? strFromU8(data) : '')).join('')
    const longest = (letter: string) => xml.match(new RegExp(`${letter}{100,}`, 'g'))?.[0]?.length
    expect([longest('x'), longest('y')]).toEqual([32_767, 32_767])
  }
}, 120_000)

it('sheet read of a CSV warns invalid_bytes and csv_truncated, once each', async () => {
  const csv = join(tempDir(), 'wide.csv')
  // a formula without a result opens the file a second time, to calculate it
  const wide = `=1+2${','.repeat(16_384)}x\n`
  writeFileSync(csv, Buffer.concat([Buffer.from(`\ufeff${wide}`), Buffer.from([0xff, 0x0a])]))
  const r = await run(['sheet', 'read', csv, '--range', 'A1:B2', '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect(warningsOf(r).map((w) => w.code)).toEqual(['invalid_bytes', 'csv_truncated'])
}, 60_000)

it('bytes that are no text give an invalid_bytes warning, by convert and create', async () => {
  const dir = tempDir()
  const csv = join(dir, 'bytes.csv')
  writeFileSync(csv, Buffer.concat([Buffer.from('\ufeffa,b\n1,'), Buffer.from([0xff, 0x0a])]))
  const created = join(dir, 'created.xlsx')
  for (const args of [
    ['convert', csv, '--to', 'xlsx'],
    ['create', '--type', 'xlsx', '--from', csv, '--out', created],
  ]) {
    const r = await run([...args, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(warningsOf(r)).toMatchObject([
      { code: 'invalid_bytes', message: expect.stringContaining('not UTF-8 text') },
    ])
  }
}, 60_000)

it('a CSV a sheet holds whole converts with no csv_truncated warning', async () => {
  const dir = tempDir()
  const csv = join(dir, 'small.csv')
  writeFileSync(csv, 'a,b\n1,2\n')
  const r = await run(['convert', csv, '--to', 'xlsx', '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect(warningsOf(r).filter((w) => /csv_truncated|cell_text_cut/.test(w.code))).toEqual([])
}, 60_000)
