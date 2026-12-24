// SPDX-License-Identifier: Apache-2.0
// One MCP server process runs every command: sortRange takes the computer's region in each of
// them (docs/spec/editors/spreadsheet.md, Region formats).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { ensureDom } from '../src/dom'
import { run, tempDir } from './helpers'

afterEach(() => vi.unstubAllGlobals())

it("sortRange keeps the computer's order after a conversion's region and after a DOM", async () => {
  vi.stubGlobal('navigator', { languages: ['sv-SE'], userAgent: 'Node.js' })
  const dir = tempDir()
  const path = (name: string) => join(dir, name)
  writeFileSync(path('t.json'), JSON.stringify([['Zebra'], ['Öberg'], ['Adam']]))
  const op = { op: 'sortRange', range: 'A1:A3', byColumn: 'A', order: 'asc' }
  writeFileSync(path('ops.json'), JSON.stringify([op]))
  const book = path('t.xlsx')
  await run(['create', '--type', 'xlsx', '--from', path('t.json'), '--out', book])
  const sorted = async (out: string) => {
    const r = await run(['sheet', 'apply', book, '--ops', path('ops.json'), '--out', path(out)])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    return (await run(['sheet', 'read', path(out), '--json'])).json().detail.rows.flat()
  }
  const swedish = ['Adam', 'Zebra', 'Öberg']
  expect(await sorted('1.xlsx')).toEqual(swedish)
  const csv = ['convert', book, '--to', 'csv', '--region', 'DE', '--out', path('t.csv')]
  expect((await run(csv)).code).toBe(0)
  expect(await sorted('2.xlsx')).toEqual(swedish)
  await ensureDom()
  expect(await sorted('3.xlsx')).toEqual(swedish)
})
