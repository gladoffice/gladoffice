// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Format Cells parity: clearConditionalFormats with a range
// deletes the rules touching it, each with all its ranges, and keeps the others.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['sheet', 'apply', file, '--ops', path, '--json'])
}

const rule = (range: string, value: number) => ({
  op: 'addConditionalFormat',
  sheet: 'table',
  range,
  rule: { kind: 'number', operator: 'greaterThan', value, format: { fillColor: '#FFC7CE' } },
})

const sections = async (file: string) =>
  [
    ...(await part(file, 'xl/worksheets/sheet1.xml')).matchAll(
      /<conditionalFormatting sqref="([^"]+)">([\s\S]*?)<\/conditionalFormatting>/g,
    ),
  ].map((m) => `${m[1]} ${/<formula>([^<]*)<\/formula>/.exec(m[2]!)?.[1] ?? ''}`)

it('sheet apply clears only the conditional formats touching a range', async () => {
  const file = await book(tempDir(), [
    ['a', 'b', 'c'],
    [1, 2, 3],
    [4, 5, 6],
  ])
  expect((await apply(file, [rule('A2:A3', 1), rule('C2:C3', 2)])).code).toBe(0)
  expect(await sections(file)).toEqual(['A2:A3 1', 'C2:C3 2'])

  const cleared = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'A3' },
  ])
  expect(cleared.code).toBe(0)
  expect(await sections(file)).toEqual(['C2:C3 2'])

  const edited = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'C2:C3' },
    rule('C2:C3', 5),
  ])
  expect(edited.code).toBe(0)
  expect(await sections(file)).toEqual(['C2:C3 5'])
})

it('sheet apply drops a rule of the same batch that a later ranged clear touches', async () => {
  const file = await book(tempDir(), [
    ['a', 'b'],
    [1, 2],
  ])
  const result = await apply(file, [
    rule('A2', 1),
    rule('B2', 2),
    { op: 'clearConditionalFormats', sheet: 'table', range: 'B1:B9' },
  ])
  expect(result.code).toBe(0)
  expect(await sections(file)).toEqual(['A2 1'])
})

it('sheet apply refuses a ranged clear before duplicateSheet of the same sheet', async () => {
  const file = await book(tempDir(), [
    ['a', 'b'],
    [1, 2],
  ])
  expect((await apply(file, [rule('B2', 1)])).code).toBe(0)
  const mixed = await apply(file, [
    { op: 'clearConditionalFormats', sheet: 'table', range: 'B2' },
    { op: 'duplicateSheet', sheet: 'table' },
  ])
  expect(mixed.code).toBe(1)
  expect(mixed.json().message).toContain('cannot share a batch with content ops')
})
