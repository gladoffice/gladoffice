// SPDX-License-Identifier: Apache-2.0
// `sheet apply --cells` (docs/spec/agent-editors.md, Dry runs)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book } from './xlsx-helpers'

const jsonFile = (name: string, content: unknown) => {
  const path = join(tempDir(), name)
  writeFileSync(path, JSON.stringify(content))
  return path
}

it('a dry run of cells writes nothing and still checks them', async () => {
  const file = await book(tempDir(), [[1]])
  const before = readFileSync(file)
  const cells = jsonFile('cells.json', [{ cell: 'A1', value: 2 }])
  const out = join(tempDir(), 'new', 'copy.xlsx')
  for (const extra of [[], ['--out', out]]) {
    const r = await run(['sheet', 'apply', file, '--cells', cells, '--dry-run', ...extra, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json()).toMatchObject({
      summary: 'dry run: 1 cells validated, nothing written',
      detail: { dry_run: true, cells: 1 },
    })
    expect(r.json().output_path).toBeUndefined()
  }
  expect(readFileSync(file).equals(before)).toBe(true)
  expect(existsSync(join(out, '..'))).toBe(false)
  const wrong = jsonFile('wrong.json', [{ cell: 'A1', value: 2, sheet: 'Nope' }])
  expect(
    (await run(['sheet', 'apply', file, '--cells', wrong, '--dry-run', '--json'])).code,
  ).not.toBe(0)
})

it('cells and ops together are refused, not half applied', async () => {
  const file = await book(tempDir(), [[1]])
  const cells = jsonFile('cells.json', [{ cell: 'A1', value: 2 }])
  const ops = jsonFile('ops.json', [{ op: 'setCell', sheet: 'table', address: 'A2', value: 3 }])
  const r = await run(['sheet', 'apply', file, '--cells', cells, '--ops', ops, '--json'])
  expect(r.code).not.toBe(0)
  expect(r.stdout).toContain('exactly one of')
})

it('a value that is an object is refused, not written as [object Object]', async () => {
  const file = await book(tempDir(), [[1]])
  const cells = jsonFile('cells.json', [{ cell: 'A1', value: { date: '2027-01-15' } }])
  const r = await run(['sheet', 'apply', file, '--cells', cells, '--json'])
  expect(r.code).not.toBe(0)
  expect(r.stdout).toContain('value must be text, a number')
})
