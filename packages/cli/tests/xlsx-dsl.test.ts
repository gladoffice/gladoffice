// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { patchToStyleEdit } from '../src/formats/xlsx-dsl'
import { run, tempDir } from './helpers'
import { book, cells } from './xlsx-helpers'

async function part(path: string, name: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(path))
  return zip.file(name)!.async('string')
}

describe('gladoffice sheet apply --ops (workbook DSL)', () => {
  // docs/spec/editors/spreadsheet.md, Limits
  it('a replace that makes a cell longer than Excel takes names the cell and writes nothing', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a'.repeat(20_000)]])
    const before = readFileSync(out)
    const ops = join(dir, 'ops.json')
    const replace = { op: 'findReplace', sheet: 'table', range: 'A1:A1', find: 'a', replace: 'bb' }
    writeFileSync(ops, JSON.stringify([replace]))
    const result = await run(['sheet', 'apply', out, '--ops', ops])
    expect(result.code).not.toBe(0)
    expect(`${result.stdout}${result.stderr}`).toMatch(/table!A1: Excel holds at most 32,767/)
    expect(readFileSync(out).equals(before)).toBe(true)
  })

  it('setCell writes a string starting with "=" as a formula unless type is text', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a', 1]])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'setCell', sheet: 'table', address: 'C1', value: '=B1*2' },
        { op: 'setCell', sheet: 'table', address: 'D1', value: '=B1*2', type: 'text' },
      ]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops])).code).toBe(0)
    const sheet = await cells(out, 'xl/worksheets/sheet1.xml')
    expect(sheet.get('C1')?.formula).toBe('B1*2')
    expect(sheet.get('D1')).toEqual({ value: '=B1*2' })
  })

  it('runs content, format and layout ops through the in-memory workbook and saves them', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['item', 'qty', 'price'],
      ['Apple', 2, 1.5],
      ['Pear', 3, 2],
    ])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'setRange',
          sheet: 'table',
          range: 'D1:D3',
          values: [['total'], ['=B2*C2'], ['=B3*C3']],
        },
        {
          op: 'formatRange',
          sheet: 'table',
          range: 'A1:D1',
          format: { bold: true, fillColor: '#FFFF00', horizontalAlign: 'center' },
        },
        { op: 'findReplace', sheet: 'table', range: 'A1:A3', find: 'Pear', replace: 'Plum' },
        { op: 'mergeCells', sheet: 'table', range: 'A5:D5' },
        { op: 'setColWidth', sheet: 'table', column: 'A', widthPx: 140 },
        { op: 'setRowHeight', sheet: 'table', row: 1, heightPoints: 24 },
      ]),
    )
    const dry = await run(['sheet', 'apply', out, '--ops', ops, '--dry-run', '--json'])
    expect(dry.code).toBe(0)
    expect(dry.json().detail.cells).toBeGreaterThan(0)
    const before = readFileSync(out)

    const r = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
    expect(r.code).toBe(0)
    expect(readFileSync(out).equals(before)).toBe(false)
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toContain('<f>B2*C2</f>')
    expect(sheet).toContain('Plum')
    expect(sheet).not.toContain('Pear')
    expect(sheet).toContain('<mergeCell ref="A5:D5"/>')
    expect(sheet).toMatch(/<col [^>]*min="1" max="1" [^>]*width="20"/)
    expect(sheet).toMatch(/<row r="1"[^>]* ht="24"/)
    const styles = await part(out, 'xl/styles.xml')
    expect(styles).toContain('FFFF00')
    expect(styles).toContain('<b/>')
    const read = await run(['sheet', 'read', out, '--range', 'D1:D3', '--json'])
    expect(read.json().detail.rows.map((r: unknown[]) => r[0])).toEqual(['total', 3, 6])
  })

  it('handles structural and sheet ops without diffing shifted cells', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['a', 'b'],
      [1, 2],
    ])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
        { op: 'addSheet', name: 'Notes' },
        { op: 'renameSheet', sheet: 'table', name: 'Data' },
      ]),
    )
    const r = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ cells: 0, structural: 1, sheets_changed: 2 })
    const wb = await part(out, 'xl/workbook.xml')
    expect(wb).toContain('name="Data"')
    expect(wb).toContain('name="Notes"')
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toContain('<row r="2"')
    expect(sheet).toMatch(/<c r="A2"[^>]*>/)
  })

  it('takes the source sheet of a copy by name', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['item', 'qty'],
      ['Apple', 2],
    ])
    const add = join(dir, 'add.json')
    writeFileSync(add, JSON.stringify([{ op: 'addSheet', name: 'Notes' }]))
    expect((await run(['sheet', 'apply', out, '--ops', add, '--json'])).code).toBe(0)
    const copy = join(dir, 'copy.json')
    writeFileSync(
      copy,
      JSON.stringify([
        { op: 'copyRange', sheet: 'Notes', sourceSheet: 'table', source: 'A1:B2', target: 'A1' },
      ]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', copy, '--json'])).code).toBe(0)
    const notes = await part(out, 'xl/worksheets/sheet2.xml')
    expect(notes).toMatch(/<c r="A2"[^>]*>/)
    expect(notes).toMatch(/<c r="B2"[^>]*><v>2<\/v>/)
    const guide = await run(['guide', 'sheets', 'copyRange'])
    expect(guide.stdout).toContain('sourceSheet?')
    expect(guide.stdout).not.toContain('sourceSheetId')
  })

  it('moves a block to another place and empties its old cells', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['a', 1],
      ['b', 2],
    ])
    const ops = join(dir, 'move.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'moveRange', sheet: 'table', source: 'A1:B2', target: 'D4' }]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops])).code).toBe(0)
    const sheet = await cells(out, 'xl/worksheets/sheet1.xml')
    expect(sheet.get('D4')).toEqual({ value: 'a' })
    expect(sheet.get('E5')).toEqual({ value: 2 })
    expect(sheet.get('A1')?.value ?? null).toBeNull()
    expect(sheet.get('B2')?.value ?? null).toBeNull()
  })

  it('pastes transposed and refuses Paste Special formats headless', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['a', 1],
      ['b', 2],
    ])
    const ops = join(dir, 'paste.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'copyRange', sheet: 'table', source: 'A1:B2', target: 'D1', transpose: true },
      ]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops])).code).toBe(0)
    const sheet = await cells(out, 'xl/worksheets/sheet1.xml')
    expect(sheet.get('E1')).toEqual({ value: 'b' })
    expect(sheet.get('D2')).toEqual({ value: 1 })
    const formats = join(dir, 'formats.json')
    writeFileSync(
      formats,
      JSON.stringify([
        { op: 'copyRange', sheet: 'table', source: 'A1:B2', target: 'D1', paste: 'formats' },
      ]),
    )
    const r = await run(['sheet', 'apply', out, '--ops', formats, '--json'])
    expect(r.code).toBe(4)
    expect(r.json().message).toContain("with paste 'formats' is not available headless")
  })

  it('removes duplicate rows headless and moves the kept rows up', async () => {
    const dir = tempDir()
    const out = await book(dir, [
      ['name', 'qty'],
      ['Ann', 1],
      ['ann', 1],
      ['Bob', 2],
    ])
    const ops = join(dir, 'dedupe.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'removeDuplicates', sheet: 'table', range: 'A1:B4', hasHeader: true }]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops])).code).toBe(0)
    const sheet = await cells(out, 'xl/worksheets/sheet1.xml')
    expect(sheet.get('A3')).toEqual({ value: 'Bob' })
    expect(sheet.get('B3')).toEqual({ value: 2 })
    expect(sheet.get('A4')).toBeUndefined()
  })

  it('applies a gallery cell style headless as its format patches', async () => {
    const dir = tempDir()
    const out = await book(dir, [['ok']])
    const ops = join(dir, 'style.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'applyCellStyle', sheet: 'table', range: 'A1', style: 'good' }]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops])).code).toBe(0)
    const styles = await part(out, 'xl/styles.xml')
    expect(styles).toContain('C6EFCE')
    expect(styles).toContain('006100')
  })

  it('colors a sheet tab headless and removes the color', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    const color = join(dir, 'tab.json')
    writeFileSync(color, JSON.stringify([{ op: 'setTabColor', sheet: 'table', color: '#ff0000' }]))
    expect((await run(['sheet', 'apply', out, '--ops', color])).code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet1.xml')).toMatch(
      /<sheetPr\b[^>]*>\s*<tabColor rgb="FFFF0000"\/>/,
    )
    const clear = join(dir, 'untab.json')
    writeFileSync(clear, JSON.stringify([{ op: 'setTabColor', sheet: 'table', color: null }]))
    expect((await run(['sheet', 'apply', out, '--ops', clear])).code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet1.xml')).not.toContain('tabColor')
  })

  it('protects and unprotects the workbook structure headless', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    const lock = join(dir, 'lock.json')
    writeFileSync(lock, JSON.stringify([{ op: 'protectWorkbook', protected: true }]))
    expect((await run(['sheet', 'apply', out, '--ops', lock])).code).toBe(0)
    expect(await part(out, 'xl/workbook.xml')).toMatch(/<workbookProtection[^>]*lockStructure="1"/)
    const unlock = join(dir, 'unlock.json')
    writeFileSync(unlock, JSON.stringify([{ op: 'protectWorkbook', protected: false }]))
    expect((await run(['sheet', 'apply', out, '--ops', unlock])).code).toBe(0)
    expect(await part(out, 'xl/workbook.xml')).not.toContain('lockStructure="1"')
  })

  it('refuses editor-only ops with the reason and points to the app', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a,b']])
    // textToColumns, groupRows/groupCols and subtotal run headless (xlsx-headless-ops.test.ts)
    for (const op of [
      { op: 'insertCells', sheet: 'table', range: 'A1', shift: 'right' },
      { op: 'deleteCells', sheet: 'table', range: 'A1', shift: 'up' },
      { op: 'setAllowEditRanges', sheet: 'table', ranges: [] },
    ]) {
      const ops = join(dir, `${op.op}.json`)
      writeFileSync(ops, JSON.stringify([op]))
      const r = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
      // the app runs it: unavailable, needing the app, runnable in the open tab
      expect(r.code).toBe(4)
      expect(r.json()).toMatchObject({
        code: 'unavailable',
        exit_code: 4,
        detail: { needs: 'app', run_in: 'live_tab_execute' },
      })
      expect(r.json().detail.failures[0]).toMatchObject({
        code: 'unavailable',
        needs: 'app',
        run_in: 'live_tab_execute',
      })
      expect(r.json().message).toContain(`"${op.op}" is not available headless`)
      expect(r.json().detail.not_available).toContain(op.op)
    }
  })

  it('refuses the autofit ops headless: only the editor measures text', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a long heading']])
    for (const op of [
      { op: 'autofitColWidth', sheet: 'table', column: 'A' },
      { op: 'autofitRowHeight', sheet: 'table', row: 1, count: 2 },
    ]) {
      const ops = join(dir, `${op.op}.json`)
      writeFileSync(ops, JSON.stringify([op]))
      const r = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
      expect(r.code).toBe(4)
      expect(r.json()).toMatchObject({ code: 'unavailable', detail: { needs: 'app' } })
      expect(r.json().message).toContain(`"${op.op}" is not available headless`)
      expect(r.json().message).toContain('measured')
    }
  })

  it('refuses unsupported ops, runs structural and content ops in one batch', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a']])
    const bad = join(dir, 'bad.json')
    writeFileSync(bad, JSON.stringify([{ op: 'refreshPivot', sheet: 'table' }]))
    const r = await run(['sheet', 'apply', out, '--ops', bad, '--json'])
    expect(r.code).toBe(4)
    expect(r.json().message).toContain('not available headless')
    expect(r.json().detail.supported).toContain('setRange')
    expect(r.json().detail.supported).toContain('addChart')

    const mixed = join(dir, 'mixed.json')
    writeFileSync(
      mixed,
      JSON.stringify([
        { op: 'insertRows', sheet: 'table', row: 1, count: 1 },
        { op: 'setCell', sheet: 'table', address: 'A1', value: 'x' },
      ]),
    )
    const m = await run(['sheet', 'apply', out, '--ops', mixed, '--json'])
    expect(m.code).toBe(0)
    expect(m.json().detail).toMatchObject({ cells: 1, structural: 1 })
    const shifted = await cells(out, 'xl/worksheets/sheet1.xml')
    expect(shifted.get('A1')).toEqual({ value: 'x' })
    expect(shifted.get('A2')).toEqual({ value: 'a' })

    const nosheet = join(dir, 'nosheet.json')
    writeFileSync(
      nosheet,
      JSON.stringify([{ op: 'setCell', sheet: 'Nope', address: 'A1', value: 1 }]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', nosheet, '--json'])).code).toBe(1)
  })

  it('maps DSL format patches onto the gateway style delta', () => {
    expect(
      patchToStyleEdit({
        bold: true,
        italic: null,
        fontColor: '#FF0000',
        fillColor: null,
        numberFormat: null,
        horizontalAlign: 'center',
        verticalAlign: 'top',
        textRotation: -45,
        indent: null,
        border: { type: 'all', color: '#000000' },
      }),
    ).toEqual({
      bold: true,
      italic: false,
      fontColor: '#FF0000',
      fillColor: null,
      numberFormat: 'General',
      horizontalAlignment: 'center',
      justifyLastLine: false,
      verticalAlignment: 'top',
      textRotation: 135,
      indent: 0,
      borderTop: { style: 'thin', color: '#000000' },
      borderBottom: { style: 'thin', color: '#000000' },
      borderLeft: { style: 'thin', color: '#000000' },
      borderRight: { style: 'thin', color: '#000000' },
    })
    expect(
      patchToStyleEdit({
        fontColor: 'accent1+40%',
        fillColor: { theme: 'dk2', tint: -0.25 },
        border: { type: 'top', color: 'tx1' },
      }),
    ).toEqual({
      fontColor: { theme: 4, tint: 0.4 },
      fillColor: { theme: 3, tint: -0.25 },
      borderTop: { style: 'thin', color: { theme: 1 } },
    })
    expect(
      patchToStyleEdit({
        fillColor: '#ffffff',
        fill: {
          gradient: {
            angle: 90,
            stops: [
              { position: 0, color: 'accent2' },
              { position: 1, color: '#FFFFFF' },
            ],
          },
        },
      }),
    ).toEqual({
      fill: {
        gradient: {
          angle: 90,
          stops: [
            { position: 0, color: { theme: 5 } },
            { position: 1, color: '#FFFFFF' },
          ],
        },
      },
    })
    expect(patchToStyleEdit({ fill: { pattern: 'lightGray', fg: '#ff0000' } })).toEqual({
      fill: { pattern: 'lightGray', fg: '#FF0000' },
    })
    expect(patchToStyleEdit({ fill: null })).toEqual({ fill: null })
    expect(patchToStyleEdit({ textRotation: 'vertical', border: { type: 'none' } })).toEqual({
      textRotation: 255,
      borderTop: null,
      borderBottom: null,
      borderLeft: null,
      borderRight: null,
    })
    expect(patchToStyleEdit({ border: { type: 'left' } })).toEqual({
      borderLeft: { style: 'thin' },
    })
  })

  it('merges overlapping format patches, validates existing merges, and defaults to the active sheet', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a', 'b', 'c']])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'formatRange', range: 'A1:C1', format: { bold: true } },
        { op: 'formatRange', range: 'A1:A1', format: { fillColor: '#00FF00' } },
        { op: 'mergeCells', range: 'A2:B2' },
      ]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops])).code).toBe(0)
    const styles = await part(out, 'xl/styles.xml')
    // A1 keeps bold from the first patch and gains the fill from the second: one xf with both
    expect(styles).toMatch(/<xf [^>]*fontId="(\d+)"[^>]*fillId="(\d+)"/)
    expect(styles).toContain('00FF00')
    expect(styles).toContain('<b/>')

    const overlap = join(dir, 'overlap.json')
    writeFileSync(overlap, JSON.stringify([{ op: 'mergeCells', range: 'B2:C2' }]))
    const r = await run(['sheet', 'apply', out, '--ops', overlap, '--json'])
    expect(r.code).toBe(1)
    expect(r.json().message).toMatch(/merge/i)

    const unknown = await run(['sheet', 'apply', out, '--ops', ops, '--sheet', 'Nope', '--json'])
    expect(unknown.code).toBe(1)
    expect(unknown.json().detail.sheets).toEqual(['table'])
  })

  it('lets a later fillColor replace an earlier pattern or gradient fill on the same cell', async () => {
    const dir = tempDir()
    const out = await book(dir, [['a', 'b', 'c']])
    const ops = join(dir, 'ops.json')
    const gradient = {
      gradient: {
        angle: 90,
        stops: [
          { position: 0, color: '#112233' },
          { position: 1, color: '#FFFFFF' },
        ],
      },
    }
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'formatRange',
          range: 'A1:C1',
          format: { fill: { pattern: 'lightGray', fg: '#445566' } },
        },
        { op: 'formatRange', range: 'A1', format: { fillColor: '#00FF00' } },
        { op: 'formatRange', range: 'B1', format: { fill: gradient } },
        { op: 'formatRange', range: 'B1', format: { fillColor: null } },
        { op: 'formatRange', range: 'C1', format: { fillColor: '#FF0000' } },
        { op: 'formatRange', range: 'C1', format: { fill: gradient } },
      ]),
    )
    expect((await run(['sheet', 'apply', out, '--ops', ops])).code).toBe(0)
    const styles = await part(out, 'xl/styles.xml')
    expect(styles).toContain('<patternFill patternType="solid"><fgColor rgb="FF00FF00"/>')
    expect(styles).toContain('<gradientFill degree="90">')
    expect(styles).not.toContain('lightGray')
    expect(styles).not.toContain('FF0000')
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    const b1 = /<c r="B1"[^>]*>/.exec(sheet)![0]
    expect(b1).not.toMatch(/ s="[1-9]/)
  })

  it('writes a formula without a value when the same batch renames the sheet', async () => {
    const dir = tempDir()
    const out = await book(dir, [[2, 3]])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'renameSheet', sheet: 'table', name: 'Data' },
        { op: 'setCell', sheet: 'table', address: 'C1', value: '=A1+B1' },
      ]),
    )
    const r = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail.cached_values).toBe(false)
    const sheet = await part(out, 'xl/worksheets/sheet1.xml')
    expect(sheet).toContain('<f>A1+B1</f>')
    expect(sheet).not.toContain('<v>5</v>')
    expect(await part(out, 'xl/workbook.xml')).toContain('name="Data"')
  })

  it('resolves sheets with escaped names through the gateway parsers', async () => {
    const dir = tempDir()
    const multi = join(dir, 'multi.json')
    writeFileSync(
      multi,
      JSON.stringify({
        sheets: [
          { name: 'P&L > 2026', rows: [['x']] },
          { name: 'Other', rows: [['y']] },
        ],
      }),
    )
    const out = join(dir, 'multi.xlsx')
    expect((await run(['create', '--type', 'xlsx', '--from', multi, '--out', out])).code).toBe(0)
    const ops = join(dir, 'ops.json')
    // no "sheet": the active tab (the first one, with the escaped name) receives the write
    writeFileSync(ops, JSON.stringify([{ op: 'setCell', address: 'B1', value: 'hit' }]))
    const r = await run(['sheet', 'apply', out, '--ops', ops, '--json'])
    expect(r.code).toBe(0)
    expect(await part(out, 'xl/worksheets/sheet1.xml')).toContain('hit')
    expect(await part(out, 'xl/worksheets/sheet2.xml')).not.toContain('hit')
  })
})
