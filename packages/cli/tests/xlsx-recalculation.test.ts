// SPDX-License-Identifier: Apache-2.0
import { chmodSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, cells } from './xlsx-helpers'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  const result = await run(['sheet', 'apply', file, '--ops', path, '--json'])
  expect(result.code, result.stdout).toBe(0)
  return { ...result.json().detail, warnings: result.json().warnings }
}

it('sheet apply recalculates existing and cross-sheet dependent formula caches', async () => {
  const dir = tempDir()
  const input = join(dir, 'input.json')
  const file = join(dir, 'book.xlsx')
  writeFileSync(
    input,
    JSON.stringify({
      sheets: [
        {
          name: 'Sales',
          rows: [
            ['item', 'qty'],
            ['Apple', 3],
            ['Pear', 5],
            ['Total', '=SUM(B2:B3)'],
          ],
        },
        { name: 'Summary', rows: [['=Sales!B4*2', '=A1+1']] },
      ],
    }),
  )
  expect((await run(['create', '--type', 'xlsx', '--from', input, '--out', file])).code).toBe(0)
  const detail = await apply(file, [{ op: 'set_cell', sheet: 'Sales', address: 'B2', value: 10 }])
  expect(detail).toMatchObject({ formulas: 0, cached_values: true })
  // Inspect stored <v> directly: a reader's on-demand recalc could conceal stale caches.
  expect((await cells(file, 'xl/worksheets/sheet1.xml')).get('B4')).toEqual({
    formula: 'SUM(B2:B3)',
    value: 15,
  })
  const summary = await cells(file, 'xl/worksheets/sheet2.xml')
  expect(summary.get('A1')).toEqual({ formula: 'Sales!B4*2', value: 30 })
  expect(summary.get('B1')).toEqual({ formula: 'A1+1', value: 31 })
})

it('sheet apply refreshes formula caches after row shifts and sheet renames', async () => {
  const file = await book(tempDir(), [
    ['input', 'twice'],
    [2, '=A2*2'],
  ])
  const detail = await apply(file, [
    { op: 'insert_rows', sheet: 'table', row: 1, count: 1 },
    { op: 'rename_sheet', sheet: 'table', name: 'Data' },
    { op: 'set_cell', sheet: 'Data', address: 'A3', value: 10 },
  ])
  expect(detail.cached_values).toBe(true)
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('B3')).toEqual({ formula: 'A3*2', value: 20 })
  expect(grid.get('B2')).toEqual({ value: 'twice' })
})

it('sheet apply keeps a literal replacement and recalculates its dependents', async () => {
  const file = await book(tempDir(), [[2, '=A1*2', '=B1+1']])
  await apply(file, [{ op: 'set_cell', sheet: 'table', address: 'B1', value: 10 }])
  const grid = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(grid.get('B1')).toEqual({ value: 10 })
  expect(grid.get('C1')).toEqual({ formula: 'B1+1', value: 11 })
})

it('sheet apply clears stale caches for unsupported dependent formulas', async () => {
  const file = await book(tempDir(), [[2, '=GLADOFFICE_UNKNOWN(A1)']])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  zip.file(
    name,
    (await zip.file(name)!.async('string')).replace(
      /(<c r="B1"[^>]*>)([\s\S]*?)(<\/c>)/,
      (_all, start, body, end) => `${start}${body.replace(/<v>[\s\S]*?<\/v>/, '')}<v>999</v>${end}`,
    ),
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  expect((await cells(file, name)).get('B1')?.value).toBe(999)
  const detail = await apply(file, [{ op: 'set_cell', sheet: 'table', address: 'A1', value: 3 }])
  expect(detail.cached_values).toBe(false)
  expect(detail.warnings[0].message).toContain('table!B1')
  expect((await cells(file, name)).get('B1')).toEqual({
    formula: 'GLADOFFICE_UNKNOWN(A1)',
    value: null,
  })
})

it('sheet apply refreshes the caches of shared formula followers', async () => {
  const file = await book(tempDir(), [
    [1, '=A1*2'],
    [2, '=A2*2'],
    [3, '=A3*2'],
  ])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  const bodies: Record<string, string> = {
    B1: '<f t="shared" ref="B1:B3" si="0">A1*2</f><v>2</v>',
    B2: '<f t="shared" si="0"/><v>4</v>',
    B3: '<f t="shared" si="0"/><v>6</v>',
  }
  let xml = await zip.file(name)!.async('string')
  for (const [cell, body] of Object.entries(bodies)) {
    xml = xml.replace(
      new RegExp(`(<c r="${cell}"[^>]*>)[\\s\\S]*?(</c>)`),
      (_all, start, end) => `${start}${body}${end}`,
    )
  }
  zip.file(name, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const detail = await apply(file, [{ op: 'set_cell', sheet: 'table', address: 'A2', value: 10 }])
  expect(detail.cached_values).toBe(true)
  const grid = await cells(file, name)
  expect(grid.get('B1')?.value).toBe(2)
  expect(grid.get('B2')?.value).toBe(20)
  expect(grid.get('B3')?.value).toBe(6)
})

it('sheet apply keeps caches of unsupported formulas that do not depend on the edits', async () => {
  // B1 is independent; D1 depends on the edit through C1
  const file = await book(tempDir(), [
    [2, '=GLADOFFICE_UNKNOWN(5)', '=A1*2', '=GLADOFFICE_UNKNOWN(C1)'],
  ])
  const zip = await JSZip.loadAsync(readFileSync(file))
  const name = 'xl/worksheets/sheet1.xml'
  let xml = await zip.file(name)!.async('string')
  for (const cell of ['B1', 'D1']) {
    xml = xml.replace(
      new RegExp(`(<c r="${cell}"[^>]*>)([\\s\\S]*?)(</c>)`),
      (_all, start, body, end) => `${start}${body.replace(/<v>[\s\S]*?<\/v>/, '')}<v>999</v>${end}`,
    )
  }
  zip.file(name, xml)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const detail = await apply(file, [{ op: 'set_cell', sheet: 'table', address: 'A1', value: 3 }])
  const grid = await cells(file, name)
  expect(grid.get('B1')).toEqual({ formula: 'GLADOFFICE_UNKNOWN(5)', value: 999 })
  expect(grid.get('C1')).toEqual({ formula: 'A1*2', value: 6 })
  expect(grid.get('D1')).toEqual({ formula: 'GLADOFFICE_UNKNOWN(C1)', value: null })
  expect(detail.cached_values).toBe(false)
  const warning = detail.warnings.map((w: { message: string }) => w.message).join('\n')
  expect(warning).toContain('table!D1')
  expect(warning).not.toContain('table!B1')
})

it.skipIf(process.platform === 'win32')("sheet apply keeps the workbook's file mode", async () => {
  const file = await book(tempDir(), [[2, '=A1*2']])
  chmodSync(file, 0o600)
  await apply(file, [{ op: 'set_cell', sheet: 'table', address: 'A1', value: 3 }])
  expect(statSync(file).mode & 0o777).toBe(0o600)
})

it('sheet apply reports cached values when only independent unsupported formulas remain', async () => {
  const file = await book(tempDir(), [[2, '=GLADOFFICE_UNKNOWN(5)', 7]])
  const detail = await apply(file, [{ op: 'set_cell', sheet: 'table', address: 'C1', value: 8 }])
  expect(detail.cached_values).toBe(true)
  expect(detail.warnings ?? []).toEqual([])
})

for (const scenario of [
  {
    name: 'sheet apply clears coordinate-dependent unsupported caches after inserting rows',
    rows: [[1, '=SUMPRODUCT(ROW(A1:A3))'], [2], [3]],
    cell: 'B1',
    moved: 'B2',
    formula: 'SUMPRODUCT(ROW(A2:A4))',
    op: { op: 'insert_rows', sheet: 'table', row: 1, count: 1 },
  },
  {
    name: 'sheet apply clears coordinate-dependent unsupported caches after inserting columns',
    rows: [[1, 2, 3], ['=SUMPRODUCT(COLUMN(A1:C1))']],
    cell: 'A2',
    moved: 'B2',
    formula: 'SUMPRODUCT(COLUMN(B1:D1))',
    op: { op: 'insert_cols', sheet: 'table', column: 'A', count: 1 },
  },
]) {
  it(scenario.name, async () => {
    const file = await book(tempDir(), scenario.rows)
    const zip = await JSZip.loadAsync(readFileSync(file))
    const part = 'xl/worksheets/sheet1.xml'
    const xml = await zip.file(part)!.async('string')
    zip.file(
      part,
      xml.replace(
        new RegExp(`(<c r="${scenario.cell}"[^>]*>)([\\s\\S]*?)(</c>)`),
        (_all, start, body, end) => `${start}${body.replace(/<v>[\s\S]*?<\/v>/, '')}<v>6</v>${end}`,
      ),
    )
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    expect((await cells(file, part)).get(scenario.cell)?.value).toBe(6)

    const detail = await apply(file, [scenario.op])
    expect((await cells(file, part)).get(scenario.moved)).toEqual({
      formula: scenario.formula,
      value: null,
    })
    expect(detail.cached_values).toBe(false)
    expect(detail.warnings[0].message).toContain(`table!${scenario.moved}`)
  })
}
