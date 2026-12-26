// SPDX-License-Identifier: Apache-2.0
// What goes with a cell that an op moves, copies or sorts (docs/spec/sheets-agent.md, Editor operations).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, cells } from './xlsx-helpers'

const SHEET = 'xl/worksheets/sheet1.xml'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['sheet', 'apply', file, '--ops', path, '--json'])
}

async function applied(file: string, ops: unknown[]) {
  const r = await apply(file, ops)
  expect(r.code, r.stdout).toBe(0)
  return cells(file, SHEET)
}

/** The book with the content of some cells written as `xml` says. */
async function bookWith(rows: unknown[][], xml: Record<string, string>): Promise<string> {
  const file = await book(tempDir(), rows)
  const zip = unzipSync(readFileSync(file))
  let sheet = strFromU8(zip[SHEET]!)
  for (const [address, body] of Object.entries(xml)) {
    const cell = new RegExp(`<c r="${address}"[^>]*>.*?</c>`)
    expect(sheet).toMatch(cell)
    const text = /<v>[a-z]/.test(body) ? ' t="str"' : ''
    sheet = sheet.replace(cell, () => `<c r="${address}"${text}>${body}</c>`)
  }
  zip[SHEET] = strToU8(sheet)
  writeFileSync(file, zipSync(zip))
  return file
}

/** Three rows whose totals are one shared formula, as Excel writes a filled column. */
const shared = () =>
  bookWith(
    [
      ['item', 'units', 'price', 'total'],
      ['pear', 3, 2, 0],
      ['apple', 5, 7, 0],
      ['kiwi', 4, 1, 0],
    ],
    {
      D2: '<f t="shared" ref="D2:D4" si="0">B2*C2</f><v>6</v>',
      D3: '<f t="shared" si="0"/><v>35</v>',
      D4: '<f t="shared" si="0"/><v>4</v>',
    },
  )

it('sortRange takes each cell of a shared formula with its row', async () => {
  const file = await shared()
  const sheet = await applied(file, [
    { op: 'sortRange', range: 'A1:D4', byColumn: 'B', order: 'desc', hasHeader: true },
  ])
  expect(['A2', 'A3', 'A4'].map((a) => sheet.get(a)?.value)).toEqual(['apple', 'kiwi', 'pear'])
  const read = await run(['sheet', 'read', file, '--range', 'A1:D4', '--json'])
  expect(read.json().detail.formulas).toEqual({ D2: '=B2*C2', D3: '=B3*C3', D4: '=B4*C4' })
})

it.each([
  { op: 'sortRange', range: 'A2:D4', byColumn: 'A', order: 'asc' },
  { op: 'moveRange', source: 'D3', target: 'F1' },
  { op: 'copyRange', source: 'A3:D3', target: 'F1' },
  { op: 'fillRange', source: 'D3', target: 'D5:D6' },
  { op: 'removeDuplicates', range: 'A2:D4' },
])('$op is refused over the results of an array formula or a data table', async (op) => {
  const rows = [
    ['a', 1, 4, 0],
    ['c', 2, 5, 0],
    ['b', 3, 6, 0],
    ['d', 4, 7, 0],
  ]
  for (const f of [
    '<f t="array" ref="D2:D4">B2:B4*C2:C4</f>',
    '<f t="dataTable" ref="D2:D4" dt2D="0" dtr="0" r1="B1"/>',
  ]) {
    const file = await bookWith(rows, { D2: `${f}<v>10</v>`, D3: '<v>18</v>', D4: '<v>28</v>' })
    const before = readFileSync(file)
    const refused = await apply(file, [op])
    expect(refused.code).not.toBe(0)
    expect(refused.stdout + refused.stderr).toMatch(/array formula.*D2|D2 is an array formula/)
    expect(readFileSync(file).equals(before)).toBe(true)
  }
})

it('an array formula in one cell cannot be copied as an ordinary one, a spilling one can', async () => {
  const rows = [
    [3, 1],
    [1, 2],
  ]
  const one = await bookWith(rows, { B1: '<f t="array" ref="B1">SUM(A1:A2*A1:A2)</f><v>10</v>' })
  const copy = { op: 'copyRange', source: 'B1', target: 'D1' }
  expect((await apply(one, [copy])).code).not.toBe(0)
  const spill = '<f t="array" ref="B1:B2">_xlfn._xlws.SORT(A1:A2)</f><v>1</v>'
  const many = await bookWith(rows, { B1: spill, B2: '<v>3</v>' })
  await applied(many, [copy])
  const read = await run(['sheet', 'read', many, '--range', 'D1', '--json'])
  expect(read.json().detail.formulas.D1).toContain('SORT(C1:C2)')
})

it.each([
  [{ op: 'moveRange', source: 'D3', target: 'D9' }, 'D9', 'B9*C9'],
  [{ op: 'copyRange', source: 'D3', target: 'D9', paste: 'formulas' }, 'D9', 'B9*C9'],
  [{ op: 'copyRange', source: 'D3', target: 'D9' }, 'D9', 'B9*C9'],
  [{ op: 'copyRange', source: 'D3:D4', target: 'E8', transpose: true }, 'F8', 'D8*E8'],
  [{ op: 'fillRange', source: 'D3', target: 'D5:D6' }, 'D6', 'B6*C6'],
  [{ op: 'mergeCells', range: 'E2:E3' }, 'D4', undefined],
])('%o reads the formula of a shared cell', async (op, address, formula) => {
  const file = await shared()
  const sheet = await applied(file, [op])
  expect(sheet.get(address)?.formula).toBe(formula)
  // the cells the op leaves alone still have theirs
  const read = await run(['sheet', 'read', file, '--range', 'A1:D4', '--json'])
  expect(read.json().detail.formulas).toMatchObject({ D2: '=B2*C2', D4: '=B4*C4' })
})

it('convertToValues finds the cells of a shared formula, findReplace leaves them', async () => {
  const read = async (file: string) =>
    (await run(['sheet', 'read', file, '--range', 'A1:D4', '--json'])).json().detail.formulas
  const file = await shared()
  const sheet = await applied(file, [{ op: 'convertToValues', range: 'D3:D3' }])
  expect(sheet.get('D3')).toEqual({ value: 35 })
  expect(await read(file)).toEqual({ D2: '=B2*C2', D4: '=B4*C4' })
  const rows = [
    ['a', 'b'],
    ['a', 'b'],
  ]
  const text = await bookWith(rows, {
    B1: '<f t="shared" ref="B1:B2" si="0">A1&amp;"x"</f><v>ax</v>',
    B2: '<f t="shared" si="0"/><v>ax</v>',
  })
  await applied(text, [{ op: 'findReplace', range: 'A1:B2', find: 'a', replace: 'c' }])
  expect(await read(text)).toEqual({ B1: '=A1&"x"', B2: '=A2&"x"' })
})

it('rows, columns, names and copies of sheets keep a shared formula', async () => {
  const file = await shared()
  await applied(file, [
    { op: 'insertRows', row: 3, count: 1 },
    { op: 'insertCols', column: 'A', count: 1 },
    { op: 'renameSheet', name: 'Stock' },
  ])
  await applied(file, [{ op: 'duplicateSheet', sheet: 'Stock', name: 'Copy' }])
  await applied(file, [{ op: 'deleteRows', sheet: 'Copy', row: 2, count: 1 }])
  const read = async (sheet: string) =>
    (await run(['sheet', 'read', file, '--sheet', sheet, '--range', 'A1:E5', '--json'])).json()
      .detail.formulas
  expect(await read('Stock')).toEqual({ E2: '=C2*D2', E4: '=C4*D4', E5: '=C5*D5' })
  expect(await read('Copy')).toEqual({ E3: '=C3*D3', E4: '=C4*D4' })
})
