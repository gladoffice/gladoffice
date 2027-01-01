// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { readWorkbookMeta } from '../src/formats/xlsx-dsl-read'
import { checkWorkbook } from '../src/formats/xlsx-check'

// 1x1 red PNG
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

async function parts(path: string): Promise<Map<string, string>> {
  const zip = await JSZip.loadAsync(readFileSync(path))
  const out = new Map<string, string>()
  for (const name of Object.keys(zip.files)) {
    if (/\.(xml|rels|vml)$/.test(name)) out.set(name, await zip.file(name)!.async('string'))
  }
  return out
}

async function book(dir: string, rows: unknown[][] = DATA): Promise<string> {
  const table = join(dir, 'sales.json')
  writeFileSync(table, JSON.stringify(rows))
  const out = join(dir, 'sales.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
  return out
}

const DATA = [
  ['region', 'q1', 'q2'],
  ['North', 120, 150],
  ['South', 80, 95],
  ['West', 200, 210],
]

async function apply(path: string, ops: unknown[], extra: string[] = []) {
  const file = join(path, '..', `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  return run(['sheet', 'apply', path, '--ops', file, '--json', ...extra])
}

describe('gladoffice sheet apply --ops: gateway-written features', () => {
  // Codex review 13, P1-5: the metadata reader finds the worksheet the writer edits, letter
  // case ignored, so a new rule is added to the sheet's rules, never in their place
  // Codex review 14: the metadata adapter reads entries as the gateway does, a leading
  // slash included (the CLI's file check refuses such a package before, the adapter not)
  // Codex review 15: the readers decompress the entries they read, not every picture (the
  // CRC pass of the save's reader); a damaged picture is no reason to refuse a check
  it('sheet check and the metadata reader skip entries they do not read', async () => {
    const out = await book(tempDir())
    const zip = await JSZip.loadAsync(readFileSync(out))
    zip.file('xl/media/image1.png', PNG_1PX)
    const bytes = Buffer.from(await zip.generateAsync({ type: 'nodebuffer' }))
    // the picture's CRC, in its local header and its central directory record, made wrong
    const name = Buffer.from('xl/media/image1.png')
    for (let at = bytes.indexOf(name); at >= 0; at = bytes.indexOf(name, at + 1)) {
      const local = bytes.readUInt32LE(at - 30) === 0x04034b50
      const crc = local ? at - 30 + 14 : at - 46 + 16
      bytes.writeUInt32LE((bytes.readUInt32LE(crc) ^ 0xffffffff) >>> 0, crc)
    }
    await expect(checkWorkbook(bytes)).resolves.toMatchObject({ sheets: ['sales'] })
    expect((await readWorkbookMeta(bytes)).order).toEqual(['sales'])
    // Codex review 16: the dry run plans with the same lazy reader
    const damaged = join(out, '..', 'damaged-picture.xlsx')
    writeFileSync(damaged, bytes)
    const dry = await apply(
      damaged,
      [{ op: 'setCell', sheet: 'sales', address: 'A1', value: 'x' }],
      ['--dry-run'],
    )
    expect(dry.code, dry.stderr).toBe(0)
  })

  // Codex review 16: an entry that is read has its CRC checked, so a damaged byte in a
  // stored worksheet (still well-formed XML) is refused, not reported as clean
  it('sheet check, the metadata reader and a dry run refuse a damaged entry they read', async () => {
    const out = await book(tempDir())
    const zip = await JSZip.loadAsync(readFileSync(out))
    const bytes = Buffer.from(await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }))
    const value = bytes.indexOf('<v>120</v>')
    expect(value).toBeGreaterThan(0)
    bytes.write('9', value + 3)
    await expect(checkWorkbook(bytes)).rejects.toThrow(/checksum/)
    await expect(readWorkbookMeta(bytes)).rejects.toThrow(/checksum/)
    writeFileSync(out, bytes)
    const dry = await apply(
      out,
      [{ op: 'setCell', sheet: 'sales', address: 'A1', value: 'x' }],
      ['--dry-run'],
    )
    expect(dry.code).not.toBe(0)
    expect(dry.stdout + dry.stderr).toMatch(/checksum/)
  })

  it('the metadata reader takes entries stored with a leading slash', async () => {
    const out = await book(tempDir())
    const zip = await JSZip.loadAsync(readFileSync(out))
    const slashed = new JSZip()
    for (const [name, entry] of Object.entries(zip.files))
      if (!entry.dir)
        slashed.file(`/${name}`, await entry.async('uint8array'), { createFolders: false })
    const meta = await readWorkbookMeta(await slashed.generateAsync({ type: 'nodebuffer' }))
    expect(meta.order).toHaveLength(1)
    expect(meta.sheets.size).toBe(1)
  })

  it('a worksheet stored in other letter case keeps its validation when one is added', async () => {
    const out = await book(tempDir())
    expect(
      (
        await apply(out, [
          { op: 'setDataValidation', range: 'B2', validation: { kind: 'checkbox' } },
        ])
      ).code,
    ).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const text = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    zip.remove('xl/worksheets/sheet1.xml')
    zip.file('xl/worksheets/Sheet1.xml', text)
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))
    const r = await apply(out, [
      { op: 'setDataValidation', range: 'A5', validation: { kind: 'checkbox' } },
    ])
    expect(r.code, r.stdout).toBe(0)
    // under the name its relationship gives it (spreadsheet.md, Part names in any letter case)
    const saved = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(saved).toMatch(/sqref="B2"/)
    expect(saved).toMatch(/sqref="A5"/)
  })

  it('writes freeze panes, hidden rows/cols, page setup, hyperlinks and a note', async () => {
    const dir = tempDir()
    const out = await book(dir)
    const r = await apply(out, [
      { op: 'setFreeze', rows: 1, columns: 1 },
      { op: 'setRowsHidden', row: 3, count: 1, hidden: true },
      { op: 'setColsHidden', column: 'C', hidden: true },
      { op: 'setPageSetup', orientation: 'landscape', scale: 80 },
      { op: 'setPageSetup', fitToWidth: 1, printGridlines: true },
      { op: 'setHyperlink', address: 'A2', target: 'https://example.com/north' },
      { op: 'setHyperlink', address: 'A3', target: 'sales!A1' },
      { op: 'setNote', address: 'B2', text: 'Provisional figure' },
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.features).toMatchObject({
      hyperlinks: 2,
      notes: 1,
      page_setup: 1,
      hidden_ranges: 2,
    })
    const p = await parts(out)
    const sheet = p.get('xl/worksheets/sheet1.xml')!
    expect(sheet).toMatch(/<pane [^>]*xSplit="1"[^>]*ySplit="1"[^>]*state="frozen"/)
    expect(sheet).toMatch(/<row r="3"[^>]*hidden="1"/)
    expect(sheet).toMatch(/<col [^>]*min="3"[^>]*max="3"[^>]*hidden="1"/)
    expect(sheet).toMatch(/<pageSetup [^>]*orientation="landscape"/)
    expect(sheet).toContain('<pageSetUpPr fitToPage="1"/>')
    expect(sheet).toMatch(/<pageSetup [^>]*fitToHeight="0"/)
    expect(sheet).not.toMatch(/<pageSetup [^>]*scale=/)
    expect(sheet).toMatch(/<printOptions [^>]*gridLines="1"/)
    expect(sheet).toMatch(/<hyperlink ref="A2" r:id="rId\d+"/)
    expect(sheet).toMatch(/<hyperlink ref="A3" location="sales!A1"/)
    expect(p.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('https://example.com/north')
    const comments = [...p.keys()].find((k) => /xl\/comments\d*\.xml$/.test(k))
    expect(comments).toBeDefined()
    expect(p.get(comments!)).toContain('Provisional figure')
    expect(p.get(comments!)).toContain('<author>GladOffice</author>')

    // a second batch keeps the first note (the whole comment set is rewritten from the file's state)
    const again = await apply(out, [{ op: 'setNote', address: 'C2', text: 'Second note' }])
    expect(again.code).toBe(0)
    const p2 = await parts(out)
    const c2 = p2.get([...p2.keys()].find((k) => /xl\/comments\d*\.xml$/.test(k))!)!
    expect(c2).toContain('Provisional figure')
    expect(c2).toContain('Second note')
  })

  it('creates a filter with criteria, then clears it', async () => {
    const dir = tempDir()
    const out = await book(dir)
    const r = await apply(out, [
      { op: 'setFilter', range: 'A1:C4' },
      { op: 'setFilterCriteria', column: 'A', values: ['North', 'West'] },
    ])
    expect(r.code).toBe(0)
    let sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toMatch(
      /<autoFilter ref="A1:C4"><filterColumn colId="0"><filters><filter val="North"\/><filter val="West"\/><\/filters>/,
    )
    expect(sheet).toMatch(/<row r="3"[^>]*hidden="1"/)
    expect(sheet).not.toMatch(/<row r="2"[^>]*hidden="1"/)

    const criteriaOnExisting = await apply(out, [
      { op: 'setFilterCriteria', column: 'B', values: ['120'] },
    ])
    // column A's own criterion stays: only North (120) meets both
    expect(criteriaOnExisting.code).toBe(0)
    sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<filter val="West"/></filters></filterColumn><filterColumn colId="1">')
    expect(sheet).toMatch(/<row r="4"[^>]*hidden="1"/)

    // a fresh filter over the same range shows every row again, so new criteria can be set
    const refilter = await apply(out, [
      { op: 'setFilter', range: 'A1:C4' },
      { op: 'setFilterCriteria', column: 'B', values: ['80'] },
    ])
    expect(refilter.code).toBe(0)
    sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).not.toMatch(/<row r="3"[^>]*hidden="1"/)
    expect(sheet).toMatch(/<row r="2"[^>]*hidden="1"/)
    expect(sheet).toMatch(/<row r="4"[^>]*hidden="1"/)

    const clearedThenCriteria = await apply(out, [
      { op: 'clearFilter' },
      { op: 'setFilterCriteria', column: 'A', values: ['North'] },
    ])
    expect(clearedThenCriteria.code).toBe(1)
    expect(clearedThenCriteria.json().message).toContain('has no filter; run setFilter first')

    const cleared = await apply(out, [{ op: 'clearFilter' }])
    expect(cleared.code).toBe(0)
    sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).not.toContain('<autoFilter')
    expect(sheet).not.toMatch(/hidden="1"/)
  })

  const TABLES = [
    ['a', 'n', '', 'b', 'm'],
    ['x', 1, '', 'p', 10],
    ['y', 2, '', 'q', 20],
    ['x', 3, '', 'p', 30],
    ['z', 4, '', 'r', 40],
  ]
  const [LEFT, RIGHT] = ['A1:B5', 'D1:E5'].map((range, at) => ({
    op: 'addTable',
    range,
    name: ['Left', 'Right'][at],
  }))
  const criteria = (tableName: string, column: string, ...values: string[]) => ({
    op: 'setFilterCriteria',
    tableName,
    column,
    values,
  })
  const state = async (path: string) => {
    const saved = await parts(path)
    return {
      left: saved.get('xl/tables/table1.xml')!,
      right: saved.get('xl/tables/table2.xml')!,
      sheet: saved.get('xl/worksheets/sheet1.xml')!,
      hidden: [...saved.get('xl/worksheets/sheet1.xml')!.matchAll(/<row [^>]*hidden="1"/g)].map(
        ([row]) => Number(/\br="(\d+)"/.exec(row)?.[1]),
      ),
    }
  }
  const tableFilters = async (path: string) =>
    (await run(['sheet', 'read', path, '--json']))
      .json()
      .detail.features.tables.map(({ filter }: { filter: string }) => filter)
  const done = async (path: string, ops: unknown[]) => {
    const result = await apply(path, ops)
    expect(result.json().message).toBeUndefined()
    expect(result.code).toBe(0)
    return state(path)
  }

  it.each([
    ['a table column', LEFT, { op: 'deleteCols', column: 'A', count: 1 }],
    ['a table', LEFT, { op: 'deleteTable', tableName: 'Left' }],
    [
      'a sheet column',
      { op: 'setFilter', range: 'A1:B5' },
      { op: 'deleteCols', column: 'A', count: 1 },
    ],
    ['a sheet filter', { op: 'setFilter', range: 'A1:B5' }, { op: 'clearFilter' }],
  ] as const)('removing %s releases only rows it alone hid', async (_, filter, remove) => {
    const out = await book(tempDir(), TABLES)
    const table = filter === LEFT
    await done(out, [
      filter,
      ...(table ? [RIGHT, criteria('Right', 'D', 'p', 'q')] : []),
      { op: 'setFilterCriteria', column: 'A', values: ['x'] },
    ])
    await done(out, [{ op: 'setRowsHidden', row: 4, hidden: true }])
    expect((await state(out)).hidden).toEqual([3, 4, 5])
    expect((await done(out, [remove])).hidden).toEqual(table ? [4, 5] : [4])
  })

  it('partial validation edits split ordinary and x14 ranges', async () => {
    const out = await book(tempDir(), TABLES)
    const set = (range: string, validation: unknown) => ({
      op: 'setDataValidation',
      sheet: 'sales',
      range,
      validation,
    })
    await done(out, [
      { op: 'addSheet', name: 'Lists' },
      set('A1:A5', { kind: 'checkbox' }),
      set('B1:B5', { kind: 'listRef', range: 'Lists!A1:A3' }),
    ])
    const saved = await done(out, [
      set('A3', { kind: 'list', values: ['Yes', 'No'] }),
      set('B1:B2', null),
    ])
    expect(saved.sheet).toContain('sqref="A1:A2 A4:A5"')
    expect(saved.sheet).toContain('sqref="A3"')
    expect(saved.sheet).toContain('<xm:sqref>B3:B5</xm:sqref>')
  })

  it('two tables of a sheet keep their own filters: set with their table, changed, reapplied, cleared', async () => {
    const out = await book(tempDir(), TABLES)
    let now = await done(out, [
      LEFT,
      RIGHT,
      criteria('Left', 'A', 'x'),
      criteria('Right', 'D', 'p'),
    ])
    expect(now.left).toContain('<filterColumn colId="0"><filters><filter val="x"/>')
    expect(now.right).toContain('<filterColumn colId="0"><filters><filter val="p"/>')
    expect(await tableFilters(out)).toEqual(['active', 'active'])
    expect(now.sheet).not.toContain('<autoFilter')
    expect(now.hidden).toEqual([3, 5])

    // one more column in one table; the rows the other hides stay hidden
    now = await done(out, [criteria('Left', 'B', '1', '2')])
    expect(now.left).toMatch(/colId="0".*val="x".*colId="1".*val="2"/)
    expect(now.right).toContain('val="p"')
    expect(now.hidden).toEqual([3, 4, 5])

    now = await done(out, [{ op: 'clearFilter', tableName: 'left' }])
    expect(now.left).toContain('<autoFilter ref="A1:B5"/>')
    expect(await tableFilters(out)).toEqual(['on', 'active'])
    expect(now.right).toContain('val="p"')
    expect(now.hidden).toEqual([3, 5])

    await done(out, [{ op: 'setCell', address: 'D3', value: 'p' }])
    now = await done(out, [{ op: 'reapplyFilter' }])
    expect(now.hidden).toEqual([5])

    // rows and columns that move take the criteria along
    now = await done(out, [
      { op: 'insertCols', column: 'E', count: 1 },
      criteria('Right', 'F', '10'),
    ])
    expect(now.right).toMatch(/ref="D1:F5".*colId="0".*val="p".*colId="2".*val="10"/)
    expect(now.hidden).toEqual([3, 4, 5])
  })

  it('an op that several tables fit is refused with their names, and an unknown table too', async () => {
    const out = await book(tempDir(), TABLES)
    await done(out, [LEFT, RIGHT])
    for (const [op, message] of [
      [{ op: 'clearFilter' }, /give tableName: "Left", "Right"/],
      [criteria('Nope', 'A', 'x'), /no table "Nope".*"Left", "Right"/],
      [criteria('Left', 'D', 'x'), /column D is outside/],
    ] as const) {
      const refused = await apply(out, [op])
      expect(refused.code).toBe(1)
      expect(refused.json().message).toMatch(message)
    }
    // the column alone says which
    const { op, column, values } = criteria('', 'E', '10')
    expect((await done(out, [{ op, column, values }])).right).toContain('colId="1"')
  })

  it('a colour, dynamic or date criterion stays in the file until its column is changed', async () => {
    const out = await book(tempDir(), TABLES)
    await done(out, [LEFT])
    const zip = await JSZip.loadAsync(readFileSync(out))
    const path = 'xl/tables/table1.xml'
    const colour = '<filterColumn colId="0"><colorFilter dxfId="0"/></filterColumn>'
    const above =
      '<filterColumn colId="1"><dynamicFilter type="aboveAverage" val="2.5"/></filterColumn>'
    const xml = await zip.file(path)!.async('string')
    const old = xml.replace(
      /<autoFilter[^>]*>/,
      `<autoFilter ref="A1:B5">${colour}${above}</autoFilter>`,
    )
    zip.file(path, old)
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))

    let now = await done(out, [{ op: 'reapplyFilter' }])
    expect(now.left).toBe(old)
    expect(now.hidden).toEqual([2, 3])
    now = await done(out, [{ op: 'setFilterCriteria', column: 'A', values: ['x'] }])
    expect(now.left).not.toContain('colorFilter')
    expect(now.left).toContain(above)
    expect(now.hidden).toEqual([2, 3, 5])
  })

  it("side by side, a choice or Clear in one table leaves the rows the other's colour hides", async () => {
    const out = await book(tempDir(), TABLES)
    await done(out, [LEFT, RIGHT, criteria('Left', 'A', 'x')])
    const zip = await JSZip.loadAsync(readFileSync(out))
    const edit = async (path: string, from: RegExp, to: string) =>
      zip.file(path, (await zip.file(path)!.async('string')).replace(from, to))
    const colour = '<filterColumn colId="0"><colorFilter dxfId="0"/></filterColumn>'
    await edit(
      'xl/tables/table2.xml',
      /<autoFilter[^>]*>/,
      `<autoFilter ref="D1:E5">${colour}</autoFilter>`,
    )
    // rows 3 and 5 are hidden by the left table; row 4 only by the colour
    await edit('xl/worksheets/sheet1.xml', /<row r="4"/, '<row r="4" hidden="1"')
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))

    expect((await state(out)).hidden).toEqual([3, 4, 5])
    expect((await done(out, [criteria('Left', 'A', 'x', 'y')])).hidden).toEqual([4, 5])
    const now = await done(out, [{ op: 'clearFilter', tableName: 'Left' }])
    expect(now.hidden).toEqual([4])
    expect(now.right).toContain(colour)
    // once the colour is no criterion any more, nothing keeps the row
    expect((await done(out, [criteria('Right', 'D', 'p', 'q', 'r')])).hidden).toEqual([])
  })

  it('setFilter on a table takes all its rows and never its totals row', async () => {
    const out = await book(tempDir())
    expect((await apply(out, [{ op: 'addTable', range: 'A1:B4', name: 'Sales' }])).code).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const path = 'xl/tables/table1.xml'
    const xml = await zip.file(path)!.async('string')
    zip.file(
      path,
      xml
        .replace(/ totalsRow(?:Count|Shown)="\d"/g, '')
        .replace(/(<table\b[^>]*)>/, '$1 totalsRowCount="1">')
        .replace('<autoFilter ref="A1:B4"', '<autoFilter ref="A1:B3"'),
    )
    const totals = await zip.generateAsync({ type: 'nodebuffer' })
    for (const range of ['A1:B4', 'A1:A2']) {
      writeFileSync(out, totals)
      const ops = [
        { op: 'setFilter', range },
        { op: 'setFilterCriteria', column: 'A', values: ['North'] },
      ]
      expect((await apply(out, ops)).code).toBe(0)
      const saved = await parts(out)
      expect(saved.get(path)).toContain('<autoFilter ref="A1:B3">')
      const hidden = saved.get('xl/worksheets/sheet1.xml')!.match(/<row [^>]*hidden="1"/g)
      expect(hidden?.map((row) => /\br="(\d+)"/.exec(row)?.[1])).toEqual(['3'])
    }
  })

  it('filters by condition: amount > 100 hides the other rows and saves the custom filter', async () => {
    const out = await book(tempDir())
    const r = await apply(out, [
      { op: 'setFilter', range: 'A1:C4' },
      {
        op: 'setFilterCriteria',
        column: 'B',
        conditions: { filters: [{ operator: 'greaterThan', value: '100' }] },
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    const sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toContain(
      '<filterColumn colId="1"><customFilters><customFilter operator="greaterThan" val="100"/></customFilters></filterColumn>',
    )
    expect(sheet).toMatch(/<row r="3"[^>]*hidden="1"/)
    expect(sheet).not.toMatch(/<row r="2"[^>]*hidden="1"/)
    expect(sheet).not.toMatch(/<row r="4"[^>]*hidden="1"/)

    const both = await apply(out, [
      { op: 'setFilter', range: 'A1:C4' },
      {
        op: 'setFilterCriteria',
        column: 'B',
        values: ['80'],
        conditions: { filters: [{ operator: 'lessThan', value: '100' }] },
      },
    ])
    expect(both.code).not.toBe(0)
  })

  it('writes the Data Validation dialog: operators, text length, input message and error alert', async () => {
    const out = await book(tempDir())
    const r = await apply(out, [
      {
        op: 'setDataValidation',
        range: 'A2:A4',
        validation: {
          kind: 'textLength',
          operator: 'lessThanOrEqual',
          value: 8,
          ignoreBlank: false,
          inputTitle: 'Region',
          inputMessage: 'At most 8 letters',
          errorStyle: 'warning',
          errorTitle: 'Too long',
          errorMessage: 'Shorten the name',
        },
      },
      {
        op: 'setDataValidation',
        range: 'B2:B4',
        validation: { kind: 'number', integer: true, operator: 'greaterThan', value: 0 },
      },
      {
        op: 'setDataValidation',
        range: 'C2:C4',
        validation: {
          kind: 'date',
          operator: 'between',
          value: '2026-01-01',
          value2: '2026-12-31',
        },
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    const sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toContain(
      '<dataValidation type="textLength" operator="lessThanOrEqual" showInputMessage="1" showErrorMessage="1" errorStyle="warning" errorTitle="Too long" error="Shorten the name" promptTitle="Region" prompt="At most 8 letters" sqref="A2:A4"><formula1>8</formula1></dataValidation>',
    )
    expect(sheet).toMatch(
      /<dataValidation type="whole" operator="greaterThan" allowBlank="1"[^>]*sqref="B2:B4"><formula1>0<\/formula1>/,
    )
    expect(sheet).toMatch(
      /<dataValidation type="date" allowBlank="1"[^>]*sqref="C2:C4"><formula1>46023<\/formula1><formula2>46387<\/formula2>/,
    )
    const open = await apply(out, [
      {
        op: 'setDataValidation',
        range: 'B2:B4',
        validation: { kind: 'number', operator: 'between', value: 10 },
      },
    ])
    expect(open.code).not.toBe(0)
    expect(open.stdout + open.stderr).toContain('value2')
  })

  it('sheet read lists each data-validation rule with its input message and error alert', async () => {
    const out = await book(tempDir())
    const r = await apply(out, [
      {
        op: 'setDataValidation',
        range: 'A2:A4',
        validation: {
          kind: 'list',
          values: ['North', 'South', 'West'],
          inputTitle: 'Region',
          inputMessage: 'Pick one',
          errorStyle: 'warning',
          errorTitle: 'Unknown',
          errorMessage: 'Not a region',
        },
      },
      {
        op: 'setDataValidation',
        range: 'B2',
        validation: { kind: 'number', integer: true, operator: 'greaterThan', value: 0 },
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.code, read.stdout).toBe(0)
    // the words of the app's read_sheet_features (sheets-agent.md, Data validation)
    expect(read.json().detail.features.dataValidations).toEqual([
      'A2:A4: list North,South,West; input "Region": "Pick one"; alert warning "Unknown": "Not a region"',
      'B2: whole greaterThan 0',
    ])
  })

  it('a list value that looks like JSON is written and read as that text; one that starts with = after a space is refused', async () => {
    const out = await book(tempDir())
    const list = (range: string, ...values: string[]) => ({
      op: 'setDataValidation',
      range,
      validation: { kind: 'list', values },
    })
    const r = await apply(out, [list('A2', '[]'), list('B2', '["a"]')])
    expect(r.code, r.stdout).toBe(0)
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.json().detail.features.dataValidations).toEqual(['A2: list []', 'B2: list ["a"]'])
    const refused = await apply(out, [list('A2', ' =x', 'y')])
    expect(refused.code).toBe(1)
    expect(refused.stdout).toContain('start with =')
  })

  it('repairs a list an older version saved as JSON on every sheet it writes', async () => {
    const out = await book(tempDir())
    const path = 'xl/worksheets/sheet1.xml'
    const entry = (list: string) =>
      `<dataValidation type="list" sqref="E2:E4"><formula1>"${list}"</formula1></dataValidation>`
    const zip = await JSZip.loadAsync(readFileSync(out))
    const sheet = await zip.file(path)!.async('string')
    const rules = `<dataValidations count="1">${entry('[""Pen"",""Ink""]')}</dataValidations>`
    zip.file(
      path,
      sheet.replace('</sheetData>', () => `</sheetData>${rules}`),
    )
    const old = await zip.generateAsync({ type: 'nodebuffer' })
    const rule = { kind: 'number', operator: 'greaterThan', value: 0 }
    for (const ops of [
      [{ op: 'addSheet', name: 'Other' }],
      [{ op: 'duplicateSheet', sheetId: 'sales', name: 'Copy' }],
      [{ op: 'renameSheet', sheetId: 'sales', name: 'Sold' }],
      [{ op: 'setDataValidation', range: 'B2', validation: rule }],
    ]) {
      writeFileSync(out, old)
      const r = await apply(out, ops)
      expect(r.code, r.stdout).toBe(0)
      const texts = [...(await parts(out)).values()].join('')
      expect(texts).toContain(entry('Pen,Ink'))
      expect(texts).not.toContain('[""')
    }
  })

  it("sheet read lists a list rule naming a table column as the column's cells", async () => {
    const out = await book(tempDir())
    expect((await apply(out, [{ op: 'addTable', range: 'A1:C4', name: 'tblStaff' }])).code).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const path = 'xl/worksheets/sheet1.xml'
    const sheet = await zip.file(path)!.async('string')
    const rule =
      '<dataValidations count="1"><dataValidation type="list" allowBlank="1" sqref="E2:E4">' +
      '<formula1>tblStaff[region]</formula1></dataValidation></dataValidations>'
    zip.file(
      path,
      sheet.replace(/(<\/sheetData>(?:<mergeCells\b[\s\S]*?<\/mergeCells>)?)/, `$1${rule}`),
    )
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail.features.dataValidations).toEqual(["E2:E4: list ='sales'!$A$2:$A$4"])
  })

  it("writes a data-validation date in a 1904-dated workbook's own system", async () => {
    const out = await book(tempDir())
    const zip = await JSZip.loadAsync(readFileSync(out))
    const workbook = await zip.file('xl/workbook.xml')!.async('string')
    zip.file(
      'xl/workbook.xml',
      /<workbookPr\b/.test(workbook)
        ? workbook.replace(/<workbookPr\b/, '<workbookPr date1904="1"')
        : workbook.replace(/(<workbook\b[^>]*>)/, '$1<workbookPr date1904="1"/>'),
    )
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))
    const r = await apply(out, [
      {
        op: 'setDataValidation',
        range: 'C2:C4',
        validation: {
          kind: 'date',
          operator: 'between',
          value: '2026-01-01',
          value2: '2026-12-31',
        },
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect((await parts(out)).get('xl/worksheets/sheet1.xml')).toMatch(
      /sqref="C2:C4"><formula1>44561<\/formula1><formula2>44925<\/formula2>/,
    )
  })

  it('writes conditional formats and data validation, adding to the rules a sheet already has', async () => {
    const dir = tempDir()
    const out = await book(dir)
    const r = await apply(out, [
      {
        op: 'addConditionalFormat',
        range: 'B2:C4',
        rule: {
          kind: 'number',
          operator: 'greaterThan',
          value: 100,
          format: { fillColor: '#C6EFCE', bold: true },
        },
      },
      {
        op: 'addConditionalFormat',
        range: 'B2:B4',
        rule: { kind: 'colorScale', minColor: '#F8696B', maxColor: '#63BE7B' },
      },
      { op: 'addConditionalFormat', range: 'C2:C4', rule: { kind: 'dataBar', color: '#638EC6' } },
      {
        op: 'addConditionalFormat',
        range: 'A2:A4',
        rule: {
          kind: 'text',
          operator: 'contains',
          text: 'orth',
          format: { fontColor: '#9C0006' },
        },
      },
      {
        op: 'setDataValidation',
        range: 'A2:A4',
        validation: { kind: 'list', values: ['North', 'South', 'West'] },
      },
      {
        op: 'setDataValidation',
        range: 'B2:C4',
        validation: { kind: 'numberBetween', min: 0, max: 1000 },
      },
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.features).toMatchObject({ conditional_formats: 4, data_validations: 2 })
    const p = await parts(out)
    const sheet = p.get('xl/worksheets/sheet1.xml')!
    expect(sheet).toMatch(
      /<conditionalFormatting sqref="B2:C4"><cfRule type="cellIs" dxfId="\d+" priority="\d+" operator="greaterThan"><formula>100<\/formula>/,
    )
    expect(sheet).toMatch(/<conditionalFormatting sqref="B2:B4"><cfRule type="colorScale"/)
    expect(sheet).toMatch(/<conditionalFormatting sqref="C2:C4"><cfRule type="dataBar"/)
    expect(sheet).toMatch(/type="containsText"[^>]*text="orth"/)
    expect(p.get('xl/styles.xml')).toMatch(
      /<dxf><font><b\/><\/font><fill><patternFill><bgColor rgb="FFC6EFCE"\/>/,
    )
    expect(sheet).toMatch(
      /<dataValidation type="list"[^>]*sqref="A2:A4"><formula1>"North,South,West"<\/formula1>/,
    )
    expect(sheet).toMatch(
      /<dataValidation type="decimal"[^>]*sqref="B2:C4"><formula1>0<\/formula1><formula2>1000<\/formula2>/,
    )

    const more = await apply(out, [
      {
        op: 'addConditionalFormat',
        range: 'A1:A1',
        rule: { kind: 'blank', blank: true, format: { fillColor: '#FFFF00' } },
      },
    ])
    expect(more.code).toBe(0)
    const appended = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(appended.match(/<conditionalFormatting\b/g)).toHaveLength(5)
    // the newest is asked first, as in Excel
    expect(appended).toMatch(/type="containsBlanks"[^>]*priority="1"/)

    const reset = await apply(out, [
      { op: 'clearConditionalFormats' },
      {
        op: 'addConditionalFormat',
        range: 'A1:A1',
        rule: { kind: 'blank', blank: true, format: { fillColor: '#FFFF00' } },
      },
    ])
    expect(reset.code).toBe(0)
    const sheet2 = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet2.match(/<conditionalFormatting\b/g)).toHaveLength(1)
    expect(sheet2).toContain('type="containsBlanks"')

    const dvAgain = await apply(out, [
      { op: 'setDataValidation', range: 'A5', validation: { kind: 'checkbox' } },
    ])
    expect(dvAgain.code).toBe(0)
    const sheet3 = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet3).toContain('<dataValidations count="3">')
    expect(sheet3).toMatch(/<dataValidation type="decimal"[^>]*sqref="B2:C4">/)
    expect(sheet3).toMatch(/<dataValidation type="list"[^>]*sqref="A5">/)
    const fresh = await book(tempDir())
    const inBatch = await apply(fresh, [
      { op: 'setDataValidation', range: 'A5', validation: { kind: 'checkbox' } },
      { op: 'setDataValidation', range: 'A5', validation: null },
      { op: 'setDataValidation', range: 'A6', validation: null },
    ])
    expect(inBatch.code).toBe(0)
    expect((await parts(fresh)).get('xl/worksheets/sheet1.xml')!).not.toContain('dataValidation')
    const dvDrop = await apply(out, [{ op: 'setDataValidation', range: 'B2:C4', validation: null }])
    expect(dvDrop.code).toBe(0)
    const sheet4 = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet4).toContain('<dataValidations count="2">')
    expect(sheet4).not.toContain('sqref="B2:C4"')
  })

  it('a new validation keeps the lists that name another sheet, and a removal takes only its own', async () => {
    const out = await book(tempDir())
    const areas = async () => {
      const sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
      return [...sheet.matchAll(/<xm:sqref>([^<]*)|<dataValidation [^>]*sqref="([^"]*)"/g)]
        .map((m) => m[1] ?? m[2])
        .sort()
    }
    const list = (range: string) => ({ kind: 'listRef', range })
    const set = (range: string, validation: unknown) => ({
      op: 'setDataValidation',
      sheet: 'sales',
      range,
      validation,
    })
    const none = await apply(out, [set('B2:B9', null), { op: 'addSheet', name: 'Lists' }])
    expect(none.json().warnings).toHaveLength(1)
    expect(none.json().warnings[0].message).toContain('nothing to remove')
    expect((await apply(out, [set('A2:A9', list('Lists!A1:A3'))])).code).toBe(0)
    expect(await areas()).toEqual(['A2:A9'])
    expect((await apply(out, [set('B2:B9', list('Lists!B1:B3'))])).code).toBe(0)
    expect((await apply(out, [set('C2:C9', { kind: 'checkbox' })])).code).toBe(0)
    expect(await areas()).toEqual(['A2:A9', 'B2:B9', 'C2:C9'])
    expect((await apply(out, [set('B2:B9', null)])).json().warnings ?? []).toEqual([])
    expect(await areas()).toEqual(['A2:A9', 'C2:C9'])
  })

  it('adds a chart, a picture, a shape and an Excel table', async () => {
    const dir = tempDir()
    const out = await book(dir)
    const png = join(dir, 'logo.png')
    writeFileSync(png, PNG_1PX)
    const r = await apply(out, [
      {
        op: 'addChart',
        chartType: 'column',
        dataRange: 'A1:C4',
        title: 'Sales by region',
        anchorCell: 'E2',
      },
      { op: 'addImage', path: png, anchorCell: 'E20' },
      { op: 'addShape', shapeType: 'textbox', anchorCell: 'A8', text: 'Provisional' },
      { op: 'addTable', range: 'A1:C4', name: 'Sales', style: 'TableStyleMedium9' },
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.features).toMatchObject({ charts: 1, images: 1, shapes: 1, tables: 1 })
    const p = await parts(out)
    const chart = p.get('xl/charts/chart1.xml')!
    expect(chart).toContain('<c:barChart>')
    expect(chart).toContain('Sales by region')
    expect(chart).toMatch(/<c:f>'sales'!\$B\$2:\$B\$4<\/c:f>/)
    const drawing = p.get('xl/drawings/drawing1.xml')!
    expect(drawing).toContain('<xdr:graphicFrame')
    expect(drawing).toContain('<xdr:pic>')
    expect(drawing).toContain('Provisional')
    expect([...p.keys()].some((k) => k.startsWith('xl/media/'))).toBe(false)
    const zip = await JSZip.loadAsync(readFileSync(out))
    expect(Object.keys(zip.files).some((k) => /^xl\/media\/image\d+\.png$/.test(k))).toBe(true)
    const table = p.get('xl/tables/table1.xml')!
    expect(table).toMatch(/displayName="Sales"/)
    expect(table).toContain('ref="A1:C4"')
    expect(table).toContain('TableStyleMedium9')
    expect(table).toMatch(/<tableColumn id="1" name="region"\/>/)

    // default names are workbook-scoped: a table on another sheet skips names the file already has
    expect((await apply(out, [{ op: 'addSheet', name: 'More' }])).code).toBe(0)
    expect(
      (
        await apply(out, [
          {
            op: 'setRange',
            sheet: 'More',
            range: 'A1:B3',
            values: [
              ['k', 'v'],
              ['a', 1],
              ['b', 2],
            ],
          },
        ])
      ).code,
    ).toBe(0)
    const addTable = { op: 'addTable', sheet: 'More', range: 'A1:B3' }
    const tableWithMerge = await apply(out, [
      { op: 'mergeCells', sheet: 'More', range: 'D1:E1' },
      addTable,
    ])
    expect(tableWithMerge.code).toBe(1)
    expect(tableWithMerge.json().message).toContain('addTable cannot share a batch')
    // a size moves no cell
    const width = { op: 'setColWidth', sheet: 'More', column: 'A', widthPx: 120 }
    expect((await apply(out, [width, addTable])).code).toBe(0)
    expect(
      (await apply(out, [{ op: 'addTable', sheet: 'sales', range: 'A1:C4', name: 'Sales' }])).code,
    ).toBe(1)
    const p2 = await parts(out)
    const names = [...p2.entries()]
      .filter(([k]) => k.startsWith('xl/tables/'))
      .map(([, v]) => /displayName="([^"]+)"/.exec(v)![1])
      .sort()
    expect(names).toEqual(['Sales', 'Table1'])
  })

  it('a table gets a name that no table and no defined name has, in any case', async () => {
    const out = await book(tempDir())
    const define = (name: string) => ({ op: 'addDefinedName', name, ref: 'sales!$A$1:$A$4' })
    expect((await apply(out, [define('TABLE1')])).code).toBe(0)
    expect((await apply(out, [{ op: 'addTable', range: 'A1:B4' }])).code).toBe(0)
    const tables = [...(await parts(out)).entries()].filter(([k]) => k.startsWith('xl/tables/'))
    expect(tables.map(([, v]) => /displayName="([^"]+)"/.exec(v)![1])).toEqual(['Table2'])
    for (const op of [
      { op: 'addTable', range: 'C1:C4', name: 'table2' },
      { op: 'addTable', range: 'C1:C4', name: 'table1' },
      define('table2'),
    ]) {
      const refused = await apply(out, [op])
      expect(refused.code).toBe(1)
      expect(refused.json().message).toContain('already exists')
    }
  })

  it('manages defined names, protection and sheet tabs', async () => {
    const dir = tempDir()
    const out = await book(dir)
    expect(
      (
        await apply(out, [
          { op: 'addSheet', name: 'Notes' },
          { op: 'addSheet', name: 'Archive' },
        ])
      ).code,
    ).toBe(0)
    // the gateway keeps name edits apart from sheet changes (sheet indexes move)
    expect(
      (await apply(out, [{ op: 'addDefinedName', name: 'Regions', ref: 'sales!$A$2:$A$4' }])).code,
    ).toBe(0)
    const r = await apply(out, [
      { op: 'protectSheet', sheet: 'Archive', protected: true },
      { op: 'setSheetHidden', sheet: 'Archive', hidden: true },
      { op: 'moveSheet', sheet: 'Notes', position: 1 },
      { op: 'duplicateSheet', sheet: 'sales', name: 'sales copy' },
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.plan).toEqual([
      'Protect sheet',
      'Hide sheet Archive',
      'Move sheet Notes to position 1',
      'Duplicate sheet sales as "sales copy"',
    ])
    const p = await parts(out)
    const workbook = p.get('xl/workbook.xml')!
    expect(workbook).toContain('<definedName name="Regions">sales!$A$2:$A$4</definedName>')
    const names = [...workbook.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1])
    expect(names).toEqual(['Notes', 'sales', 'Archive', 'sales copy'])
    const archive = /<sheet [^>]*name="Archive"[^>]*\/>/.exec(workbook)![0]
    expect(archive).toContain('state="hidden"')
    const copy = [...p.entries()].find(
      ([k, v]) =>
        k.startsWith('xl/worksheets/sheet') &&
        v.includes('North') &&
        k !== 'xl/worksheets/sheet1.xml',
    )
    expect(copy).toBeDefined()
    expect([...p.values()].some((v) => v.includes('<sheetProtection'))).toBe(true)

    // a 31-character source still gets a distinct default copy name
    const longName = 'Quarterly regional sales 2026 v'
    expect(longName).toHaveLength(31)
    expect((await apply(out, [{ op: 'renameSheet', sheet: 'Notes', name: longName }])).code).toBe(0)
    const long = await apply(out, [{ op: 'duplicateSheet', sheet: longName }])
    expect(long.code).toBe(0)
    expect((await parts(out)).get('xl/workbook.xml')).toContain(
      `name="${longName.slice(0, 27)} (2)"`,
    )

    // the copy is cloned from the file, so it cannot share a batch with cell edits
    const mixed = await apply(out, [
      { op: 'setCell', sheet: 'sales', address: 'A9', value: 'x' },
      { op: 'duplicateSheet', sheet: 'sales' },
    ])
    expect(mixed.code).toBe(1)
    expect(mixed.json().message).toContain('cannot share a batch with content ops')
    const namesWithSheets = await apply(out, [
      { op: 'addDefinedName', name: 'Later', ref: 'sales!$B$2' },
      { op: 'moveSheet', sheet: 'sales', position: 1 },
    ])
    expect(namesWithSheets.code).toBe(1)
    expect(namesWithSheets.json().message).toContain('defined-name ops cannot share a batch')
    const namesWithHide = await apply(out, [
      { op: 'addDefinedName', name: 'Later', ref: 'sales!$B$2' },
      { op: 'setRowsHidden', sheet: 'sales', row: 2, hidden: true },
    ])
    expect(namesWithHide.code).toBe(1)
    expect(namesWithHide.json().message).toContain('defined-name ops cannot share a batch')

    const gone = await apply(out, [{ op: 'deleteDefinedName', name: 'Regions' }])
    expect(gone.code).toBe(0)
    expect((await parts(out)).get('xl/workbook.xml')).not.toContain('Regions')
    const missing = await apply(out, [{ op: 'deleteDefinedName', name: 'Nope' }])
    expect(missing.code).toBe(1)
  })

  it('refuses editor-only ops with the reason and keeps editChart to file charts', async () => {
    const dir = tempDir()
    const out = await book(dir)
    const pivot = await apply(out, [{ op: 'refreshPivot' }])
    expect(pivot.code).toBe(4)
    expect(pivot.json()).toMatchObject({ code: 'unavailable', detail: { needs: 'app' } })
    expect(pivot.json().message).toContain('computed by the editor')
    expect(pivot.json().detail.not_available).toContain('refreshPivot')
    const demo = await apply(out, [{ op: 'editChart', chartPath: 'added-chart-1', title: 'x' }])
    expect(demo.code).toBe(1)
    expect(demo.json().message).toContain('no chart')

    expect(
      (await apply(out, [{ op: 'addChart', chartType: 'pie', dataRange: 'A1:B4' }])).code,
    ).toBe(0)
    const retitled = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        title: 'Share by region',
        legend: 'bottom',
      },
    ])
    expect(retitled.code).toBe(0)
    const chart = (await parts(out)).get('xl/charts/chart1.xml')!
    expect(chart).toContain('Share by region')
    expect(chart).toContain('<c:legendPos val="b"/>')
  })

  it('editChart takes the chart id sheet read lists, and read lists the chart path', async () => {
    const dir = tempDir()
    const out = await book(dir)
    expect(
      (await apply(out, [{ op: 'addChart', chartType: 'bar', dataRange: 'A1:C4' }])).code,
    ).toBe(0)
    const read = await run(['sheet', 'read', out, '--json'])
    const listed = read.json().detail.features.charts[0]
    expect(listed).toMatchObject({
      id: expect.stringMatching(/^v1-/),
      path: 'xl/charts/chart1.xml',
    })
    const byId = await apply(out, [
      { op: 'editChart', chartPath: listed.id, title: 'By id', dataLabels: 'value' },
    ])
    expect(byId.code).toBe(0)
    expect(byId.json().detail.plan.join('\n')).toContain('data labels value')
    expect((await parts(out)).get('xl/charts/chart1.xml')!).toContain('By id')
    const unknown = await apply(out, [{ op: 'editChart', chartPath: 'v1-9', title: 'x' }])
    expect(unknown.code).toBe(1)
    expect(unknown.json().message).toContain(listed.id)
  })

  // docs/spec/sheets-agent.md, Chart axes
  it('editChart sets and resets the value-axis bounds', async () => {
    const out = await book(tempDir())
    expect(
      (await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:C4' }])).code,
    ).toBe(0)
    const set = await apply(out, [
      { op: 'editChart', chartPath: 'xl/charts/chart1.xml', valueAxis: { min: 0, max: 250 } },
    ])
    expect(set.code, set.stdout).toBe(0)
    expect(set.json().detail.plan.join('\n')).toContain('value axis min 0, max 250')
    let chart = (await parts(out)).get('xl/charts/chart1.xml')!
    expect(chart).toMatch(/<c:valAx>[\s\S]*<c:scaling>[\s\S]*<c:max val="250"\/><c:min val="0"\/>/)
    const reset = await apply(out, [
      { op: 'editChart', chartPath: 'xl/charts/chart1.xml', valueAxis: { max: null } },
    ])
    expect(reset.code, reset.stdout).toBe(0)
    chart = (await parts(out)).get('xl/charts/chart1.xml')!
    expect(chart).not.toContain('<c:max val=')
    expect(chart).toContain('<c:min val="0"/>')
    const bad = await apply(out, [
      { op: 'editChart', chartPath: 'xl/charts/chart1.xml', valueAxis: { min: 5, max: 1 } },
    ])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toContain('min below max')
  })

  it('editChart sets the major unit, a secondary-axis series and a linear trendline', async () => {
    const out = await book(tempDir())
    expect(
      (await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:C4' }])).code,
    ).toBe(0)
    const edited = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        valueAxis: { majorUnit: 50 },
        seriesAxis: { '1': 'secondary' },
        trendlines: { '0': 'linear' },
      },
    ])
    expect(edited.code, edited.stdout).toBe(0)
    expect(edited.json().detail.plan.join('\n')).toContain('series 1 on the secondary axis')
    const chart = (await parts(out)).get('xl/charts/chart1.xml')!
    expect(chart).toContain('<c:majorUnit val="50"/>')
    expect(chart.match(/<c:lineChart>/g)).toHaveLength(2)
    expect(chart).toMatch(/<c:valAx>(?:(?!<\/c:valAx>)[\s\S])*<c:axPos val="r"\/>/)
    expect(chart).toContain('<c:trendlineType val="linear"/>')
    const removed = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        seriesAxis: { '1': 'primary' },
        trendlines: { '0': 'none' },
      },
    ])
    expect(removed.code, removed.stdout).toBe(0)
    const back = (await parts(out)).get('xl/charts/chart1.xml')!
    expect(back.match(/<c:lineChart>/g)).toHaveLength(1)
    expect(back).not.toContain('<c:trendline>')
    const pie = await apply(out, [
      {
        op: 'editChart',
        chartPath: 'xl/charts/chart1.xml',
        chartType: 'pie',
        trendlines: { '0': 'linear' },
      },
    ])
    expect(pie.code).not.toBe(0)
  })

  it('editChart puts error bars on a series', async () => {
    const out = await book(tempDir())
    const bars = { type: 'percentage', value: 10 }
    const chartPath = 'xl/charts/chart1.xml'
    await apply(out, [{ op: 'addChart', chartType: 'column', dataRange: 'A1:C4' }])
    const edited = await apply(out, [{ op: 'editChart', chartPath, errorBars: { '1': bars } }])
    expect(edited.code, edited.stdout).toBe(0)
    expect(edited.json().detail.plan.join('\n')).toContain('series 1 percentage 10 error bars')
    const [first, second] = (await parts(out)).get(chartPath)!.match(/<c:ser>[^]*?<\/c:ser>/g)!
    expect(first).not.toContain('errBars')
    expect(second).toContain('<c:errValType val="percentage"/>')
  })

  it('editChart puts a moving average and a polynomial trendline on a series', async () => {
    const out = await book(tempDir())
    const chartPath = 'xl/charts/chart1.xml'
    await apply(out, [{ op: 'addChart', chartType: 'line', dataRange: 'A1:C4' }])
    const trendlines = {
      '0': { type: 'movingAverage', period: 2 },
      '1': { type: 'polynomial', order: 2, showEquation: true },
    }
    const edited = await apply(out, [{ op: 'editChart', chartPath, trendlines }])
    expect(edited.code, edited.stdout).toBe(0)
    expect(edited.json().detail.plan.join('\n')).toContain('series 0 movingAverage trendline')
    const [first, second] = (await parts(out)).get(chartPath)!.match(/<c:ser>[^]*?<\/c:ser>/g)!
    expect(first).toContain('<c:trendlineType val="movingAvg"/><c:period val="2"/>')
    expect(second).toContain('<c:trendlineType val="poly"/><c:order val="2"/>')
    const wrong = { '0': { type: 'polynomial', order: 9 } }
    expect((await apply(out, [{ op: 'editChart', chartPath, trendlines: wrong }])).code).not.toBe(0)
  })
})

it('addImage places a picture in a cell', async () => {
  const dir = tempDir()
  const out = await book(dir)
  const png = join(dir, 'logo.png')
  writeFileSync(png, PNG_1PX)
  const op = { op: 'addImage', path: png, anchorCell: 'B2', placement: 'inCell' }
  const r = await apply(out, [op])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect(r.json().detail.features).toMatchObject({ images: 1 })
  const p = await parts(out)
  const sheet = p.get('xl/worksheets/sheet1.xml')!
  expect(sheet).toMatch(/<c r="B2"[^>]* t="e" vm="1"><v>#VALUE!<\/v><\/c>/)
  expect(sheet).not.toContain('<drawing')
  expect(p.get('xl/richData/_rels/richValueRel.xml.rels')).toMatch(/media\/image\d+\.png/)
  const over = await apply(out, [op, { op: 'setCell', address: 'B2', value: 99 }])
  expect(over.json().message).toContain('places a picture')
})

it('addImage takes a picture of the workbook into a cell and out of one', async () => {
  const dir = tempDir()
  const out = await book(dir)
  const png = join(dir, 'logo.png')
  writeFileSync(png, PNG_1PX)
  const features = async () =>
    (await run(['sheet', 'read', out, '--json'])).json().detail.features as {
      visuals: { id: string; kind: string; anchor: string }[]
      cellPictures: string[]
    }
  expect((await apply(out, [{ op: 'addImage', path: png, anchorCell: 'E2' }])).code).toBe(0)
  const [visual] = (await features()).visuals
  const into = await apply(out, [
    { op: 'addImage', path: `visual:${visual!.id}`, anchorCell: 'B2', placement: 'inCell' },
    { op: 'deleteVisual', visualId: visual!.id },
  ])
  expect(into.code, into.stdout + into.stderr).toBe(0)
  expect(await features()).toMatchObject({ visuals: [], cellPictures: ['B2'] })
  // named as the file has it, also after an op that moves the cells
  const outOf = await apply(out, [
    { op: 'insertRows', row: 1, count: 1 },
    { op: 'addImage', path: 'cell:b2', anchorCell: 'D3' },
    { op: 'clearCell', address: 'B3' },
  ])
  expect(outOf.code, outOf.stdout + outOf.stderr).toBe(0)
  expect(await features()).toMatchObject({
    visuals: [{ kind: 'image', anchor: 'D3' }],
    cellPictures: [],
  })
  for (const [path, said] of [
    ['cell:A1', 'no picture in cell A1 of the sheet'],
    ['visual:v9', 'no picture "v9"'],
  ]) {
    const missing = await apply(out, [{ op: 'addImage', path, anchorCell: 'C2' }])
    expect(missing.code).not.toBe(0)
    expect(missing.json().message).toContain(said)
  }
  // a merged cell takes it in its first cell; a sheet of the batch had no picture before it
  const { id } = (await features()).visuals[0]!
  const merged = await apply(out, [
    { op: 'mergeCells', range: 'E6:G6' },
    { op: 'addImage', path: `visual:${id}`, anchorCell: 'F6', placement: 'inCell' },
  ])
  expect(merged.code, merged.stdout + merged.stderr).toBe(0)
  expect(await features()).toMatchObject({ cellPictures: ['E6'] })
  expect((await apply(out, [{ op: 'addImage', path: 'cell:$E$6', anchorCell: 'A9' }])).code).toBe(0)
})

describe('gladoffice sheet read: features and --formats', () => {
  it('reports panes, filter, merges, charts and cell formats', async () => {
    const dir = tempDir()
    const out = await book(dir)
    expect(
      (
        await apply(out, [
          { op: 'formatRange', range: 'A1:C1', format: { bold: true, fillColor: '#FFFF00' } },
          { op: 'formatRange', range: 'B2:C4', format: { numberFormat: '#,##0.00' } },
          { op: 'mergeCells', range: 'B4:C4' },
          { op: 'setColWidth', column: 'A', widthPx: 140 },
          { op: 'setRowHeight', row: 1, heightPoints: 30 },
          { op: 'setFreeze', rows: 1, columns: 0 },
          { op: 'setFilter', range: 'A1:C4' },
          { op: 'addChart', chartType: 'line', dataRange: 'A1:C4', title: 'Trend' },
          { op: 'setHyperlink', address: 'A2', target: 'https://example.com' },
          { op: 'setNote', address: 'A3', text: 'note' },
        ])
      ).code,
    ).toBe(0)
    const plain = await run(['sheet', 'read', out, '--json'])
    expect(plain.code).toBe(0)
    expect(plain.json().detail.features).toMatchObject({
      frozen: { rows: 1, columns: 0 },
      filter: 'A1:C4',
      merges: ['B4:C4'],
      charts: [{ title: 'Trend', types: ['lineChart'], series: 2 }],
      hyperlinks: 1,
      notes: 1,
    })
    expect(plain.json().detail.formats).toBeUndefined()

    // a range outside the used area still reports the sheet's features
    const beyond = await run(['sheet', 'read', out, '--range', 'H40:J42', '--json'])
    expect(beyond.code).toBe(0)
    expect(beyond.json().detail.rows).toEqual([
      [null, null, null],
      [null, null, null],
      [null, null, null],
    ])
    expect(beyond.json().detail.features).toMatchObject({
      filter: 'A1:C4',
      frozen: { rows: 1, columns: 0 },
    })

    const rich = await run(['sheet', 'read', out, '--formats', '--json'])
    expect(rich.code).toBe(0)
    const d = rich.json().detail
    expect(d.formats.A1).toMatchObject({ bold: true, fillColor: '#FFFF00' })
    expect(d.formats.B2).toMatchObject({ numberFormat: '#,##0.00' })
    expect(d.formats.A2).toBeUndefined()
    expect(d.columnWidths.A).toBe(140)
    expect(d.rowHeights['1']).toBe(30)
  })
})

describe('gladoffice sheet apply --ops: pivots, sparklines, print setup', () => {
  const SALES = [
    ['region', 'product', 'amount'],
    ['North', 'A', 10],
    ['South', 'B', 20],
    ['North', 'B', 5],
    ['West', 'A', 7],
  ]

  it('adds a pivot table: baked cells plus the native definition, cache and records', async () => {
    const dir = tempDir()
    const out = await book(dir, SALES)
    const r = await apply(out, [
      {
        op: 'addPivot',
        sourceRange: 'A1:C5',
        targetCell: 'E1',
        rowFields: 'region',
        values: [{ field: 'amount', agg: 'sum', numFmt: '#,##0.00' }],
        name: 'ByRegion',
      },
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.features).toMatchObject({ pivots: 1 })
    const p = await parts(out)
    const definition = p.get('xl/pivotTables/pivotTable1.xml')!
    expect(definition).toContain('name="ByRegion"')
    expect(definition).toContain('<location ref="E1:F5"')
    expect(p.get('xl/pivotCache/pivotCacheDefinition1.xml')).toContain('sheet="sales"')
    expect(p.get('xl/pivotCache/pivotCacheRecords1.xml')).toContain('count="4"')
    expect(p.get('xl/workbook.xml')).toContain('<pivotCaches>')
    expect(p.get('[Content_Types].xml')).toContain('pivotTable+xml')
    const sheet = p.get('xl/worksheets/sheet1.xml')!
    expect(sheet).toMatch(/<c r="F2"[^>]*>\s*<v>15<\/v>/)
    expect(sheet).toMatch(/<c r="F5"[^>]*>\s*<v>42<\/v>/)
    const read = await run(['sheet', 'read', out, '--range', 'E1:F5', '--json'])
    expect(read.json().detail.rows).toEqual([
      ['region', 'Sum of amount'],
      ['North', 15],
      ['South', 20],
      ['West', 7],
      ['Grand Total', 42],
    ])
    expect(read.json().detail.features.pivots).toEqual(['E1:F5'])

    const overlap = await apply(out, [
      {
        op: 'addPivot',
        sourceRange: 'A1:C5',
        targetCell: 'F3',
        rowFields: 'product',
        values: [{ field: 'amount', agg: 'count' }],
      },
    ])
    expect(overlap.code).toBe(1)
    expect(overlap.json().message).toContain('overlap pivot "ByRegion"')
    const occupied = await apply(out, [
      {
        op: 'addPivot',
        sourceRange: 'A1:C5',
        targetCell: 'B3',
        rowFields: 'product',
        values: [{ field: 'amount', agg: 'count' }],
      },
    ])
    expect(occupied.code).toBe(1)
    expect(occupied.json().message).toContain('overlap its source')
    const badField = await apply(out, [
      {
        op: 'addPivot',
        sourceRange: 'A1:C5',
        targetCell: 'H1',
        rowFields: 'nope',
        values: [{ field: 'amount', agg: 'sum' }],
      },
    ])
    expect(badField.code).toBe(1)
    expect(badField.json().message).toContain('"nope" is not a source header')
  })

  it('places a pivot with a column field on another sheet and refuses a sheet born in the batch', async () => {
    const dir = tempDir()
    const out = await book(dir, SALES)
    expect((await apply(out, [{ op: 'addSheet', name: 'Summary' }])).code).toBe(0)
    const r = await apply(out, [
      {
        op: 'addPivot',
        sourceRange: 'A1:C5',
        targetSheet: 'Summary',
        targetCell: 'A1',
        rowFields: 'region',
        columnField: 'product',
        values: [{ field: 'amount', agg: 'sum' }],
      },
    ])
    expect(r.code).toBe(0)
    const p = await parts(out)
    expect(p.get('xl/pivotTables/pivotTable1.xml')).toContain('<colFields count="1">')
    const summary = p.get('xl/worksheets/sheet2.xml')!
    // the caption row Excel writes above the column items (sheets-agent.md, Pivot cells)
    expect(summary).toMatch(/<c r="B3"[^>]*>\s*<v>10<\/v>/)
    expect(summary).toMatch(/<c r="D3"[^>]*>\s*<v>15<\/v>/)
    const read = await run(['sheet', 'read', out, '--sheet', 'Summary', '--json'])
    expect(read.json().detail.rows[0]).toEqual(['Sum of amount', 'product', null, null])
    expect(read.json().detail.rows[1]).toEqual(['region', 'A', 'B', 'Grand Total'])
    expect(read.json().detail.rows[2]).toEqual(['North', 10, 5, 15])

    const born = await apply(out, [
      { op: 'addSheet', name: 'Later' },
      {
        op: 'addPivot',
        sourceRange: 'A1:C5',
        targetSheet: 'Later',
        targetCell: 'A1',
        rowFields: 'region',
        values: [{ field: 'amount', agg: 'sum' }],
      },
    ])
    expect(born.code).toBe(1)
    expect(born.json().message).toMatch(/sheet not found: Later|added in this batch/)
  })

  it('adds sparklines and print setup: titles, header/footer and manual breaks', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['name', 'q1', 'q2', 'q3'],
      ['a', 1, 2, 3],
      ['b', 3, 2, 1],
    ])
    const r = await apply(out, [
      { op: 'addSparkline', dataRange: 'B2:D3', type: 'column', color: '#FF0000' },
      {
        op: 'setPageSetup',
        printTitles: '1:1',
        header: { center: 'Quarterly' },
        footer: { right: 'Page &P of &N' },
        rowBreaks: [2],
      },
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.features).toMatchObject({ sparklines: 2, page_setup: 1 })
    const p = await parts(out)
    const sheet = p.get('xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<x14:sparklineGroup displayEmptyCellsAs="gap" type="column">')
    expect(sheet).toContain("<xm:f>'sales'!$B$2:$D$2</xm:f><xm:sqref>E2</xm:sqref>")
    expect(sheet).toContain('<xm:sqref>E3</xm:sqref>')
    expect(sheet).toContain('<x14:colorSeries rgb="FFFF0000"/>')
    expect(sheet).toContain('<oddHeader>&amp;CQuarterly</oddHeader>')
    expect(sheet).toContain('<oddFooter>&amp;RPage &amp;P of &amp;N</oddFooter>')
    expect(sheet).toContain(
      '<rowBreaks count="1" manualBreakCount="1"><brk id="2" max="16383" man="1"/>',
    )
    expect(p.get('xl/workbook.xml')).toMatch(/_xlnm\.Print_Titles"[^>]*>'?sales'?!\$1:\$1</)

    const twice = await apply(out, [{ op: 'addSparkline', dataRange: 'B2:D2', type: 'line' }])
    expect(twice.code).toBe(1)
    expect(twice.json().message).toContain('already has a sparkline')
  })

  it('refuses a sparkline range past 200 rows instead of dropping the rest', async () => {
    const dir = tempDir()
    const rows = Array.from({ length: 201 }, (_, i) => [`r${i}`, i, i + 1])
    const out = await book(dir, [['name', 'q1', 'q2'], ...rows])
    const r = await apply(out, [{ op: 'addSparkline', dataRange: 'B2:C202', type: 'line' }])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('spans 201 rows; one op writes at most 200 sparklines')
    const ok = await apply(out, [{ op: 'addSparkline', dataRange: 'B2:C201', type: 'line' }])
    expect(ok.code).toBe(0)
    expect(ok.json().detail.features).toMatchObject({ sparklines: 200 })
    expect((await parts(out)).get('xl/worksheets/sheet1.xml')).toContain(
      '<xm:sqref>D201</xm:sqref>',
    )
  })

  it('refuses a pivot target holding formulas and source formulas set in the same batch', async () => {
    const dir = tempDir()
    const out = await book(dir, SALES)
    expect((await apply(out, [{ op: 'setFormula', address: 'F3', formula: '=C2*2' }])).code).toBe(0)
    const pivot = {
      op: 'addPivot',
      sourceRange: 'A1:C5',
      targetCell: 'E1',
      rowFields: 'region',
      values: [{ field: 'amount', agg: 'sum' }],
    }
    const onFormula = await apply(out, [pivot])
    expect(onFormula.code).toBe(1)
    expect(onFormula.json().message).toContain('would overwrite 1 non-empty cell(s) (F3)')
    const sameBatch = await apply(out, [
      { op: 'setFormula', address: 'C6', formula: '=C2+C3' },
      { ...pivot, sourceRange: 'A1:C6', targetCell: 'H1' },
    ])
    expect(sameBatch.code).toBe(1)
    expect(sameBatch.json().message).toContain(
      'the source has formulas (C6) and this batch edits cells (sales!C6)',
    )
    // a precedent edited in the batch: the engine would evaluate the formula against the old input
    expect((await apply(out, [{ op: 'setFormula', address: 'C5', formula: '=B5*0' }])).code).toBe(0)
    const precedent = await apply(out, [
      { op: 'setCell', address: 'B5', value: 3 },
      { ...pivot, targetCell: 'H1' },
    ])
    expect(precedent.code).toBe(1)
    expect(precedent.json().message).toContain(
      'the source has formulas (C5) and this batch edits cells (sales!B5)',
    )
  })

  it('convertToValues keeps later ops pinned to their own index', async () => {
    const dir = tempDir()
    const out = await book(dir, SALES)
    // no formulas in the range: the op is dropped from the batch, the rest must not shift
    const r = await apply(
      out,
      [
        { op: 'convertToValues', range: 'C2:C5' },
        { op: 'setCell', address: 'E1', value: 'ok' },
        { op: 'setCell', sheet: 'Nope', address: 'A1', value: 'x' },
      ],
      ['--mode', 'best-effort'],
    )
    expect(r.code).toBe(0)
    expect(r.json().status).toBe('partial')
    expect(r.json().detail.failures).toEqual([expect.objectContaining({ index: 2, op: 'setCell' })])
    expect(r.json().detail.batch).toMatchObject({ total: 3, applied: 2, failed: 1 })
    // a malformed convertToValues is pinned too, so best effort can drop just that op
    const bad = await apply(
      out,
      [
        { op: 'setCell', address: 'E2', value: 'still ok' },
        { op: 'convertToValues', range: 'not-a-range' },
      ],
      ['--mode', 'best-effort'],
    )
    expect(bad.code).toBe(0)
    expect(bad.json().detail.failures).toEqual([
      expect.objectContaining({ index: 1, op: 'convertToValues' }),
    ])
  })

  it('aggregates source formulas by their computed results', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['region', 'qty', 'price', 'amount'],
      ['North', 2, 5, '=B2*C2'],
      ['South', 4, 5, '=B3*C3'],
      ['North', 1, 5, '=B4*C4'],
    ])
    const pivot = {
      op: 'addPivot',
      sourceRange: 'A1:D4',
      targetCell: 'F1',
      rowFields: 'region',
      values: [{ field: 'amount', agg: 'sum' }],
    }
    const r = await apply(out, [pivot])
    expect(r.code).toBe(0)
    const sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toMatch(/<c r="G2"[^>]*>\s*<v>15<\/v>/)
    expect(sheet).toMatch(/<c r="G3"[^>]*>\s*<v>20<\/v>/)
    expect(sheet).toMatch(/<c r="G4"[^>]*>\s*<v>35<\/v>/)

    expect((await apply(out, [{ op: 'setFormula', address: 'D3', formula: '=B3/0' }])).code).toBe(0)
    const broken = await apply(out, [{ ...pivot, targetCell: 'J1' }])
    expect(broken.code).toBe(1)
    expect(broken.json().message).toContain('source formula(s) D3 evaluate to an error')
  })

  it('convertToValues freezes formula results and keeps error formulas', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['a', 'b', 'total'],
      [2, 3, '=A2*B2'],
      [4, 0, '=A3/B3'],
    ])
    const r = await apply(out, [{ op: 'convertToValues', range: 'C2:C3' }])
    expect(r.code).toBe(0)
    expect(r.json().warnings?.[0]?.message).toContain('evaluate to an error')
    const sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<c r="C2"')
    expect(sheet).not.toMatch(/<c r="C2"[^>]*>\s*<f>/)
    expect(sheet).toMatch(/<c r="C3"[^>]*>\s*<f>A3\/B3<\/f>/)
    const read = await run(['sheet', 'read', out, '--range', 'C2:C2', '--json'])
    expect(read.json().detail.rows).toEqual([[6]])
    expect(read.json().detail.formulas ?? {}).toEqual({})
    // edits after the convert are fine: the frozen value is the one the convert saw
    const later = await book(tempDir(), [
      ['a', 'b', 'total'],
      [2, 3, '=A2*B2'],
    ])
    const r2 = await apply(later, [
      { op: 'convertToValues', range: 'C2:C2' },
      { op: 'setCell', address: 'A2', value: 10 },
    ])
    expect(r2.code).toBe(0)
    const read2 = await run(['sheet', 'read', later, '--range', 'A2:C2', '--json'])
    expect(read2.json().detail.rows).toEqual([[10, 3, 6]])
    // an earlier convert's own writes are the engine's results, not edits a later convert could miss
    const twice = await book(tempDir(), [
      ['a', 'b', 'total', 'double'],
      [2, 3, '=A2*B2', '=C2*2'],
    ])
    const r3 = await apply(twice, [
      { op: 'convertToValues', range: 'C2:C2' },
      { op: 'convertToValues', range: 'D2:D2' },
    ])
    expect(r3.code).toBe(0)
    const read3 = await run(['sheet', 'read', twice, '--range', 'C2:D2', '--json'])
    expect(read3.json().detail.rows).toEqual([[6, 12]])
    expect(read3.json().detail.formulas ?? {}).toEqual({})
    // but a frozen cell rewritten before the next convert is an edit again
    const rewritten = await book(tempDir(), [
      ['a', 'b', 'total', 'double'],
      [2, 3, '=A2*B2', '=C2*2'],
    ])
    const r4 = await apply(rewritten, [
      { op: 'convertToValues', range: 'C2:C2' },
      { op: 'setCell', address: 'C2', value: 100 },
      { op: 'convertToValues', range: 'D2:D2' },
    ])
    expect(r4.code).toBe(1)
    expect(r4.json().message).toContain(
      'ops[2] (convertToValues): earlier ops in this batch edit cells (sales!C2)',
    )
  })

  it('convertToValues refuses cells edited earlier in the same batch', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['a', 'b', 'total'],
      [2, 3, '=A2*B2'],
    ])
    // the engine evaluates from the file: a precedent edited in the batch would freeze a stale result
    const precedent = await apply(out, [
      { op: 'setCell', address: 'A2', value: 10 },
      { op: 'convertToValues', range: 'C2:C2' },
    ])
    expect(precedent.code).toBe(1)
    expect(precedent.json().message).toContain(
      'ops[1] (convertToValues): earlier ops in this batch edit cells (sales!A2)',
    )
    // a formula written in the batch is invisible to the engine too
    const written = await apply(out, [
      { op: 'setFormula', address: 'C3', formula: '=A2+B2' },
      { op: 'convertToValues', range: 'C2:C3' },
    ])
    expect(written.code).toBe(1)
    expect(written.json().message).toContain('edit cells (sales!C3)')
    const sheet = (await parts(out)).get('xl/worksheets/sheet1.xml')!
    expect(sheet).toMatch(/<c r="C2"[^>]*>\s*<f>A2\*B2<\/f>/)
  })
})
