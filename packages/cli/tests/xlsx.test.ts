// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { RECALC_CELL_CAP, isoDateSerial, recalcBands } from '../src/formats/xlsx'
import { run, tempDir } from './helpers'

async function part(path: string, name: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(path))
  return zip.file(name)!.async('string')
}

describe('gladoffice create --type xlsx / sheet', () => {
  it('names ignored workbook, sheet and date fields', async () => {
    const dir = tempDir()
    const table = join(dir, 'table.json')
    const sheet = {
      name: 'Log',
      colWidths: [12],
      columns: [],
      formats: [],
      charts: [],
      validation: {},
      rows: [[{ date: '2026-01-15', colour: 'red' }]],
    }
    writeFileSync(table, JSON.stringify({ title: 'Budget', sheets: [sheet] }))
    const r = await run([
      'create',
      '--type',
      'xlsx',
      '--from',
      table,
      '--out',
      join(dir, 't.xlsx'),
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    for (const field of [
      'title',
      'sheets[0].colWidths',
      'columns',
      'formats',
      'charts',
      'validation',
      'Log!A1.colour',
    ])
      expect(r.json().warnings).toContainEqual(
        expect.objectContaining({ code: 'unknown_field', message: expect.stringContaining(field) }),
      )
    expect(JSON.stringify(r.json().warnings)).toContain('setColWidth')
  })

  it('builds a workbook from a JSON table with formulas', async () => {
    const dir = tempDir()
    const table = join(dir, 'table.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['item', 'qty'],
        ['Apple', 2],
        ['Pear', 3],
        ['Total', '=SUM(B2:B3)'],
      ]),
    )
    const out = join(dir, 'table.xlsx')
    const r = await run(['create', '--type', 'xlsx', '--from', table, '--out', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ sheets: 1, cells: 8, formulas: 1 })
    // a created workbook stores the engine's formula values (spreadsheet.md, A brand-new
    // CLI workbook gets the engine's values), and Excel still computes on open
    expect(r.json().detail).toMatchObject({ cached_values: false, engine_values: 1 })
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toMatch(/<f>SUM\(B2:B3\)<\/f><v>5<\/v>/)
    expect(sheet).toContain('Apple')
    expect(await part(out, 'xl/workbook.xml')).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
    expect(await part(out, 'xl/styles.xml')).toContain('<cellXfs')
  })

  it('a created workbook with --header counts its engine values; an escaped formula gets none', async () => {
    const dir = tempDir()
    const table = join(dir, 'table.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['n', 'twice', 'literal'],
        [4, '=A2*2', '="_x0041_"'],
      ]),
    )
    const out = join(dir, 'made.xlsx')
    const r = await run([
      'create',
      '--type',
      'xlsx',
      '--from',
      table,
      '--out',
      out,
      '--header',
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ formulas: 2, engine_values: 1 })
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toMatch(/<f>A2\*2<\/f><v>8<\/v>/)
    // the vendored engine would compute "_x005F_x0041_"
    expect(sheet).toContain('<f>"_x005F_x0041_"</f></c>')
  })

  it('reads back values, formulas and evaluated results', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    writeFileSync(table, JSON.stringify([[1, 2, '=A1+B1']]))
    const out = join(dir, 't.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
    const r = await run(['sheet', 'read', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail.rows[0]).toEqual([1, 2, 3])
    expect(r.json().detail.formulas).toEqual({ C1: '=A1+B1' })
    const ranged = await run(['sheet', 'read', out, '--range', 'B1:C1', '--json'])
    expect(ranged.json().detail.rows[0]).toEqual([2, 3])
    expect(ranged.json().detail.range).toBe('B1:C1')
  })

  it('creates multi-sheet workbooks and imports csv with numeric cells', async () => {
    const dir = tempDir()
    const multi = join(dir, 'multi.json')
    writeFileSync(
      multi,
      JSON.stringify({
        sheets: [
          { name: 'Data', rows: [['a', 1]] },
          { name: 'Notes', rows: [['hello']] },
        ],
      }),
    )
    const out = join(dir, 'multi.xlsx')
    const r = await run(['create', '--type', 'xlsx', '--from', multi, '--out', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail.sheets).toBe(2)
    const wb = await part(out, 'xl/workbook.xml')
    expect(wb).toContain('name="Data"')
    expect(wb).toContain('name="Notes"')

    const csv = join(dir, 'sales.csv')
    writeFileSync(csv, 'region,amount\nEast,10.5\nWest,7\n')
    const csvOut = join(dir, 'sales.xlsx')
    const c = await run(['create', '--type', 'xlsx', '--from', csv, '--out', csvOut, '--json'])
    expect(c.code).toBe(0)
    expect(c.json().detail).toMatchObject({ sheets: 1, cells: 6 })
    expect(await part(csvOut, 'xl/workbook.xml')).toContain('name="sales"')
    expect(await part(csvOut, 'xl/worksheets/sheet1.xml')).toContain('<v>10.5</v>')
  })

  it('sheet read opens a CSV as the app does: quotes, line breaks in a cell, scripts and numbers', async () => {
    const dir = tempDir()
    const csv = join(dir, 'contacts.csv')
    const before = 'id,name,city,amount\n1,"O\'Brien, Pat",北京,12.5\n2,"two\nlines",القاهرة,-3\n'
    writeFileSync(csv, before)
    const r = await run(['sheet', 'read', csv, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.sheet).toBe('contacts')
    expect(r.json().detail.rows).toEqual([
      ['id', 'name', 'city', 'amount'],
      [1, "O'Brien, Pat", '北京', 12.5],
      [2, 'two\nlines', 'القاهرة', -3],
    ])
    // reading never rewrites the CSV
    expect(readFileSync(csv, 'utf8')).toBe(before)
    const stats = await run(['sheet', 'read', csv, '--stats', '--json'])
    expect(stats.code, stats.stdout).toBe(0)
  })

  it.each([
    [
      'a comments part named by an absolute path (openpyxl)',
      (sheet: string) =>
        sheet.replace('</sheetData>', '<row r="9"><c r="C9"><f>1+1</f></c></row></sheetData>'),
      (rels: string) =>
        rels.replace(
          '</Relationships>',
          '<Relationship Id="rIdC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="/xl/comments/comment1.xml"/></Relationships>',
        ),
    ],
  ])(
    'a workbook the formula engine cannot load (%s) still reads and converts, with its cached values',
    async (_kind, patchSheet, patchRels) => {
      const dir = tempDir()
      const table = join(dir, 't.json')
      writeFileSync(
        table,
        JSON.stringify([
          ['n', 'label'],
          [1, 'one'],
          [2, 'two'],
        ]),
      )
      const out = join(dir, 'book.xlsx')
      expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
      const zip = await JSZip.loadAsync(readFileSync(out))
      const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
      zip.file('xl/worksheets/sheet1.xml', patchSheet(sheet))
      const relsPath = 'xl/worksheets/_rels/sheet1.xml.rels'
      const rels =
        (await zip.file(relsPath)?.async('string')) ??
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
      zip.file(relsPath, patchRels(rels))
      zip.file(
        'xl/comments/comment1.xml',
        '<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>a</author></authors><commentList><comment ref="A1" authorId="0"><text><t>note</t></text></comment></commentList></comments>',
      )
      writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))

      const read = await run(['sheet', 'read', out, '--json'])
      expect(read.code, read.stdout).toBe(0)
      expect(read.json().detail.rows[1]).toEqual([1, 'one', null])
      expect(read.json().detail.formulas.C9).toMatch(/^=/)
      // the formula without a cached value is left empty, and the read says why
      expect(read.json().detail.not_evaluated).toMatchObject({ cells: 1 })
      const codes = (r: { warnings?: { code: string }[] }) => r.warnings?.map((w) => w.code)
      expect(codes(read.json())).toEqual(['formula_not_evaluated'])
      const csv = join(dir, 'book.csv')
      const converted = await run(['convert', out, '--to', 'csv', '--out', csv, '--json'])
      expect(converted.code, converted.stdout).toBe(0)
      expect(readFileSync(csv, 'utf8')).toContain('2,two')
      expect(converted.json().detail.not_evaluated).toMatchObject({ cells: 1 })
      expect(codes(converted.json())).toEqual(['formula_not_evaluated'])
    },
  )

  it.each([
    [
      'columns hidden without a width',
      (sheet: string) =>
        sheet.replace('<sheetData>', '<cols><col min="2" max="2" hidden="1"/></cols><sheetData>'),
    ],
    [
      'rows and cells without their address',
      (sheet: string) => sheet.replace(/<(row|c) r="[A-Z]*\d+"/g, '\n<$1'),
    ],
  ])('the formulas of a workbook with %s are evaluated', async (_kind, patch) => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    const rows = [
      ['item', 'qty', 'price', 'total'],
      ['A', 10, 3, '=B2*C2'],
    ]
    writeFileSync(table, JSON.stringify(rows))
    const out = join(dir, 'book.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    const patched = patch(sheet)
    expect(patched).not.toBe(sheet)
    zip.file('xl/worksheets/sheet1.xml', patched)
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.json().detail.rows, read.stdout).toEqual([rows[0], ['A', 10, 3, 30]])
    expect(read.json().warnings ?? []).toEqual([])
  })

  // a workbook with an array formula gets no recomputed result (spreadsheet.md): it reads and
  // converts with the values it stores, a formula without one left empty
  it('a workbook with a legacy array formula reads and converts, the array cell keeping its stored value', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['n', 'label'],
        [1, 'one'],
        [2, 'two'],
      ]),
    )
    const out = join(dir, 'book.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    zip.file(
      'xl/worksheets/sheet1.xml',
      sheet.replace(
        '</sheetData>',
        '<row r="9"><c r="C9"><f t="array" ref="C9">SUM(A2:A3)</f><v>3</v></c><c r="D9"><f>C9*10</f></c></row></sheetData>',
      ),
    )
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))

    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail.rows[1]).toEqual([1, 'one', null, null])
    expect(read.json().detail.formulas.C9).toMatch(/^=/)
    expect(read.json().detail.rows[8]).toEqual([null, null, 3, null])
    expect(read.json().detail.not_evaluated).toBeUndefined()
    expect(read.json().warnings.map((w: { code: string }) => w.code)).toEqual([
      'array_formulas_not_recomputed',
    ])
    const csv = join(dir, 'book.csv')
    const converted = await run(['convert', out, '--to', 'csv', '--out', csv, '--json'])
    expect(converted.code, converted.stdout).toBe(0)
    expect(readFileSync(csv, 'utf8')).toContain('2,two')
  })

  it('derives a valid sheet name from a file stem Excel would reject', async () => {
    const dir = tempDir()
    const csv = join(dir, "'data[final]:v2'.csv")
    writeFileSync(csv, 'a,b\n1,2\n')
    const out = join(dir, 'data.xlsx')
    const c = await run(['create', '--type', 'xlsx', '--from', csv, '--out', out, '--json'])
    expect(c.code).toBe(0)
    expect(await part(out, 'xl/workbook.xml')).toContain('name="data_final__v2"')
    const conv = await run([
      'convert',
      csv,
      '--to',
      'xlsx',
      '--out',
      join(dir, 'conv.xlsx'),
      '--json',
    ])
    expect(conv.code).toBe(0)
    expect(conv.json().detail.sheet).toBe('data_final__v2')
  })

  it('types ISO dates, honours sep= and --decimal, and --header freezes and filters', async () => {
    const dir = tempDir()
    const csv = join(dir, 'orders.csv')
    writeFileSync(csv, 'sep=;\nday;amount;code\n2024-01-01;1.234,5;007\n2024-01-02 09:30;7;x\n')
    const out = join(dir, 'orders.xlsx')
    const r = await run([
      'create',
      '--type',
      'xlsx',
      '--from',
      csv,
      '--out',
      out,
      '--decimal',
      'comma',
      '--header',
      '--json',
    ])
    expect(r.code).toBe(0)
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).not.toContain('sep=')
    expect(sheet).toMatch(/<c r="A2" s="\d+"><v>45292<\/v><\/c>/)
    expect(sheet).toMatch(/<c r="A3" s="\d+"><v>45293\.39583333/)
    expect(sheet).toContain('<v>1234.5</v>')
    // text cells are shared strings, as Sheets' CSV open writes them
    expect(await part(out, 'xl/sharedStrings.xml')).toContain('>007<')
    expect(sheet).toMatch(/<pane [^>]*ySplit="1"/)
    expect(sheet).toContain('<autoFilter ref="A1:C3"')
    const styles = await part(out, 'xl/styles.xml')
    expect(styles).toContain('yyyy-mm-dd')
    expect(styles).toContain('yyyy-mm-dd hh:mm')
    // convert's names: the older "," is refused with them
    const old = await run([
      'create',
      '--type',
      'xlsx',
      '--from',
      csv,
      '--out',
      join(dir, 'old.xlsx'),
      '--decimal',
      ',',
    ])
    expect(old.code).toBe(1)
    expect(old.stderr + old.stdout).toContain('auto, point, comma')
    expect(isoDateSerial('2024-02-30')).toBeUndefined()
    expect(isoDateSerial('2024-01-01T12:00:00')).toEqual({
      serial: 45292.5,
      format: 'yyyy-mm-dd hh:mm:ss',
    })
  })

  it('gives the day numbers Excel shows for early 1900 and none before', () => {
    const serial = (date: string) => isoDateSerial(date)?.serial
    expect(serial('1900-01-01')).toBe(1)
    expect(serial('1900-02-28 12:00')).toBe(59.5)
    // 60 is 29 February 1900, a day only Excel knows
    expect(serial('1900-03-01')).toBe(61)
    expect(serial('1899-12-31')).toBeUndefined()
  })

  it('create --type xlsx writes a { "date" } cell as a date and refuses any other object', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    const out = join(dir, 't.xlsx')
    const create = async (cell: unknown) => {
      writeFileSync(
        table,
        JSON.stringify({
          sheets: [
            {
              name: 'Log',
              rows: [
                ['day', 'as text'],
                [cell, '2026-01-15'],
              ],
            },
          ],
        }),
      )
      return run(['create', '--type', 'xlsx', '--from', table, '--out', out, '--force', '--json'])
    }
    expect((await create({ date: '2026-01-15' })).code).toBe(0)
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toMatch(/<c r="A2" s="\d+"><v>46037<\/v><\/c>/)
    expect(sheet).toMatch(/<c r="B2"[^>]* t="(?:s|inlineStr)"/)
    expect(await part(out, 'xl/styles.xml')).toContain('yyyy-mm-dd')
    for (const bad of [{ date: '15/01/2026' }, { date: '2026-02-30' }, { value: 1 }, [1]]) {
      const refused = (await create(bad)).json()
      expect(refused.code, JSON.stringify(bad)).toBe('invalid_argument')
      expect(refused.message).toContain('Log!A2')
      expect(refused.message).toContain('{ "date": "2026-01-15" }')
    }
    const early = (await create({ date: '1865-04-14' })).json()
    expect(early.code).toBe('invalid_argument')
    expect(early.message).toContain('from 1900-01-01 on; write an earlier one as text')
    expect((await run(['guide', 'sheets'])).stdout).toContain('2026-01-15 is 46037')
  })

  it('sheet apply writes values, formulas and styles into an existing workbook', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    writeFileSync(table, JSON.stringify([['x', 'y']]))
    const out = join(dir, 't.xlsx')
    await run(['create', '--type', 'xlsx', '--from', table, '--out', out])
    const cells = join(dir, 'cells.json')
    writeFileSync(
      cells,
      JSON.stringify([
        { cell: 'A2', value: 10 },
        { cell: 'B2', value: 32 },
        { cell: 'C2', formula: 'A2+B2', style: { bold: true } },
        { cell: 'A1', style: { fillColor: '#FFFF00' } },
      ]),
    )
    const applied = await run(['sheet', 'apply', out, '--cells', cells, '--json'])
    expect(applied.code).toBe(0)
    expect(applied.json().detail).toMatchObject({ cells: 4, formulas: 1 })
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.json().detail.rows[1]).toEqual([10, 32, 42])
    expect(read.json().detail.rows[0][0]).toBe('x')
    const styles = await part(out, 'xl/styles.xml')
    expect(styles).toContain('FFFF00')
    expect(styles).toContain('<b/>')

    const bad = join(dir, 'bad.json')
    writeFileSync(bad, JSON.stringify([{ cell: 'A1', value: 1, sheet: 'Nope' }]))
    const r = await run(['sheet', 'apply', out, '--cells', bad, '--json'])
    expect(r.code).toBe(1)
    expect(r.json().detail.sheets).toEqual(['t'])
  })

  it('writes theme colors and pattern fills and reads them back', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    writeFileSync(table, JSON.stringify([['a', 'b', 'c', 'd']]))
    const out = join(dir, 'theme.xlsx')
    await run(['create', '--type', 'xlsx', '--from', table, '--out', out])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'formatRange', range: 'A1', format: { fillColor: 'accent1+40%', fontColor: 'lt1' } },
        {
          op: 'formatRange',
          range: 'B1',
          format: { fill: { pattern: 'lightGray', fg: { theme: 'accent2' }, bg: '#FFFFFF' } },
        },
        {
          op: 'formatRange',
          range: 'C1',
          format: {
            fill: {
              gradient: {
                angle: 90,
                stops: [
                  { position: 0, color: 'accent1' },
                  { position: 1, color: '#FFFFFF' },
                ],
              },
            },
          },
        },
        { op: 'formatRange', range: 'D1', format: { fillColor: 'nope' } },
      ]),
    )
    const rejected = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
    expect(rejected.code).toBe(1)
    writeFileSync(ops, JSON.stringify(JSON.parse(readFileSync(ops, 'utf8')).slice(0, 3)))
    const applied = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
    expect(applied.code).toBe(0)
    const styles = await part(out, 'xl/styles.xml')
    expect(styles).toContain('<fgColor theme="4" tint="0.4"/>')
    expect(styles).toContain('<color theme="0"/>')
    expect(styles).toContain(
      '<patternFill patternType="lightGray"><fgColor theme="5"/><bgColor rgb="FFFFFFFF"/></patternFill>',
    )
    expect(styles).toContain(
      '<gradientFill degree="90"><stop position="0"><color theme="4"/></stop>',
    )
    expect(styles).not.toContain('8EA9DB')

    const read = await run(['sheet', 'read', out, '--formats', '--json'])
    expect(read.code).toBe(0)
    const formats = read.json().detail.formats
    expect(formats.A1).toMatchObject({
      fontColor: '#FFFFFF',
      fontColorTheme: { theme: 'lt1' },
      fill: { pattern: 'solid', fg: { theme: 'accent1', tint: 0.4 } },
    })
    expect(formats.A1.fillColor).toBe(formats.A1.fill.fg.rgb)
    expect(formats.A1.fillColor).toMatch(/^#8[EF]A[9A]D[BC]$/)
    expect(formats.B1).toMatchObject({
      fill: {
        pattern: 'lightGray',
        fg: { rgb: '#ED7D31', theme: 'accent2' },
        bg: { rgb: '#FFFFFF' },
      },
    })
    expect(formats.C1.fill.gradient).toMatchObject({
      angle: 90,
      stops: [
        { position: 0, color: { theme: 'accent1' } },
        { position: 1, color: { rgb: '#FFFFFF' } },
      ],
    })
    // B1 and C1 keep the Normal font (theme="1" in every Excel stylesheet): no font color echoed
    expect(formats.B1.fontColorTheme).toBeUndefined()
    expect(formats.C1.fontColor).toBeUndefined()
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'formatRange',
          range: 'D1',
          format: {
            fill: {
              gradient: {
                type: 'path',
                left: 0.5,
                right: 0.5,
                top: 0.25,
                bottom: 0.75,
                stops: [
                  { position: 0, color: '#FFFFFF' },
                  { position: 1, color: 'accent6-25%' },
                ],
              },
            },
          },
        },
      ]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops, '--json'])).code).toBe(0)
    const again = await run(['sheet', 'read', out, '--formats', '--json'])
    expect(again.json().detail.formats.D1.fill.gradient).toMatchObject({
      type: 'path',
      left: 0.5,
      right: 0.5,
      top: 0.25,
      bottom: 0.75,
      stops: [{ color: { rgb: '#FFFFFF' } }, { color: { theme: 'accent6', tint: -0.25 } }],
    })
  })

  it('flattens theme colors to rgb when the workbook has no theme part', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    writeFileSync(table, JSON.stringify([['a']]))
    const out = join(dir, 'notheme.xlsx')
    await run(['create', '--type', 'xlsx', '--from', table, '--out', out])
    const zip = await JSZip.loadAsync(readFileSync(out))
    expect(zip.file('xl/theme/theme1.xml')).not.toBeNull()
    zip.remove('xl/theme/theme1.xml')
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'formatRange', range: 'A1', format: { fillColor: 'accent1+40%' } }]),
    )
    const applied = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
    expect(applied.code).toBe(0)
    expect(applied.json().warnings).toMatchObject([{ code: 'theme_colors_flattened' }])
    const styles = await part(out, 'xl/styles.xml')
    expect(styles).not.toContain('theme="4"')
    expect(styles).toMatch(/<fgColor rgb="FF8[EF]A[9A]D[BC]"\/>/)
  })

  it('reports usage errors for missing inputs', async () => {
    const dir = tempDir()
    expect((await run(['create', '--type', 'xlsx', '--out', join(dir, 'x.xlsx')])).code).toBe(1)
    const notTable = join(dir, 'x.json')
    writeFileSync(notTable, '{"nope":1}')
    expect(
      (await run(['create', '--type', 'xlsx', '--from', notTable, '--out', join(dir, 'y.xlsx')]))
        .code,
    ).toBe(1)
    expect((await run(['sheet', 'nope', 'a.xlsx'])).code).toBe(1)
  })

  it('splits recalc reads into bands under the engine cap', () => {
    const one = recalcBands({ startRow: 3, endRow: 10, startColumn: 0, endColumn: 4 })
    expect(one).toEqual([{ startRow: 3, endRow: 10, startColumn: 0, endColumn: 4 }])
    // 600 rows × 100 columns = 60k cells → 200-row bands
    const bands = recalcBands({ startRow: 0, endRow: 599, startColumn: 0, endColumn: 99 })
    expect(bands).toHaveLength(3)
    expect(bands[0]).toEqual({ startRow: 0, endRow: 199, startColumn: 0, endColumn: 99 })
    expect(bands[2]!.endRow).toBe(599)
    for (const b of bands) {
      expect((b.endRow - b.startRow + 1) * (b.endColumn - b.startColumn + 1)).toBeLessThanOrEqual(
        RECALC_CELL_CAP,
      )
    }
    // wider than the cap: column bands too
    const wide = recalcBands({ startRow: 0, endRow: 0, startColumn: 0, endColumn: 25_000 })
    expect(wide).toHaveLength(2)
    expect(wide[1]).toEqual({ startRow: 0, endRow: 0, startColumn: 20_000, endColumn: 25_000 })
  })

  it('reads a wide window with uncached formulas without hitting the recalc cap', async () => {
    const dir = tempDir()
    const rows = Array.from({ length: 220 }, (_, r) => [r, `=A${r + 1}*2`])
    const table = join(dir, 'wide.json')
    writeFileSync(table, JSON.stringify(rows))
    const out = join(dir, 'wide.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
    // strip the cached values so read has to evaluate every formula in its window
    const zip = await JSZip.loadAsync(readFileSync(out))
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    zip.file('xl/worksheets/sheet1.xml', sheet.replace(/(<f>[^<]*<\/f>)<v>[^<]*<\/v>/g, '$1'))
    writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer' }))
    const r = await run(['sheet', 'read', out, '--range', 'A1:ZZ220', '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail.rows[219][1]).toBe(438)
  })
})

describe('gladoffice sheet read: --cols, --max-rows, --where, --stats', () => {
  async function book(dir: string): Promise<string> {
    const table = join(dir, 'r.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['name', 'qty', 'price', 'total'],
        ['Apple', 2, 1.5, '=B2*C2'],
        ['Pear', 3, 2, '=B3*C3'],
        ['Fig', null, 4, '=B4/0'],
        ['Sum', '=SUM(B2:B4)', null, '=SUM(D2:D3)'],
      ]),
    )
    const xlsx = join(dir, 'r.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', xlsx])).code).toBe(0)
    return xlsx
  }

  it('--cols keeps only the named columns and labels them', async () => {
    const xlsx = await book(tempDir())
    const r = await run(['sheet', 'read', xlsx, '--cols', 'A,C:D', '--json'])
    expect(r.code).toBe(0)
    const d = r.json().detail
    expect(d.columns).toEqual(['A', 'C', 'D'])
    expect(d.rows[1]).toEqual(['Apple', 1.5, 3])
    expect(Object.keys(d.formulas)).toEqual(['D2', 'D3', 'D4', 'D5'])
    expect(d.range).toBe('A1:D5')
    const outside = await run(['sheet', 'read', xlsx, '--range', 'A1:B5', '--cols', 'D', '--json'])
    expect(outside.code).toBe(1)
    expect(outside.json().code).toBe('out_of_range')
    const bad = await run(['sheet', 'read', xlsx, '--cols', 'A;B', '--json'])
    expect(bad.code).toBe(1)
    expect(bad.json().code).toBe('invalid_argument')
  })

  it('--max-rows stops early and says how to continue', async () => {
    const xlsx = await book(tempDir())
    const r = await run(['sheet', 'read', xlsx, '--max-rows', '2', '--json'])
    expect(r.code).toBe(0)
    const d = r.json().detail
    expect(d.rows).toHaveLength(2)
    expect(d).toMatchObject({ rowsShown: 2, rowsTotal: 5, truncated: true, range: 'A1:D2' })
    expect(Object.keys(d.formulas)).toEqual(['D2'])
    expect(d.note).toBe('2 of 5 rows shown; continue with --range A3:D5')
    const page = await run(['sheet', 'read', xlsx, '--range', 'A2:D5', '--max-rows', '2', '--json'])
    expect(page.json().detail).toMatchObject({ range: 'A2:D3', rowsShown: 2, rowsTotal: 4 })
    expect(page.json().detail.note).toBe('2 of 4 rows shown; continue with --range A4:D5')
    const text = await run(['sheet', 'read', xlsx, '--max-rows', '2'])
    expect(text.stdout.trim().split('\n').at(-1)).toContain('2 of 5 rows shown')
    const whole = await run(['sheet', 'read', xlsx, '--json'])
    expect(whole.json().detail).toMatchObject({ rowsShown: 5, rowsTotal: 5, truncated: false })
    expect(whole.json().detail.note).toBeUndefined()
    expect((await run(['sheet', 'read', xlsx, '--max-rows', 'x', '--json'])).code).toBe(1)
  })

  it('a sheet wider than 100 columns says which columns were not read, also for --where and --stats', async () => {
    const dir = tempDir()
    const table = join(dir, 'wide.json')
    const row = Array.from({ length: 120 }, (_, i) => i + 1)
    // the only error is in DP2, past the hundredth column (CV)
    writeFileSync(table, JSON.stringify([row, [...row.slice(0, 119), '=1/0']]))
    const xlsx = join(dir, 'wide.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', xlsx])).code).toBe(0)
    const read = async (...args: string[]) =>
      (await run(['sheet', 'read', xlsx, ...args, '--json'])).json()
    const note = '100 of 120 columns shown; continue with --range CW1:DP2'
    const whole = await read()
    expect(whole.detail).toMatchObject({ range: 'A1:CV2', truncated: true, note })
    expect(whole.detail).toMatchObject({ columnsShown: 100, columnsTotal: 120 })
    const errors = await read('--where', 'error')
    expect(errors.summary).toContain('0 error cells in 100 of 120 columns')
    expect(errors.detail.note).toBe(note)
    expect((await read('--stats')).summary).toContain('0 errors in 100 of 120 columns')
    expect((await read('--where', 'error', '--max-rows', '1')).summary).toContain(
      '0 error cells in 100 of 120 columns and 1 of 2 rows',
    )
    // the range the note gives reads the rest, and columns named with --cols are the ones asked for
    const rest = await read('--where', 'error', '--range', 'CW1:DP2')
    expect(rest.summary).toMatch(/: 1 error cells$/)
    expect(rest.detail.note).toBeUndefined()
    // also past the hundredth: read up to the last one named
    for (const cols of ['A:DP', 'A,DP'])
      expect((await read('--where', 'error', '--cols', cols)).detail).toMatchObject({
        matches: 1,
        cells: [{ ref: 'DP2' }],
      })
    expect((await read('--cols', 'A,DP')).detail).toMatchObject({
      columns: ['A', 'DP'],
      rows: [
        [1, 120],
        [1, expect.anything()],
      ],
    })
    // the statistics are the whole read's, whatever columns are named
    const stats = await read('--stats', '--cols', 'A')
    expect(stats.summary).toContain('0 errors in 100 of 120 columns')
    const some = await read('--where', 'error', '--cols', 'A:B')
    expect(some.summary).toMatch(/: 0 error cells$/)
    expect(some.detail.note).toBeUndefined()
  })

  it('--where lists one kind of cell without the row grid', async () => {
    const xlsx = await book(tempDir())
    const formulas = (await run(['sheet', 'read', xlsx, '--where', 'formula', '--json'])).json()
    expect(formulas.detail.rows).toBeUndefined()
    expect(formulas.detail.matches).toBe(5)
    expect(formulas.detail.cells[0]).toEqual({ ref: 'D2', value: 3, formula: '=B2*C2' })
    const errors = (await run(['sheet', 'read', xlsx, '--where', 'error', '--json'])).json()
    expect(errors.detail.cells.map((c: { ref: string }) => c.ref)).toEqual(['D4'])
    expect(errors.detail.cells[0].value).toBe('#DIV/0!')
    expect(errors.summary).toContain('1 error cells')
    const empty = (await run(['sheet', 'read', xlsx, '--where', 'empty', '--json'])).json()
    expect(empty.detail.cells.map((c: { ref: string }) => c.ref)).toEqual(['B4', 'C5'])
    const text = (
      await run(['sheet', 'read', xlsx, '--where', 'text', '--cols', 'A', '--json'])
    ).json()
    expect(text.detail.matches).toBe(5)
    const numbers = (
      await run(['sheet', 'read', xlsx, '--where', 'number', '--range', 'B2:C3', '--json'])
    ).json()
    expect(numbers.detail.matches).toBe(4)
    const capped = (
      await run(['sheet', 'read', xlsx, '--where', 'empty', '--max-rows', '4', '--json'])
    ).json().detail
    expect(capped.note).toBe('4 of 5 rows shown; continue with --range A5:D5')
    const typo = await run(['sheet', 'read', xlsx, '--where', 'formlua', '--json'])
    expect(typo.code).toBe(1)
    expect(typo.json()).toMatchObject({
      code: 'invalid_argument',
      suggestion: 'did you mean --where formula',
    })
  })

  it('--stats counts the sheet instead of listing it', async () => {
    const xlsx = await book(tempDir())
    const r = await run(['sheet', 'read', xlsx, '--stats', '--json'])
    expect(r.code).toBe(0)
    const d = r.json().detail
    expect(d.rows).toBeUndefined()
    expect(d.formulas).toBeUndefined()
    expect(d.stats).toMatchObject({
      sheets: [{ name: 'r', rows: 5, columns: 4 }],
      usedRange: 'A1:D5',
      scanned: 'A1:D5',
      rows: 5,
      columns: 4,
      nonEmpty: 18,
      formulas: 5,
      errors: 1,
      numbers: 9,
      text: 8,
      booleans: 0,
      merges: 0,
    })
    expect(d.features).toBeDefined()
    expect(r.json().summary).toContain('18 non-empty cells, 5 formulas, 1 errors')
  })
})

describe('gladoffice convert xlsx → csv', () => {
  it('writes the active sheet as displayed text with a BOM', async () => {
    const dir = tempDir()
    const table = join(dir, 'table.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['item', 'qty', 'note'],
        ['Apple, red', 2, 'say "hi"'],
        ['Pear', 3, true],
        ['Total', '=SUM(B2:B3)', null],
      ]),
    )
    const xlsx = join(dir, 'table.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', xlsx])).code).toBe(0)
    const r = await run(['convert', xlsx, '--to', 'csv', '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ sheet: 'table', sheets: 1, formulas: 1 })
    const text = readFileSync(join(dir, 'table.csv'), 'utf-8')
    expect(text.charCodeAt(0)).toBe(0xfeff)
    expect(text.slice(1)).toBe(
      'item,qty,note\r\n"Apple, red",2,"say ""hi"""\r\nPear,3,TRUE\r\nTotal,5,\r\n',
    )
    const missing = await run([
      'convert',
      xlsx,
      '--to',
      'csv',
      '--sheet',
      'Nope',
      '--force',
      '--json',
    ])
    expect(missing.code).toBe(1)
    expect(missing.json().detail.sheets).toEqual(['table'])
  })
})

describe('sheet guard rails', () => {
  async function book(dir: string, rows: unknown[][]): Promise<string> {
    const table = join(dir, 'b.json')
    writeFileSync(table, JSON.stringify(rows))
    const xlsx = join(dir, 'b.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', xlsx])).code).toBe(0)
    return xlsx
  }

  it('refuses cell addresses beyond the sheet limits and malformed ranges as usage errors', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [['a'], [1]])
    const cells = join(dir, 'cells.json')
    writeFileSync(cells, JSON.stringify([{ cell: 'ZZZZ99999', value: 1 }]))
    const bad = await run(['sheet', 'apply', xlsx, '--cells', cells, '--json'])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toContain('ZZZZ99999')
    expect((await run(['sheet', 'read', xlsx, '--range', 'ZZZ', '--json'])).code).toBe(1)
    const beyond = await run(['sheet', 'read', xlsx, '--range', 'D50:E51', '--json'])
    expect(beyond.code).toBe(0)
    expect(beyond.json().detail.rows).toEqual([
      [null, null],
      [null, null],
    ])
  })

  it('applies ops in order, so a sort followed by a replace sees the sorted sheet', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [['name'], ['c'], ['a'], ['b']])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'sortRange', range: 'A1:A4', byColumn: 'A', order: 'asc', hasHeader: true },
        { op: 'findReplace', range: 'A1:A4', find: 'c', replace: 'gamma' },
      ]),
    )
    expect((await run(['sheet', 'apply', xlsx, '--ops', ops, '--json'])).code).toBe(0)
    const r = await run(['sheet', 'read', xlsx, '--range', 'A1:A4', '--json'])
    expect(r.json().detail.rows.map((row: unknown[]) => row[0])).toEqual([
      'name',
      'a',
      'b',
      'gamma',
    ])
  })

  it('a replace that finds nothing warns, and the batch goes on', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [['name'], ['c']])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'noSuchOp' },
        { op: 'findReplace', range: 'A1:A2', find: 'zebra', replace: 'x' },
        { op: 'findReplace', range: 'A1:A2', find: 'name', replace: 'title' },
      ]),
    )
    const r = await run(['sheet', 'apply', xlsx, '--ops', ops, '--mode', 'best-effort', '--json'])
    expect(r.json().detail.batch).toMatchObject({ applied: 1, failed: 1, noop: 1 })
    expect(r.json().warnings).toEqual([
      {
        code: 'op_no_change',
        message: expect.stringMatching(
          /^op 1 \(findReplace\): 0 replaced: no text in A1:A2 holds "zebra"/,
        ),
      },
    ])
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'findReplace', range: 'A1:A2', find: 'zebra', replace: 'x' }]),
    )
    expect((await run(['sheet', 'apply', xlsx, '--ops', ops])).code).toBe(0)
    const read = await run(['sheet', 'read', xlsx, '--json'])
    expect(read.stdout).toContain('title')
  })

  it('sortRange moves row-local formulas with their rows and refuses cross-row ones', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [
      ['region', 'q1', 'q2', 'q3', 'total', 'share'],
      ['North', 10, 20, 30, '=SUM(B2:D2)', '=E2/$H$1'],
      ['South', 40, 50, 60, '=SUM(B3:D3)', '=E3/$H$1'],
      ['East', 1, 2, 3, '=SUM(B4:D4)', '=E4/$H$1'],
      ['West', 5, 5, 5, '=SUM(B5:D5)', '=E5/$H$1'],
    ])
    const sort = join(dir, 'sort.json')
    writeFileSync(
      sort,
      JSON.stringify([
        { op: 'sortRange', range: 'A1:F5', byColumn: 'E', order: 'desc', hasHeader: true },
      ]),
    )
    const r = await run(['sheet', 'apply', xlsx, '--ops', sort, '--json'])
    expect(r.json().warnings).toBeUndefined()
    expect(r.code).toBe(0)
    expect(r.json().detail.plan).toEqual(['Sort A1:F5 by E (desc), formulas moved with their rows'])
    const read = await run(['sheet', 'read', xlsx, '--range', 'A2:F5', '--json'])
    const d = read.json().detail
    expect(d.rows.map((row: unknown[]) => [row[0], row[4]])).toEqual([
      ['South', 150],
      ['North', 60],
      ['West', 15],
      ['East', 6],
    ])
    expect(d.formulas).toMatchObject({ E2: '=SUM(B2:D2)', E3: '=SUM(B3:D3)', F2: '=E2/$H$1' })

    // a running total refers to the row above: sorting would break it
    const running = await book(tempDir(), [
      ['n', 'sum'],
      [3, '=A2'],
      [1, '=B2+A3'],
      [2, '=B3+A4'],
    ])
    const sortRunning = join(dir, 'sort2.json')
    writeFileSync(
      sortRunning,
      JSON.stringify([
        { op: 'sortRange', range: 'A1:B4', byColumn: 'A', order: 'asc', hasHeader: true },
      ]),
    )
    const refused = await run(['sheet', 'apply', running, '--ops', sortRunning, '--json'])
    expect(refused.code).toBe(1)
    expect(refused.json().message).toContain('B3')
    expect(refused.json().message).toContain('another row')
  })

  it('sortRange with thenBy moves row-local formulas with their rows headless', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [
      ['region', 'q1', 'q2', 'total'],
      ['West', 1, 2, '=SUM(B2:C2)'],
      ['East', 5, 5, '=SUM(B3:C3)'],
      ['West', 4, 5, '=SUM(B4:C4)'],
      ['East', 1, 1, '=SUM(B5:C5)'],
    ])
    const sort = join(dir, 'sort.json')
    writeFileSync(
      sort,
      JSON.stringify([
        {
          op: 'sortRange',
          range: 'A1:D5',
          byColumn: 'A',
          order: 'asc',
          thenBy: [{ column: 'D', order: 'desc' }],
          hasHeader: true,
        },
      ]),
    )
    const r = await run(['sheet', 'apply', xlsx, '--ops', sort, '--json'])
    expect(r.code).toBe(0)
    const read = await run(['sheet', 'read', xlsx, '--range', 'A2:D5', '--json'])
    const d = read.json().detail
    expect(d.rows.map((row: unknown[]) => [row[0], row[3]])).toEqual([
      ['East', 10],
      ['East', 2],
      ['West', 9],
      ['West', 3],
    ])
    expect(d.formulas).toMatchObject({ D2: '=SUM(B2:C2)', D5: '=SUM(B5:C5)' })
  })

  it('names fields beside ops in --cells', async () => {
    const dir = tempDir()
    const file = await book(dir, [[1]])
    const cells = join(dir, 'cells.json')
    writeFileSync(cells, JSON.stringify({ ops: [{ cell: 'A1', value: 2 }], extra: true }))
    const r = await run(['sheet', 'apply', file, '--cells', cells, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings).toMatchObject([
      { code: 'unknown_field', message: expect.stringContaining('extra') },
    ])
  })

  it('cells write literal text with type text and refuse unknown fields', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [['a'], [1]])
    const cells = join(dir, 'cells.json')
    writeFileSync(cells, JSON.stringify([{ cell: 'A3', value: '=not a formula', type: 'text' }]))
    expect((await run(['sheet', 'apply', xlsx, '--cells', cells, '--json'])).code).toBe(0)
    const read = await run(['sheet', 'read', xlsx, '--range', 'A3', '--json'])
    expect(read.json().detail.rows).toEqual([['=not a formula']])
    expect(read.json().detail.formulas ?? {}).toEqual({})
    writeFileSync(cells, JSON.stringify([{ cell: 'A3', value: 2, style: { colour: '#ff0000' } }]))
    const bad = await run(['sheet', 'apply', xlsx, '--cells', cells, '--json'])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toContain('style.colour')
    // formatRange's names work too, as the tool says
    writeFileSync(
      cells,
      JSON.stringify([{ cell: 'A3', value: 2, style: { horizontalAlign: 'center' } }]),
    )
    expect((await run(['sheet', 'apply', xlsx, '--cells', cells, '--json'])).code).toBe(0)
    const centred = await run(['sheet', 'read', xlsx, '--range', 'A3', '--formats', '--json'])
    expect(centred.json().detail.formats.A3).toMatchObject({ horizontalAlign: 'center' })
    // a formula pointing at a missing sheet is reported at once
    writeFileSync(cells, JSON.stringify([{ cell: 'B3', value: '=Nosheet!A1*2' }]))
    const missing = await run(['sheet', 'apply', xlsx, '--cells', cells, '--json'])
    expect(missing.code).toBe(0)
    expect(JSON.stringify(missing.json().warnings)).toContain('#REF!')
    writeFileSync(cells, JSON.stringify([{ cell: 'A3', vlaue: 2 }]))
    const typo = await run(['sheet', 'apply', xlsx, '--cells', cells, '--json'])
    expect(typo.code).toBe(1)
    expect(typo.json().message).toContain('did you mean "value"')
  })

  it('sheet apply rejects an unknown op field with the closest one', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [['a'], [1]])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'formatRange', range: 'A1', format: { bold: true }, colour: 'red' }]),
    )
    const r = await run(['sheet', 'apply', xlsx, '--ops', ops, '--json'])
    expect(r.code).toBe(1)
    expect(r.json().detail.failures[0]).toMatchObject({
      index: 0,
      code: 'unknown_field',
      field: 'colour',
    })
    expect(r.json().message).toContain('colour')
    const nested = join(dir, 'nested.json')
    writeFileSync(
      nested,
      JSON.stringify([
        { op: 'formatRange', range: 'A1', format: { bold: true, fontColour: '#ff0000' } },
      ]),
    )
    const n = await run(['sheet', 'apply', xlsx, '--ops', nested, '--json'])
    expect(n.code).toBe(1)
    expect(n.json().message).toContain('fontColour')
    expect(n.json().detail.failures[0]).toMatchObject({
      field: 'format.fontColour',
      did_you_mean: 'format.fontColor',
    })
  })

  it('needs --force to write --out over another existing file, but edits in place freely', async () => {
    const dir = tempDir()
    const xlsx = await book(dir, [['a'], [1]])
    const other = join(dir, 'other.xlsx')
    writeFileSync(other, 'not really a workbook')
    const cells = join(dir, 'cells.json')
    writeFileSync(cells, JSON.stringify([{ cell: 'A2', value: 2 }]))
    const refused = await run(['sheet', 'apply', xlsx, '--cells', cells, '--out', other, '--json'])
    expect(refused.code).toBe(2)
    expect(refused.json().message).toContain('use --force')
    expect(readFileSync(other, 'utf-8')).toBe('not really a workbook')
    expect(
      (await run(['sheet', 'apply', xlsx, '--cells', cells, '--out', other, '--force'])).code,
    ).toBe(0)
    expect((await run(['sheet', 'apply', xlsx, '--cells', cells])).code).toBe(0)
  })
})

describe('formula cache policy', () => {
  it('marks spill formulas as dynamic arrays and never caches #NAME?', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    writeFileSync(
      table,
      JSON.stringify([
        [1, 2, 3],
        ['=FILTER(A1:C1,A1:C1>1)', '=SUM(A1:C1)'],
      ]),
    )
    const out = join(dir, 't.xlsx')
    const r = await run(['create', '--type', 'xlsx', '--from', table, '--out', out, '--json'])
    expect(r.code).toBe(0)
    // FILTER is not in the local engine: named, and written without a value
    expect(r.json().warnings.map((w: { code: string }) => w.code)).toEqual(['formulas_not_cached'])
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toMatch(
      /<c r="A2"[^>]*\bcm="1"[^>]*><f t="array" ref="A2">_xlfn\._xlws\.FILTER\(/,
    )
    expect(sheet).not.toContain('#NAME?')
    expect(sheet).not.toContain('<v>6</v>')
    expect(await part(out, 'xl/metadata.xml')).toContain('name="XLDAPR"')
    expect(await part(out, '[Content_Types].xml')).toContain('/xl/metadata.xml')
    expect(await part(out, 'xl/_rels/workbook.xml.rels')).toContain('Target="metadata.xml"')
    const read = await run(['sheet', 'read', out, '--json'])
    expect(read.code).toBe(0)
  })
})

describe('package validity', () => {
  /// Duplicate Relationship Ids or Override PartNames are invalid under the Open
  /// Packaging Conventions, and Excel opens such a workbook only after repairing it.
  async function expectSingleStylesPart(out: string): Promise<void> {
    const rels = await part(out, 'xl/_rels/workbook.xml.rels')
    const ids = [...rels.matchAll(/\bId="([^"]+)"/g)].map((m) => m[1])
    expect(ids).toEqual([...new Set(ids)])
    expect([...rels.matchAll(/\bType="[^"]*\/relationships\/styles"/g)].length).toBe(1)

    const types = await part(out, '[Content_Types].xml')
    const names = [...types.matchAll(/\bPartName="([^"]+)"/g)].map((m) => m[1])
    expect(names).toEqual([...new Set(names)])
    expect(names.filter((name) => name === '/xl/styles.xml')).toEqual(['/xl/styles.xml'])

    expect(await part(out, 'xl/styles.xml')).toContain('<cellXfs')
  }

  it('writes the styles part once in a new workbook', async () => {
    const dir = tempDir()
    const table = join(dir, 'table.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['item', 'qty'],
        ['Apple', 2],
      ]),
    )
    const out = join(dir, 'table.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
    await expectSingleStylesPart(out)
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toMatch(/<c r="A2"[^>]*><is><t[^>]*>Apple<\/t>/)
    expect(sheet).toMatch(/<c r="B2"[^>]*><v>2<\/v><\/c>/)
  })

  it('writes the styles part once in a multi-sheet workbook', async () => {
    const dir = tempDir()
    const multi = join(dir, 'multi.json')
    writeFileSync(
      multi,
      JSON.stringify({
        sheets: [
          { name: 'Data', rows: [['a', 1]] },
          { name: 'Notes', rows: [['hello']] },
        ],
      }),
    )
    const out = join(dir, 'multi.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', multi, '--out', out])).code).toBe(0)
    await expectSingleStylesPart(out)
    const workbook = await part(out, 'xl/workbook.xml')
    expect([...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1])).toEqual([
      'Data',
      'Notes',
    ])
    expect(await part(out, 'xl/worksheets/sheet1.xml')).toContain('<v>1</v>')
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toMatch(/<t[^>]*>hello<\/t>/)
  })
})

it('sheet read --stats and info mark the hidden sheets', async () => {
  const book = join(__dirname, '../../../fixtures/sheets/07-multi-sheets-hidden-tabs.xlsx')
  const stats = await run(['sheet', 'read', book, '--stats', '--json'])
  const info = await run(['info', book, '--json'])
  for (const sheets of [stats.json().detail.stats.sheets, info.json().detail.sheets]) {
    const hidden = (sheets as { name: string; hidden?: boolean }[]).filter((s) => 'hidden' in s)
    expect(hidden.length).toBeGreaterThan(0)
    expect(hidden.length).toBeLessThan(sheets.length)
    expect(hidden.every((s) => s.hidden === true)).toBe(true)
  }
})
