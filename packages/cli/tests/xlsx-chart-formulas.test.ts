// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, addChart over formulas: a chart over cells whose formulas have
// no stored result (create and sheet apply store none) plots the engine's results.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

async function book(dir: string): Promise<string> {
  const table = join(dir, 'summary.json')
  writeFileSync(
    table,
    JSON.stringify([
      ['item', 'planned', 'actual', 'total'],
      ['Staff', 100, 110, '=B2+C2'],
      ['Goods', 40, 35, '=B3+C3'],
    ]),
  )
  const out = join(dir, 'summary.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
  return out
}

async function apply(path: string, ops: unknown[]) {
  const file = join(path, '..', `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  return run(['sheet', 'apply', path, '--ops', file, '--json'])
}

const chartXml = (path: string) => strFromU8(unzipSync(readFileSync(path))['xl/charts/chart1.xml']!)
const cached = (xml: string) =>
  [...xml.matchAll(/<c:val>[\s\S]*?<\/c:val>/g)].map((m) =>
    [...m[0].matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((v) => Number(v[1])),
  )

describe('addChart over formulas', () => {
  it('addChart plots formulas saved without a result with the engine values', async () => {
    const out = await book(tempDir())
    const added = await apply(out, [{ op: 'addChart', chartType: 'column', dataRange: 'A1:D3' }])
    expect(added.code, added.stdout).toBe(0)
    // three number columns over two rows: a series per row, the formula column's results included
    expect(cached(chartXml(out))).toEqual([
      [100, 110, 210],
      [40, 35, 75],
    ])
  })

  it('addChart over formulas set earlier in the same batch plots their results', async () => {
    const out = await book(tempDir())
    const added = await apply(out, [
      { op: 'setCell', address: 'E1', value: 'gap' },
      { op: 'setFormula', address: 'E2', formula: '=C2-B2' },
      { op: 'setFormula', address: 'E3', formula: '=C3-B3' },
      { op: 'addChart', chartType: 'column', dataRange: 'E1:E3' },
    ])
    expect(added.code, added.stdout).toBe(0)
    expect(cached(chartXml(out))).toEqual([[10, -5]])
  })
})
