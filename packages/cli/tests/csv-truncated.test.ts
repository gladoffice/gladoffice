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

it('a CSV a sheet holds whole converts with no csv_truncated warning', async () => {
  const dir = tempDir()
  const csv = join(dir, 'small.csv')
  writeFileSync(csv, 'a,b\n1,2\n')
  const r = await run(['convert', csv, '--to', 'xlsx', '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect(warningsOf(r).some((w) => w.code === 'csv_truncated')).toBe(false)
}, 60_000)
