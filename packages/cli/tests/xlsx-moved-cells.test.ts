// SPDX-License-Identifier: Apache-2.0
// What goes with a cell that an op moves, copies or sorts (docs/spec/sheets-agent.md, Editor operations).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, cells, part } from './xlsx-helpers'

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

it('moveRange carries overlapping cells and their references through the batch', async () => {
  const file = await book(tempDir(), [[2, 3]])
  await applied(file, [
    { op: 'setRange', start: 'D1', values: [['=A1+B1']] },
    { op: 'addDefinedName', name: 'Inputs', ref: 'table!$A$1:$B$1' },
  ])
  await applied(file, [
    { op: 'addSheet', name: 'More' },
    { op: 'setRange', sheet: 'More', start: 'A1', values: [['=table!B1']] },
  ])
  const sheet = await applied(file, [
    { op: 'moveRange', source: 'A1:B1', target: 'B1' },
    { op: 'copyRange', source: 'C1', target: 'E1' },
  ])
  expect(sheet.has('A1')).toBe(false)
  expect(sheet.get('D1')?.formula).toBe('B1+C1')
  expect(sheet.get('E1')?.value).toBe(3)
  expect(await part(file, 'xl/worksheets/sheet2.xml')).toMatch(/<f>'?table'?!C1<\/f>/)
  expect(await part(file, 'xl/workbook.xml')).toContain('!$B$1:$C$1')
  const read = await run(['sheet', 'read', file, '--range', 'B1:E1', '--json'])
  expect(read.json().detail.formulas).toEqual({ D1: '=B1+C1' })
  expect(read.json().detail.rows[0].slice(0, 2)).toEqual([2, 3])
})

const dropdown = (range: string, over: string, sheet = 'table') => ({
  op: 'setDataValidation',
  sheet,
  range,
  validation: { kind: 'listRef', range: over },
})
const sheetXml = (file: string, n = 1) => part(file, `xl/worksheets/sheet${n}.xml`)

it('a dropdown from cells reads the same cells in every cell it is on', async () => {
  const file = await book(tempDir(), [['a'], ['b']])
  await applied(file, [{ op: 'addSheet', name: 'Orders' }])
  await applied(file, [dropdown('C1:C9', 'A1:A2'), dropdown('D1:D9', 'table!$A$1:$A$2', 'Orders')])
  expect(await sheetXml(file)).toContain('<formula1>$A$1:$A$2</formula1>')
  expect(await sheetXml(file, 2)).toContain('<xm:f>table!$A$1:$A$2</xm:f>')
})

it('a dropdown follows the rename of the sheet it reads, later in the batch', async () => {
  const file = await book(tempDir(), [['a'], ['b']])
  await applied(file, [{ op: 'addSheet', name: 'Orders' }])
  await applied(file, [
    dropdown('D1:D9', 'table!A1:A2', 'Orders'),
    { op: 'renameSheet', sheet: 'table', name: 'Names' },
  ])
  expect(await sheetXml(file, 2)).toContain('<xm:f>Names!$A$1:$A$2</xm:f>')
})

it('a validation of the batch cut at its first cell still checks each cell by its own', async () => {
  const file = await book(tempDir(), [[1, 2]])
  const set = (range: string, validation: unknown) => ({
    op: 'setDataValidation',
    range,
    validation,
  })
  await applied(file, [set('B2:B4', { kind: 'formula', formula: '=B2>$A$1' }), set('B2', null)])
  const sheet = await sheetXml(file)
  expect(sheet).toContain('sqref="B3:B4"')
  expect(sheet).toMatch(/<formula1>B3(>|&gt;)\$A\$1<\/formula1>/)
})

it('cells with a validation or format of the same batch are not moved without it', async () => {
  const rules = [
    dropdown('A1:A2', 'C1:C2'),
    {
      op: 'addConditionalFormat',
      range: 'A1:A2',
      rule: { kind: 'duplicate', format: { bold: true } },
    },
  ]
  for (const rule of rules)
    for (const op of ['moveRange', 'copyRange']) {
      const file = await book(tempDir(), [['a'], ['b']])
      const r = await apply(file, [rule, { op, source: 'A1:A2', target: 'E1' }])
      expect(r.code).not.toBe(0)
      expect(r.stdout).toContain('send this op in a later batch')
    }
  const file = await book(tempDir(), [['a'], ['b']])
  const down = { op: 'copyRange', source: 'A1', target: 'A2' }
  expect((await apply(file, [rules[0], down])).code).toBe(0)
})

it('a dropdown and a formula rule of the batch follow the cells they read', async () => {
  const file = await book(tempDir(), [['a'], ['b']])
  const rule = { kind: 'formula', formula: '=$A$1="a"', format: { bold: true } }
  await applied(file, [
    dropdown('B1:B4', 'A1:A2'),
    { op: 'addConditionalFormat', range: 'D1:D4', rule },
    { op: 'moveRange', source: 'A1:A2', target: 'F1' },
  ])
  const sheet = await sheetXml(file)
  expect(sheet).toContain('<formula1>$F$1:$F$2</formula1>')
  expect(sheet).toMatch(/<formula>\$F\$1=/)
})

it('a copy on its side is refused when the validation given before covers a part of it', async () => {
  const across = { op: 'copyRange', source: 'A1:A2', target: 'B2', transpose: true }
  for (const [range, refused] of [
    ['A1:C2', false],
    ['A1:B3', true],
  ] as const) {
    const file = await book(tempDir(), [['a'], ['b']])
    const { stdout } = await apply(file, [dropdown(range, 'F1:F2'), across])
    expect(stdout.includes('in a later batch')).toBe(refused)
  }
})

it('cells are not pasted under a validation given to them earlier in the batch', async () => {
  for (const op of ['moveRange', 'copyRange']) {
    const file = await book(tempDir(), [['a', 'b', 'c']])
    const r = await apply(file, [dropdown('C1', 'A1:A2'), { op, source: 'B1', target: 'C1' }])
    expect(r.stdout).toContain('send this op in a later batch')
  }
  // B1, outside the rule, comes along
  const file = await book(tempDir(), [['a', 'b', 'c']])
  const copy = { op: 'copyRange', source: 'B1:B2', target: 'C2' }
  const r = await apply(file, [dropdown('B2:C3', 'A1:A2'), copy])
  expect(r.stdout).toContain('send this op in a later batch')
})

it('the thresholds of a rule of the batch follow the cell they read', async () => {
  const cell = { type: 'formula', value: '=$A$1' }
  const colors = { minColor: '#FF0000', maxColor: '#00FF00' }
  for (const rule of [
    { kind: 'colorScale', ...colors, min: cell },
    { kind: 'dataBar', max: cell },
    { kind: 'iconSet', icons: '3Arrows', thresholds: [cell, { type: 'num', value: 9 }] },
  ]) {
    const given = { op: 'addConditionalFormat', range: 'D1:D5', rule }
    const move = { op: 'moveRange', source: 'A1', target: 'F1' }
    const [one, two] = [await book(tempDir(), [[1]]), await book(tempDir(), [[1]])]
    await applied(one, [given, move])
    // and so do those of the file
    await applied(two, [given])
    await applied(two, [move])
    for (const file of [one, two]) {
      const sheet = await sheetXml(file)
      expect(sheet, rule.kind).toContain('type="formula" val="$F$1"')
      expect(sheet, rule.kind).not.toContain('$A$1')
    }
  }
})

const link = (address: string, name: string) => ({
  op: 'setHyperlink',
  address,
  target: `https://${name}.test/`,
})
const linked = async (file: string) =>
  [...(await sheetXml(file)).matchAll(/<hyperlink [^>]*ref="(\w+)"/g)].map((m) => m[1])

it('a copy clears the link of the cell it covers, also when a later sort moves that cell', async () => {
  const rows = [
    [2, 'b', 'c'],
    [1, 'b', 'c'],
  ]
  const [one, two] = [await book(tempDir(), rows), await book(tempDir(), rows)]
  const ops = [
    { op: 'copyRange', source: 'B1', target: 'C1' },
    { op: 'sortRange', range: 'A1:C2', byColumn: 'A', order: 'asc' },
  ]
  await applied(one, [link('C1', 'c'), ...ops])
  expect(await linked(one)).toEqual([])
  await applied(two, [link('C1', 'c'), link('C2', 'other')])
  await applied(two, ops)
  expect(await linked(two)).toEqual(['C1'])
})

it('a moved link and note go along when the cells are sorted after it', async () => {
  const rows = [
    [2, 'b'],
    [1, 'b'],
  ]
  const file = await book(tempDir(), rows)
  await applied(file, [link('B1', 'b'), { op: 'setNote', address: 'B1', text: 'Mine' }])
  await applied(file, [
    { op: 'moveRange', source: 'B1:B2', target: 'C1' },
    { op: 'sortRange', range: 'A1:C2', byColumn: 'A', order: 'asc' },
  ])
  expect(await linked(file)).toEqual(['C2'])
  expect(await part(file, 'xl/comments1.xml')).toContain('ref="C2"')
})

it('a move within a sheet before a sort leaves the notes and links of other cells alone', async () => {
  const file = await book(tempDir(), [
    [2, 'b', 'c'],
    [1, 'b', 'c'],
  ])
  await applied(file, [link('B1', 'b'), { op: 'setNote', address: 'B1', text: 'Mine' }])
  const zip = unzipSync(readFileSync(file))
  zip[SHEET] = strToU8(strFromU8(zip[SHEET]!).replace('<hyperlink ', '<hyperlink tooltip="Tip" '))
  writeFileSync(file, zipSync(zip))
  await applied(file, [
    { op: 'moveRange', source: 'C1', target: 'D1' },
    { op: 'sortRange', range: 'A1:D2', byColumn: 'A', order: 'asc' },
  ])
  expect(await linked(file)).toEqual(['B2'])
  expect(await sheetXml(file)).toContain('tooltip="Tip"')
  expect(await part(file, 'xl/comments1.xml')).toContain('ref="B2"')
})

it('a note and a link moved to another sheet stay when their old column is deleted after it', async () => {
  const file = await book(tempDir(), [[1, 'b', 'c']])
  await applied(file, [
    { op: 'addSheet', name: 'Two' },
    link('B1', 'b'),
    { op: 'setNote', address: 'B1', text: 'Mine' },
  ])
  await applied(file, [
    { op: 'moveRange', source: 'B1', sheet: 'Two', sourceSheet: 'table', target: 'D1' },
    { op: 'deleteCols', sheet: 'table', column: 'B', count: 1 },
  ])
  expect(await part(file, 'xl/worksheets/sheet2.xml')).toMatch(/<hyperlink [^>]*ref="D1"/)
  expect(await part(file, 'xl/comments1.xml')).toContain('ref="D1"')
})

it('a copied link is the one the cell had before a later sort', async () => {
  const file = await book(tempDir(), [
    [2, 'beta'],
    [1, 'alpha'],
  ])
  await applied(file, [link('B1', 'beta'), link('B2', 'alpha')])
  await applied(file, [
    { op: 'copyRange', source: 'B1', target: 'C1' },
    { op: 'sortRange', range: 'A1:C2', byColumn: 'A', order: 'asc' },
  ])
  const ids = new Map(
    [...(await sheetXml(file)).matchAll(/<hyperlink ref="(\w+)" r:id="(\w+)"/g)].map((m) => [
      m[1],
      m[2],
    ]),
  )
  const rels = await part(file, 'xl/worksheets/_rels/sheet1.xml.rels')
  const target = (cell: string) =>
    [...rels.matchAll(/<Relationship [^>]*>/g)]
      .map(String)
      .find((r) => r.includes(`"${ids.get(cell)}"`))
  expect(target('B2')).toContain('beta.test')
  expect(target('C2')).toContain('beta.test')
})

it('the link of a copied cell goes along when the copy is sorted', async () => {
  const file = await book(tempDir(), [['x'], ['y']])
  await applied(file, [{ op: 'setHyperlink', address: 'A1', target: 'https://a.test/' }])
  await applied(file, [
    { op: 'setRange', start: 'G2', values: [[2], [1]] },
    { op: 'copyRange', source: 'A1', target: 'H2' },
    { op: 'sortRange', range: 'G2:H3', byColumn: 'G', order: 'asc' },
  ])
  const sheet = await sheetXml(file)
  expect([...sheet.matchAll(/<hyperlink [^>]*ref="(\w+)"/g)].map((m) => m[1])).toEqual(['A1', 'H3'])
})

it('moveRange keeps references across sheets', async () => {
  const file = await book(tempDir(), [[2, 3]])
  await applied(file, [
    { op: 'addSheet', name: 'More' },
    { op: 'setRange', start: 'C1', values: [['=A1+B1', '=C1']] },
  ])
  const sheet = await applied(file, [
    { op: 'moveRange', sourceSheet: 'table', source: 'B1:C1', sheet: 'More', target: 'A2' },
  ])
  expect(sheet.get('D1')?.formula).toMatch(/^'?More'?!B2$/)
  const more = await cells(file, 'xl/worksheets/sheet2.xml')
  expect(more.get('B2')?.formula).toMatch(/^'?table'?!A1\+A2$/)
})

async function savedMerges(file: string, sheet = SHEET) {
  return [...(await part(file, sheet)).matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => m[1])
}

it('moveRange carries a saved merge and removes the merges it overwrites', async () => {
  const file = await book(tempDir(), [[2]])
  await applied(file, [
    { op: 'mergeCells', range: 'A1:B1' },
    { op: 'mergeCells', range: 'E5:E6' },
  ])
  await applied(file, [{ op: 'moveRange', source: 'A1:B2', target: 'E5' }])
  expect(await savedMerges(file)).toEqual(['E5:F5'])
})

it.each([
  ['A1:B1', 'E5'],
  ['E5:F5', 'F5'],
])('moveRange refuses to split %s', async (range, target) => {
  const file = await book(tempDir(), [[2]])
  await applied(file, [{ op: 'mergeCells', range }])
  const result = await apply(file, [{ op: 'moveRange', source: 'A1', target }])
  expect(result.code).not.toBe(0)
  expect(result.stdout + result.stderr).toMatch(new RegExp(range + '.*unmerge', 'i'))
  expect(await savedMerges(file)).toEqual([range])
})

it('moveRange carries a merge through overlapping moves in one batch', async () => {
  const file = await book(tempDir(), [[2]])
  await applied(file, [{ op: 'mergeCells', range: 'D1:E1' }])
  await applied(file, [
    { op: 'mergeCells', range: 'A1:B1' },
    { op: 'unmergeCells', range: 'D1:E1' },
    { op: 'moveRange', source: 'A1:B1', target: 'B1' },
    { op: 'moveRange', source: 'B1:C1', target: 'C1' },
  ])
  expect(await savedMerges(file)).toEqual(['C1:D1'])
})

it('moveRange transfers a merge to another sheet', async () => {
  const file = await book(tempDir(), [[2]])
  await applied(file, [
    { op: 'addSheet', name: 'More' },
    { op: 'mergeCells', sheet: 'table', range: 'A1:B1' },
  ])
  await applied(file, [
    { op: 'moveRange', sourceSheet: 'table', source: 'A1:B2', sheet: 'More', target: 'E5' },
  ])
  expect(await savedMerges(file)).toEqual([])
  expect(await savedMerges(file, 'xl/worksheets/sheet2.xml')).toEqual(['E5:F5'])
})

it('sortRange refuses to hide data under a merge but allows a merged header', async () => {
  const file = await book(tempDir(), [
    ['Rank', 'Amounts', null],
    [2, 5, null],
    [1, 3, 9],
  ])
  await applied(file, [
    { op: 'mergeCells', range: 'B1:C1' },
    { op: 'mergeCells', range: 'B2:C2' },
  ])
  const sort = { op: 'sortRange', range: 'A1:C3', byColumn: 'A', order: 'asc', hasHeader: true }
  const before = readFileSync(file)
  const result = await apply(file, [sort])
  expect(result.code).not.toBe(0)
  expect(result.stdout).toContain('B2:C2')
  expect(readFileSync(file)).toEqual(before)
  const sorted = await applied(file, [{ op: 'unmergeCells', range: 'B2:C2' }, sort])
  expect(sorted.get('C2')?.value).toBe(9)
  expect(await savedMerges(file)).toEqual(['B1:C1'])
})

it('sortRange takes each cell of a shared formula with its row', async () => {
  const file = await shared()
  const sheet = await applied(file, [
    { op: 'sortRange', range: 'A1:D4', byColumn: 'B', order: 'desc', hasHeader: true },
  ])
  expect(['A2', 'A3', 'A4'].map((a) => sheet.get(a)?.value)).toEqual(['apple', 'kiwi', 'pear'])
  const read = await run(['sheet', 'read', file, '--range', 'A1:D4', '--json'])
  expect(read.json().detail.formulas).toEqual({ D2: '=B2*C2', D3: '=B3*C3', D4: '=B4*C4' })
})

/** The notes of the file's sheet by cell, and the cells with a link. */
async function notesAndLinks(file: string) {
  const comments = await part(file, 'xl/comments1.xml')
  const notes = [...comments.matchAll(/<comment ref="(\w+)".*?<t(?: [^>]*)?>(.*?)<\/t>/gs)]
  const links = (await part(file, SHEET)).matchAll(/<hyperlink ref="(\w+)"/g)
  return {
    notes: Object.fromEntries(notes.map(([, ref, text]) => [ref, text])),
    links: [...links].map(([, ref]) => ref),
  }
}

const measures = [
  ['measure', 'value'],
  ['work', 5],
  ['female', 0.28],
  ['age', 41],
]
const byName = { op: 'sortRange', range: 'A1:B4', byColumn: 'A', order: 'asc', hasHeader: true }

it('sortRange skips filtered rows and sorts manually hidden rows', async () => {
  const file = await book(tempDir(), [
    ['key', 'group', 'cost', 'double'],
    [4, 2, 5, 0],
    [1, 1, 7, 0],
    [3, 2, 9, 0],
    [2, 2, 1, 0],
  ])
  await applied(file, [
    { op: 'addTable', range: 'A1:D5', name: 'Sales' },
    { op: 'setFormula', address: 'D2', formula: '=C2*2' },
    { op: 'setFormula', address: 'C6', formula: '=SUBTOTAL(109,C2:C5)' },
    { op: 'formatRange', range: 'C2', format: { bold: true } },
    { op: 'setNote', address: 'A2', text: 'sold' },
    { op: 'setHyperlink', address: 'B2', target: 'https://example.com/sales' },
    { op: 'setFilterCriteria', column: 'B', values: ['2'] },
  ])
  await applied(file, [{ op: 'setRowsHidden', row: 5, hidden: true }])
  const sorted = await applied(file, [{ ...byName, range: 'A1:D5' }])
  expect([2, 3, 4, 5].map((r) => sorted.get('A' + r)?.value)).toEqual([2, 1, 3, 4])
  expect(sorted.get('D5')?.formula).toBe('C5*2')
  expect(await notesAndLinks(file)).toEqual({ notes: { A5: 'sold' }, links: ['B5'] })
  const read = await run(['sheet', 'read', file, '--range', 'A1:D6', '--formats', '--json'])
  expect(read.json().detail.formats.C5).toMatchObject({ bold: true })
  expect(read.json().detail.rows[5][2]).toBe(10)
})

it('sortRange takes the formats of the cells along, also those the batch gave before it', async () => {
  const file = await book(tempDir(), measures)
  await applied(file, [
    { op: 'formatRange', range: 'B3', format: { numberFormat: '0.0%' } },
    { op: 'formatRange', range: 'A2', format: { bold: true } },
  ])
  await applied(file, [
    { op: 'formatRange', range: 'A4:B4', format: { italic: true } },
    { op: 'setCell', address: 'B4', value: 42 },
    byName,
    { op: 'insertRows', row: 2, count: 1 },
    { op: 'formatRange', range: 'B5', format: { numberFormat: '0.00' } },
  ])
  const read = await run(['sheet', 'read', file, '--range', 'A3:B5', '--formats', '--json'])
  const { rows, formats: styles } = read.json().detail
  expect(rows).toEqual([
    ['age', 42],
    ['female', 0.28],
    ['work', 5],
  ])
  expect(styles.A3).toMatchObject({ italic: true })
  expect(styles.B3).toMatchObject({ italic: true })
  expect(styles.B4).toMatchObject({ numberFormat: '0.0%' })
  expect(styles.A5).toMatchObject({ bold: true })
  expect(styles.B5).toMatchObject({ numberFormat: '0.00' })
  expect(styles.A4?.bold ?? false).toBe(false)
})

it('sortRange takes notes and links along, and leaves rules where they are', async () => {
  const file = await book(tempDir(), measures)
  await applied(file, [
    { op: 'setNote', address: 'A2', text: 'years of work' },
    { op: 'setNote', address: 'B1', text: 'header' },
    { op: 'setHyperlink', address: 'A4', target: 'https://example.com/age' },
    { op: 'setDataValidation', range: 'B2', validation: { kind: 'list', values: ['1', '2'] } },
  ])
  const rules = async () =>
    /<dataValidation .*?<\/dataValidation>/.exec(await part(file, SHEET))![0]
  const rule = await rules()
  await applied(file, [byName])
  const found = await notesAndLinks(file)
  expect(found.notes).toEqual({ B1: 'header', A4: 'years of work' })
  expect(found.links).toEqual(['A2'])
  expect(await rules()).toBe(rule)
  // those the same batch set before the sort go with their cells too, beside those of the file
  await applied(file, [
    { op: 'setNote', address: 'A2', text: 'in years' },
    { op: 'setHyperlink', address: 'B2', target: 'https://example.com/value' },
    { ...byName, order: 'desc' },
  ])
  const back = await notesAndLinks(file)
  expect(back.notes).toEqual({ B1: 'header', A2: 'years of work', A4: 'in years' })
  expect(back.links.sort()).toEqual(['A4', 'B4'])
})

it.each([
  { op: 'addDefinedName', name: 'Values', ref: 'table!$B$2:$B$4' },
  { op: 'addTable', range: 'A1:B4' },
  { op: 'setFilter', range: 'A1:B4' },
  { op: 'mergeCells', range: 'D1:E1' },
  { op: 'addSheet', name: 'More' },
  { op: 'renameSheet', name: 'Renamed' },
  { op: 'setHyperlink', address: 'A2', target: 'https://example.com/' },
])('sortRange and $op go in one batch', async (op) => {
  const file = await book(tempDir(), measures)
  const sheet = await applied(file, [byName, op])
  expect(['A2', 'A3', 'A4'].map((a) => sheet.get(a)?.value)).toEqual(['age', 'female', 'work'])
})

it('sortRange orders a sheet the same batch made and filled', async () => {
  const file = await book(tempDir(), [['x']])
  const sheet = 'New'
  await applied(file, [
    { op: 'addSheet', name: sheet },
    { op: 'setCell', sheet, address: 'A1', value: 'b' },
    { op: 'setCell', sheet, address: 'A2', value: 'a' },
    { op: 'setCell', sheet, address: 'B2', value: 2 },
    { op: 'sortRange', sheet, range: 'A1:B2', byColumn: 'A', order: 'asc' },
  ])
  const read = await run(['sheet', 'read', file, '--sheet', sheet, '--range', 'A1:B2', '--json'])
  expect(read.json().detail.rows).toEqual([
    ['a', 2],
    ['b', null],
  ])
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

it('sortRange takes an array formula in one cell along as one', async () => {
  const rows = [
    ['b', 3, 0],
    ['a', 1, 0],
  ]
  const total = '<f t="array" ref="C1">SUM(B1:B1*2)</f><v>6</v>'
  const file = await bookWith(rows, { C1: total })
  const sort = { op: 'sortRange', range: 'A1:C2', byColumn: 'A', order: 'asc' }
  const copy = { op: 'copyRange', source: 'C2', target: 'E1' }
  expect((await apply(file, [sort, copy])).code).not.toBe(0)
  await applied(file, [sort])
  expect(await part(file, SHEET)).toContain('<f t="array" ref="C2">SUM(B2:B2*2)</f>')
})

it('an error typed as a value stays an error where it is copied, moved or filled to, a text stays a text', async () => {
  const rows = [
    ['a', 0, '#N/A', 1],
    ['b', 2, 3, 1],
  ]
  const file = await bookWith(rows, { B1: '<v>#N/A</v>' })
  const zip = unzipSync(readFileSync(file))
  const xml = strFromU8(zip[SHEET]!).replace('<c r="B1">', '<c r="B1" t="e">')
  writeFileSync(file, zipSync({ ...zip, [SHEET]: strToU8(xml) }))
  await applied(file, [
    { op: 'copyRange', source: 'A1:C1', target: 'F1' },
    { op: 'copyRange', source: 'B1:C1', target: 'J1', transpose: true },
    { op: 'copyRange', source: 'A1:C2', target: 'L1', filterColumn: 'A', filterValues: ['a'] },
    { op: 'fillRange', source: 'B1', target: 'E1:E2' },
    { op: 'moveRange', source: 'B1:C1', target: 'P1' },
  ])
  const saved = await part(file, SHEET)
  for (const at of ['G1', 'J1', 'M1', 'E2', 'P1'])
    expect(saved).toContain(`<c r="${at}" t="e"><v>#N/A</v></c>`)
  for (const at of ['H1', 'J2', 'N1', 'Q1']) expect(saved).toContain(`<c r="${at}" t="inlineStr">`)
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
  [{ op: 'moveRange', source: 'D3', target: 'D9' }, 'D9', 'B3*C3'],
  [{ op: 'copyRange', source: 'D3', target: 'D9', paste: 'formulas' }, 'D9', 'B9*C9'],
  [{ op: 'copyRange', source: 'D3', target: 'D9' }, 'D9', 'B9*C9'],
  [{ op: 'copyRange', source: 'D3:D4', target: 'E8', transpose: true }, 'F8', 'F6*F7'],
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

const across = { op: 'moveRange', sourceSheet: 'table', sheet: 'More', target: 'A1' }
const web = 'https://example.com/sales'
const rels = 'xl/worksheets/_rels/sheet1.xml.rels'

it('moveRange carries internal and web links across sheets', async () => {
  const file = await book(tempDir(), [['inside', 'web', 'plain']])
  await applied(file, [
    { op: 'addSheet', name: 'More' },
    { op: 'setHyperlink', address: 'A1', target: 'table!A2' },
    { op: 'setHyperlink', address: 'B1', target: web },
    { op: 'setHyperlink', sheet: 'More', address: 'C1', target: web },
  ])
  await applied(file, [{ ...across, source: 'A1:C1' }])
  expect(await part(file, SHEET)).not.toMatch(/<hyperlink\b/)
  const target = await part(file, 'xl/worksheets/sheet2.xml')
  expect(target).toMatch(/<hyperlink ref="A1" location="'?table'?!A2"/)
  expect(target).not.toContain('<hyperlink ref="C1"')
  const id = /<hyperlink ref="B1" r:id="([^"]+)"/.exec(target)?.[1]
  expect(id).toBeTruthy()
  expect(await part(file, rels.replace('sheet1', 'sheet2'))).toMatch(
    new RegExp(`Id="${id}"[^>]+Target="${web}"`),
  )
})

it('moveRange replaces notes within and across sheets', async () => {
  const file = await book(tempDir(), [['one', 'two']])
  await applied(file, [
    { op: 'addSheet', name: 'More' },
    { op: 'setNote', address: 'A1', text: 'take me' },
    { op: 'setNote', address: 'B1', text: 'old' },
    { op: 'setNote', address: 'C1', text: 'keep' },
    { op: 'setNote', sheet: 'More', address: 'A1', text: 'replace' },
  ])
  await applied(file, [{ op: 'moveRange', source: 'A1', target: 'B1' }])
  expect((await notesAndLinks(file)).notes).toEqual({ B1: 'take me', C1: 'keep' })
  await applied(file, [{ ...across, source: 'B1' }])
  expect((await notesAndLinks(file)).notes).toEqual({ C1: 'keep' })
  const target = await part(file, 'xl/comments2.xml')
  expect(target).toMatch(/<comment ref="A1"[^]*take me/)
  expect(target).not.toContain('replace')
})

it('copyRange Paste All replaces and clears links', async () => {
  const file = await book(tempDir(), [['inside', 'plain', 'old', 'old']])
  await applied(file, [
    { op: 'setHyperlink', address: 'A1', target: 'table!A2' },
    ...['C1', 'D1'].map((address) => ({ op: 'setHyperlink', address, target: web })),
  ])
  await applied(file, [{ op: 'copyRange', source: 'A1:B1', target: 'C1', paste: 'all' }])
  const sheet = await part(file, SHEET)
  expect(sheet).toContain('<hyperlink ref="C1" location="table!A2"')
  expect(sheet).not.toContain('<hyperlink ref="D1"')
  expect(await part(file, rels)).not.toContain(web)
})

it('setNote refuses a discussion without writing', async () => {
  const file = await book(tempDir(), [['one']])
  await applied(file, [
    { op: 'addSheet', name: 'More' },
    { op: 'setNote', address: 'A1', text: 'Discussion' },
  ])
  const zip = unzipSync(readFileSync(file))
  const threads = 'xl/threadedComments/threadedComment1.xml'
  zip['xl/comments1.xml'] = strToU8(
    strFromU8(zip['xl/comments1.xml']!).replace('GladOffice', 'tc={root}'),
  )
  zip[rels] = strToU8(
    strFromU8(zip[rels]!).replace(
      '</Relationships>',
      '<Relationship Id="rId9" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/threadedComment1.xml"/></Relationships>',
    ),
  )
  zip[threads] = strToU8(
    '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="A1" id="{root}"><text>Discussion</text></threadedComment><threadedComment ref="A1" parentId="{root}" id="{reply}"><text>A reply</text></threadedComment></ThreadedComments>',
  )
  writeFileSync(file, zipSync(zip))
  const before = readFileSync(file)
  for (const op of [
    { op: 'setNote', address: 'A1', text: 'Follow up' },
    { ...across, source: 'A1' },
  ]) {
    const result = await apply(file, [op])
    expect(result.code).not.toBe(0)
    expect(result.stdout).toMatch(/threaded comment|discussion/i)
    expect(readFileSync(file)).toEqual(before)
  }
  await applied(file, [{ op: 'moveRange', source: 'A1', target: 'B2' }])
  expect((await part(file, threads)).match(/ref="B2"/g)).toHaveLength(2)
})

it('moveRange finds links and notes that rows inserted before it in the batch shifted', async () => {
  const file = await book(tempDir(), [['web'], ['plain']])
  await applied(file, [
    { op: 'addSheet', name: 'More' },
    { op: 'setHyperlink', address: 'A1', target: web },
    { op: 'setNote', address: 'A1', text: 'take me' },
  ])
  await applied(file, [
    { op: 'insertRows', row: 1, count: 2 },
    { ...across, source: 'A3' },
  ])
  expect(await part(file, SHEET)).not.toMatch(/<hyperlink\b/)
  expect(await part(file, 'xl/worksheets/sheet2.xml')).toMatch(/<hyperlink ref="A1" r:id=/)
  const zip = unzipSync(readFileSync(file))
  const comments = Object.keys(zip).filter((path) => /^xl\/comments\d+\.xml$/.test(path))
  expect(comments.map((path) => strFromU8(zip[path]!))).toEqual([
    expect.stringMatching(/<comment ref="A1"[^]*take me/),
  ])
  expect(strFromU8(zip[rels.replace('sheet1', 'sheet2')]!)).toContain(comments[0]!.slice(3))
})

async function ruledBook(extra = '') {
  const file = await book(tempDir(), [
    [15, 2, 20],
    [3, 4, 5],
  ])
  await applied(file, [{ op: 'addSheet', name: 'More' }])
  const zip = unzipSync(readFileSync(file))
  const rules =
    '<conditionalFormatting sqref="B1:B2"><cfRule type="expression" priority="1" stopIfTrue="1"><formula>C1&gt;0</formula></cfRule></conditionalFormatting><dataValidations count="1"><dataValidation type="whole" sqref="A1:A2"><formula1>C1</formula1><formula2>$C$1</formula2></dataValidation></dataValidations>'
  zip[SHEET] = strToU8(
    strFromU8(zip[SHEET]!).replace('</sheetData>', '</sheetData>' + extra + rules),
  )
  writeFileSync(file, zipSync(zip))
  return file
}

it('a cut across sheets splits rules and carries their references back', async () => {
  const file = await ruledBook()
  const move = {
    op: 'moveRange',
    sourceSheet: 'table',
    sheet: 'More',
    source: 'A1:C1',
    target: 'B1',
  }
  await applied(file, [move])
  const dest = await part(file, 'xl/worksheets/sheet2.xml')
  expect(dest).toContain('<formula2>$D$1</formula2>')
  expect(dest.match(/<cfRule\b/g)).toHaveLength(1)
  expect(dest.match(/<dataValidation\b/g)).toHaveLength(1)
  expect(dest).toContain('sqref="C1"')
  expect(dest).toContain('<formula>D1&gt;0</formula>')
  expect(dest).toContain('stopIfTrue="1"')
  await applied(file, [
    { op: 'insertRows', sheet: 'More', row: 1, count: 1 },
    { op: 'insertCols', sheet: 'More', column: 'A', count: 1 },
  ])
  expect(await part(file, 'xl/worksheets/sheet2.xml')).toContain('<formula2>$E$2</formula2>')
  await applied(file, [
    { op: 'deleteRows', sheet: 'More', row: 1, count: 1 },
    { op: 'deleteCols', sheet: 'More', column: 'A', count: 1 },
  ])
  await applied(file, [
    { ...move, sourceSheet: 'More', sheet: 'table', source: 'B1:D1', target: 'A1' },
  ])
  const back = await part(file, SHEET)
  expect(back).toContain('<formula>C1&gt;0</formula>')
  expect(back).toContain('<formula2>$C$1</formula2>')
})

it('copy keeps one scale and trims the other rule', async () => {
  const scale =
    '<conditionalFormatting sqref="D1:D5"><cfRule type="colorScale" priority="2"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFF0000"/><color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting>'
  const file = await ruledBook(scale)
  const copy = { op: 'copyRange', source: 'D1', target: 'D3', paste: 'all' }
  await applied(file, [copy])
  expect(await part(file, SHEET)).toContain(scale)
  await applied(file, [{ ...copy, target: 'B1' }])
  const xml = await part(file, SHEET)
  expect(xml.match(/type="colorScale"/g)).toHaveLength(1)
  expect(xml).toContain('sqref="D1:D5 B1"')
  expect(xml).toContain('sqref="B2"')
  expect(xml).toContain('<formula>C2&gt;0</formula>')
  await applied(file, [{ ...copy, source: 'D1:D2', target: 'F2', transpose: true }])
  expect(await part(file, SHEET)).toContain('sqref="D1:D5 B1 F2:G2"')
})

it('Paste All replaces rules and shifts relative bounds', async () => {
  const file = await ruledBook()
  const copy = {
    op: 'copyRange',
    sourceSheet: 'table',
    sheet: 'More',
    source: 'A2:B2',
    target: 'G2',
    paste: 'all',
  }
  await applied(file, [copy])
  const dest = await part(file, 'xl/worksheets/sheet2.xml')
  expect(dest).toContain('<formula1>I2</formula1><formula2>$C$1</formula2>')
  expect(dest).toContain('<formula>I2&gt;0</formula>')
  await applied(file, [{ ...copy, source: 'D1:E1' }])
  expect(await part(file, 'xl/worksheets/sheet2.xml')).not.toContain('I2')
})

it('carries list validation and extended icon sets across sheets', async () => {
  const file = await ruledBook()
  const zip = unzipSync(readFileSync(file))
  const extra =
    '<extLst><ext uri="{78C0D931-6437-407D-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings><x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="iconSet" priority="2" id="{22222222-2222-2222-2222-222222222222}"><x14:iconSet iconSet="3Stars"><x14:cfvo type="percent"><xm:f>0</xm:f></x14:cfvo></x14:iconSet></x14:cfRule><xm:sqref>C1:C2</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:dataValidations xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" count="1"><x14:dataValidation type="list"><x14:formula1><xm:f>More!$G$1:$G$3</xm:f></x14:formula1><xm:sqref>C1:C2</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>'
  zip[SHEET] = strToU8(strFromU8(zip[SHEET]!).replace('</worksheet>', () => extra + '</worksheet>'))
  writeFileSync(file, zipSync(zip))
  await applied(file, [
    { op: 'moveRange', sourceSheet: 'table', sheet: 'More', source: 'A1:C2', target: 'B2' },
  ])
  const dest = await part(file, 'xl/worksheets/sheet2.xml')
  expect(dest.match(/<xm:sqref>D2:D3/g)).toHaveLength(2)
  expect(dest).toContain('More!$G$1:$G$3')
  expect(dest).toContain('3Stars')
})

it('a cut keeps validation bounds on the source and refuses a plain format across sheets', async () => {
  const file = await ruledBook()
  const move = {
    op: 'moveRange',
    sheet: 'More',
    sourceSheet: 'table',
    source: 'A1:A2',
    target: 'D1',
  }
  await applied(file, [move])
  const dest = await part(file, 'xl/worksheets/sheet2.xml')
  expect(dest).toMatch(/<xm:f>'?table'?!C1<\/xm:f>/)
  expect(dest).toMatch(/<xm:f>'?table'?!\$C\$1<\/xm:f>/)
  const before = readFileSync(file)
  const result = await apply(file, [{ ...move, source: 'B1:B2' }])
  expect(result.code).not.toBe(0)
  expect(result.stdout).toContain('conditional format')
  expect(readFileSync(file)).toEqual(before)
})

it.each(['formulas', 'values'])('Paste %s keeps destination rules', async (paste) => {
  const file = await ruledBook()
  await applied(file, [{ op: 'copyRange', source: 'D1:E1', target: 'A1', paste }])
  const xml = await part(file, SHEET)
  expect(xml).toContain('sqref="A1:A2"')
  expect(xml).toContain('sqref="B1:B2"')
})

it('a cut replaces only covered rules and keeps both halves of a data bar behind surviving formats', async () => {
  const file = await ruledBook()
  const zip = unzipSync(readFileSync(file))
  const id = '{00000000-0000-0000-0000-0000000000A1}'
  const bar =
    '<conditionalFormatting sqref="A1:A2"><cfRule type="dataBar" priority="2"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar>' +
    `<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:id>${id}</x14:id></ext></extLst></cfRule></conditionalFormatting>`
  const ext = `<extLst><ext uri="{78C0D931-6437-407D-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings><x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" id="${id}"><x14:dataBar gradient="0"><x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>A1:A2</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>`
  zip[SHEET] = strToU8(
    strFromU8(zip[SHEET]!)
      .replace('<dataValidations', bar + '<dataValidations')
      .replace('</worksheet>', ext + '</worksheet>'),
  )
  const more = 'xl/worksheets/sheet2.xml'
  const old =
    '<conditionalFormatting sqref="C2:C4"><cfRule type="expression" priority="1"><formula>E2</formula></cfRule></conditionalFormatting><dataValidations count="1"><dataValidation type="whole" sqref="B2:B4"><formula1>7</formula1></dataValidation></dataValidations>'
  zip[more] = strToU8(strFromU8(zip[more]!).replace('</worksheet>', old + '</worksheet>'))
  writeFileSync(file, zipSync(zip))
  await applied(file, [
    { op: 'moveRange', sourceSheet: 'table', sheet: 'More', source: 'A1:C2', target: 'B2' },
  ])
  const dest = await part(file, more)
  expect(dest).toContain('sqref="C4"')
  expect(dest).toContain('<formula>E4</formula>')
  expect(dest).toContain('sqref="B4"')
  expect(dest).toContain('priority="2" stopIfTrue="1"')
  expect(dest).toContain('type="dataBar" priority="3"')
  expect(dest).toContain(`<x14:id>${id}</x14:id>`)
  expect(dest).toContain(`<x14:cfRule type="dataBar" id="${id}">`)
  expect(dest).toContain('<xm:sqref>B2:B3</xm:sqref>')
})

it('Paste All replaces and clears cell formats', async () => {
  const file = await book(tempDir(), [
    [1, 2],
    [3, 2],
  ])
  await applied(file, [
    { op: 'formatRange', range: 'A1', format: { bold: true, numberFormat: '0.0%' } },
    { op: 'formatRange', range: 'A2:B2', format: { italic: true, numberFormat: '0.00' } },
  ])
  await applied(file, [{ op: 'copyRange', source: 'A1:B1', target: 'A2' }])
  const read = await run(['sheet', 'read', file, '--range', 'A1:B2', '--formats', '--json'])
  const { formats, rows } = read.json().detail
  expect(rows[1]).toEqual([1, 2])
  expect(formats.A2).toEqual(formats.A1)
  expect(formats.B2).toEqual(formats.B1)
})

it('Paste All takes along the formats the batch gave its source before', async () => {
  const file = await book(tempDir(), [
    [1, 2],
    [3, 2],
  ])
  const given = { bold: true, numberFormat: '0.0%' }
  await applied(file, [
    { op: 'formatRange', range: 'A2:B2', format: { italic: true } },
    { op: 'formatRange', range: 'A1', format: given },
    { op: 'copyRange', source: 'A1:B1', target: 'A2' },
    { op: 'copyRange', source: 'A1:B1', target: 'D5', transpose: true },
    { op: 'formatRange', range: 'A1', format: { fontColor: '#FF0000' } },
    { op: 'formatRange', range: 'D5', format: { bold: false } },
    { op: 'insertRows', row: 1, count: 1 },
  ])
  const read = await run(['sheet', 'read', file, '--range', 'A1:E7', '--formats', '--json'])
  expect(read.json().detail.formats).toEqual({
    A2: { ...given, fontColor: '#FF0000' },
    A3: given,
    D6: { numberFormat: '0.0%' },
  })
})

it('transpose turns validation and conditional formulas', async () => {
  const file = await ruledBook()
  await applied(file, [{ op: 'copyRange', source: 'A2:B2', target: 'F1', transpose: true }])
  const xml = await part(file, SHEET)
  expect.soft(xml).toContain('sqref="F1"><formula1>F3</formula1><formula2>$C$1</formula2>')
  expect(xml).toContain(
    '<conditionalFormatting sqref="F2"><cfRule type="expression" priority="1" stopIfTrue="1"><formula>F3&gt;0</formula>',
  )
})
