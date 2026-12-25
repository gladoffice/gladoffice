// SPDX-License-Identifier: Apache-2.0
// What a save does by our own functions where upstream's file only calls them
// (gateway/xlsx-gateway.ts): seen in the saved parts, so a call that a merge loses fails here.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  applyPlanToXlsx,
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
  readBasicWorkbook,
  type SheetFormulaValues,
} from '../src/gateway/xlsx-gateway'
import { lazyEntrySource } from '../src/glad/basic-workbook'
import { cell, changed, MARKED, partsOf, planOf, saved } from './deleted-content-kit'

const SHEET = 'xl/worksheets/sheet1.xml'
const RELS = 'xl/_rels/workbook.xml.rels'
const TYPES = '[Content_Types].xml'
const withCells = (cells: string) =>
  changed(MARKED, (parts) => {
    const rows = `<sheetData><row r="1">${cells}</row></sheetData>`
    parts.set(
      SHEET,
      parts.get(SHEET)!.replace(/<sheetData>[\s\S]*<\/sheetData>/, () => rows),
    )
  })

describe('the results of formulas', () => {
  const saveResults = async (book: Buffer, cells: SheetFormulaValues['cells']) => {
    const args: Parameters<typeof planCellEditsToXlsx> = [await createBufferEntrySource(book), []]
    args[20] = [{ sheetName: 'Main', cells }]
    // Array.from fills the places left out, which then take their defaults
    const plan = await planCellEditsToXlsx(...(Array.from(args) as typeof args))
    return (await partsOf((await assembleWithJsZip(book, plan)).buffer)).get(SHEET)!
  }

  it('leave a data table as the file has it and write one type on a cell', async () => {
    const table = `<c r="A1"><f t="dataTable" ref="A1:A1" dt2D="1" r1="C1" r2="D1"/><v>4</v></c>`
    const book = await withCells(`${table}<c r="B1" t='str'><f>C1</f><v>a</v></c>`)
    const xml = await saveResults(book, [
      { row: 0, column: 0, value: 9 },
      { row: 0, column: 1, value: 'b' },
    ])
    expect(xml).toContain(table)
    expect(xml).toContain('<c r="B1" t="str"><f>C1</f><v>b</v></c>')
  })
})

it('a formula is written as Excel stores it: the row of a table, and a long text in pieces', async () => {
  const half = 'x'.repeat(200)
  const formulas = ['=T[@Cost]', `=LEN("${half}${half}")`]
  const edits = formulas.map((formula, column) => ({
    sheetName: 'Main',
    row: 0,
    column,
    writeValue: true,
    cell: { value: null, formula },
  }))
  const xml = (await partsOf(await saved(MARKED, { edits }))).get(SHEET)
  expect(xml).toContain('<f>T[[#This Row],[Cost]]</f>')
  expect(xml).toContain(`<f>LEN(("${'x'.repeat(255)}"&amp;"${'x'.repeat(145)}"))</f>`)
})

it('a new table is saved with cells merged on its sheet, as no line moves', async () => {
  const range = { startRow: 30, endRow: 31, startColumn: 0, endColumn: 0 }
  const args: Parameters<typeof planCellEditsToXlsx> = [await createBufferEntrySource(MARKED), []]
  args[2] = [{ sheetName: 'Main', ops: [{ kind: 'merge-cells', range }] }]
  const area = { startRow: 20, endRow: 22, startColumn: 0, endColumn: 0 }
  args[14] = [{ sheetName: 'Main', area, name: 'New', columnNames: ['One'], bandedRows: true }]
  const plan = await planCellEditsToXlsx(...(Array.from(args) as typeof args))
  expect([...plan.added.values()].join()).toContain('displayName="New"')
  expect(plan.replaced.get(SHEET)).toContain('<mergeCell ref="A31:A32"/>')
})

it('a chart sheet can be deleted', async () => {
  const part = 'xl/worksheets/sheet2.xml'
  const book = await changed(MARKED, (parts) => {
    const root = '<chartsheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>'
    parts.set(part, root)
    parts.delete('xl/worksheets/_rels/sheet2.xml.rels')
    const rels = parts.get(RELS)!
    parts.set(RELS, rels.replace(/worksheet(" Target="worksheets\/sheet2)/, 'chartsheet$1'))
    const types = parts.get(TYPES)!
    parts.set(TYPES, types.replace(/(sheet2\.xml"[^>]*\.)worksheet\+/, '$1chartsheet+'))
  })
  const order = ['Main', 'TKsheetnameKT']
  const sheets = { renames: [], additions: [], removals: ['Side'], order }
  const parts = await partsOf(await saved(book, { sheets }))
  expect(parts.has(part)).toBe(false)
  expect(parts.get('xl/workbook.xml')).not.toContain('"Side"')
})

it('a workbook stored away from xl/workbook.xml is refused', async () => {
  const book = await changed(MARKED, (parts) => {
    // the other one stays: the planner would edit it in place of the real one
    parts.set('xl/book.xml', parts.get('xl/workbook.xml')!)
    parts.set('xl/_rels/book.xml.rels', parts.get(RELS)!)
    const root = '_rels/.rels'
    parts.set(root, parts.get(root)!.replace('xl/workbook.xml', 'xl/book.xml'))
    const types = parts.get(TYPES)!
    const own = /<Override PartName="\/xl\/workbook\.xml"[^>]*>/.exec(types)![0]
    parts.set(TYPES, types.replace(own, own + own.replace('workbook.xml', 'book.xml')))
  })
  await expect(planOf(book, { edits: [cell('Main', 0, 0, 'a')] })).rejects.toThrow(
    'a workbook stored away from xl/workbook.xml in xl/book.xml',
  )
})

it('a cell whose attributes stand in single quotes is read', async () => {
  const book = await withCells(`<c r='A1' t='b'><v>1</v></c><c r='B1' t='str'><v>7</v></c>`)
  const [main] = (await readBasicWorkbook(book)).snapshot.sheets
  expect(main!.cells).toEqual({ A1: { value: true }, B1: { value: '7' } })
})

/** Without the part, and with the relationships as another writer spells them. */
const without = (part: string) =>
  changed(MARKED, (parts) => {
    parts.delete(`xl/${part}`)
    const rels = parts.get(RELS)!.replace(new RegExp(`<Relationship [^>]*"${part}"[^>]*/>`), '')
    parts.set(
      RELS,
      rels
        .replace(/(<\/?)(Relationship)/g, '$1p:$2')
        .replace('xmlns=', 'xmlns:p=')
        .replace('<p:Relationship ', '<!-- a vendor --><p:Relationship '),
    )
    const types = parts.get(TYPES)!
    parts.set(TYPES, types.replace(new RegExp(`<Override [^>]*/xl/${part}"[^>]*/>`), ''))
  })

it.each([
  ['styles.xml', { cell: { value: null }, writeValue: false, style: { bold: true } }],
  ['metadata.xml', { cell: { value: null, formula: '=SEQUENCE(2)' }, writeValue: true }],
])('a save that needs %s names the part in relationships of any spelling', async (part, edit) => {
  const book = await without(part)
  const source = await createBufferEntrySource(book)
  const plan = await planCellEditsToXlsx(source, [
    { sheetName: 'Main', row: 40, column: 0, ...edit },
  ])
  const parts = await partsOf((await assembleWithJsZip(book, plan)).buffer)
  expect(parts.get(RELS)).toMatch(new RegExp(`<p:Relationship [^>]*Target="${part}"`))
  expect(parts.get(TYPES)).toContain(`PartName="/xl/${part}"`)
})

it('a plan of ids refuses a sheet whose spelling cannot be kept', async () => {
  const book = await changed(await withCells('<c r="A1"><v>1</v></c>'), (parts) => {
    const xml = parts.get(SHEET)!.replace(/<(\/?)(\w+)(?=[\s/>])/g, '<$1x:$2')
    parts.set(SHEET, xml.replace('xmlns=', 'xmlns:x='))
  })
  const cellChanges = [
    { sheetId: 's', address: 'A1', before: { value: 1 }, after: { value: 2 } },
  ] as unknown as Parameters<typeof applyPlanToXlsx>[1]['cellChanges']
  const plan = { sheetRenames: [], cellChanges } as unknown as Parameters<typeof applyPlanToXlsx>[1]
  await expect(applyPlanToXlsx(book, plan, { s: 'Main' })).rejects.toThrow(/can't safely rewrite/)
})

it.each(['chart', 'dialog'])(
  'a %s sheet that passes for a worksheet is not edited',
  async (kind) => {
    const book = await changed(MARKED, (parts) => {
      const root = `<${kind}sheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>`
      parts.set(SHEET, root)
    })
    const edit = { sheetName: 'Main', row: 0, column: 0, writeValue: true, cell: { value: 1 } }
    await expect(planCellEditsToXlsx(await createBufferEntrySource(book), [edit])).rejects.toThrow(
      `"Main" is a ${kind} sheet; its cells cannot be edited.`,
    )
  },
)

it('a book held in memory has the lists of older versions repaired too', async () => {
  const list = (text: string) =>
    `<dataValidation type="list" sqref="C1"><formula1>${text}</formula1>`
  const book = await changed(MARKED, (parts) => {
    const rules = `<dataValidations count="1">${list('"[""a"",""b""]"')}</dataValidation></dataValidations>`
    parts.set(
      SHEET,
      parts.get(SHEET)!.replace(/<dataValidations[\s\S]*<\/dataValidations>/, () => rules),
    )
  })
  const edit = { sheetName: 'Main', row: 0, column: 0, writeValue: true, cell: { value: 1 } }
  const plan = await planCellEditsToXlsx(await createBufferEntrySource(book), [edit])
  expect(plan.replaced.get(SHEET)).toContain(list('"a,b"'))
})

describe('a reader of a few parts', () => {
  const zipped = async (files: Record<string, string>) => {
    const zip = new JSZip()
    for (const [name, text] of Object.entries(files)) zip.file(name, text, { createFolders: false })
    return zip.generateAsync({ type: 'nodebuffer' })
  }

  it('finds a part by its proper name, that spelling first', async () => {
    const files = { '/xl/a.xml': 'other', 'xl/a.xml': 'own', 'xl\\b.xml': 'b', '/xl/b.xml': 'late' }
    const source = await lazyEntrySource(await zipped(files))
    expect(await source.paths()).toEqual(['xl/a.xml', 'xl/b.xml'])
    expect(await source.readText('xl/a.xml')).toBe('own')
    expect(await source.readText('xl/b.xml')).toBe('b')
    await expect(source.readText('xl/c.xml')).rejects.toThrow('Workbook is missing xl/c.xml.')
  })

  it('refuses a damaged part when it is read, and a path that leaves the package', async () => {
    const bytes = await zipped({ 'xl/a.xml': 'first', 'xl/b.xml': 'second' })
    bytes.write('sEcond', bytes.indexOf('second'))
    const source = await lazyEntrySource(bytes)
    expect(await source.readText('xl/a.xml')).toBe('first')
    await expect(source.readText('xl/b.xml')).rejects.toThrow('its checksum does not match')
    await expect(lazyEntrySource(await zipped({ 'a\\..\\..\\b.xml': '' }))).rejects.toThrow(
      'unsafe',
    )
  })
})
