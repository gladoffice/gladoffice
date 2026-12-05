// SPDX-License-Identifier: Apache-2.0
// Formula results in the saved file (docs/spec/editors.md → Formula results in the saved
// file): an edited save through the browser's own path (save plan, archive writer), then
// the formula-result pass, with the real WebAssembly engine in a Node worker thread.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { workbookMetadata } from '../src/web/bridge'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { cacheFormulaResults, computeFormulaResults } from '../src/web/formula-cache'
import { changedCells } from '../src/web/stale-formulas'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { parts, save, saveRequest } from './helpers/browser-save'
import { nodeWorker } from './helpers/node-worker'

const FIXTURES = path.join(__dirname, '../../../fixtures/sheets')
const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)))

async function open(name: string, bytes: Uint8Array): Promise<WorkbookFile> {
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  return workbookMetadata(raw, { id: name, name, bytes })
}

interface Edit {
  sheet: string
  row: number
  column: number
  value?: string | number | null
  formula?: string
}

/** The fixture saved with `edits`, then the formula-result pass, as the bridge runs it. */
async function saveWithResults(name: string, edits: Edit[]) {
  const bytes = fixture(name)
  const meta = await open(name, bytes)
  try {
    const sheetId = (sheet: string) => meta.sheets.find((s) => s.name === sheet)!.id
    const request = saveRequest(
      meta.sessionId,
      edits.map((edit) => ({
        sheetId: sheetId(edit.sheet),
        row: edit.row,
        column: edit.column,
        writeValue: true,
        value: edit.value ?? null,
        ...(edit.formula === undefined ? {} : { formula: edit.formula }),
      })),
    )
    const { saved } = await save(client, bytes, meta, request)
    const cached = await cacheFormulaResults(client, saved, {
      name,
      date1904: meta.date1904,
      changed: changedCells(request, (id) => meta.sheets.find((s) => s.id === id)?.name),
    })
    return { saved, cached, meta }
  } finally {
    await client.close(meta.sessionId)
  }
}

/** Worksheet XML by sheet name. */
function sheets(bytes: Uint8Array): Map<string, string> {
  const all = parts(bytes)
  const text = (name: string) => new TextDecoder().decode(all[name])
  const rels = text('xl/_rels/workbook.xml.rels')
  const out = new Map<string, string>()
  for (const match of text('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = /\bname="([^"]*)"/.exec(match[0])![1]!.replace(/&amp;/g, '&')
    const id = /\br:id="([^"]*)"/.exec(match[0])![1]!
    const target = new RegExp(`<Relationship\\b[^>]*\\bId="${id}"[^>]*>`).exec(rels)![0]
    const href = /\bTarget="([^"]*)"/.exec(target)![1]!.replace(/^\/?(xl\/)?/, '')
    if (all[`xl/${href}`]) out.set(name, text(`xl/${href}`))
  }
  return out
}

function cell(xml: string, address: string): string {
  return new RegExp(`<c\\b[^>]*\\br="${address}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0] ?? ''
}

function cells(xml: string): string[] {
  return xml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []
}

const cachedValue = (c: string) => /<v>([^<]*)<\/v>/.exec(c)?.[1]

describe('formula results in the saved file', () => {
  it('a saved workbook has a cached value for every formula cell', async () => {
    const { cached } = await saveWithResults('08-formulas-basic-shared.xlsx', [
      { sheet: 'Budget', row: 3, column: 1, value: 999 },
    ])
    for (const [sheet, xml] of sheets(cached)) {
      const missing = cells(xml).filter((c) => /<f[\s/>]/.test(c) && !/<v>/.test(c))
      expect(missing, sheet).toEqual([])
    }
  }, 60_000)

  it('a formula typed in Sheets is saved with its result', async () => {
    const { saved, cached } = await saveWithResults('08-formulas-basic-shared.xlsx', [
      { sheet: 'Budget', row: 3, column: 1, value: 10 },
      { sheet: 'Budget', row: 30, column: 0, formula: '=B4*C4+1' },
    ])
    // before the pass the typed formula has no result and its dependent a stale one
    const before = sheets(saved).get('Budget')!
    expect(cell(before, 'A31')).not.toContain('<v>')
    const after = sheets(cached).get('Budget')!
    const c4 = Number(cachedValue(cell(after, 'C4')))
    expect(cell(after, 'A31')).toContain('<f>B4*C4+1</f>')
    expect(Number(cachedValue(cell(after, 'A31')))).toBe(10 * c4 + 1)
    // D4 = B4*C4 is a dependent of the edited input
    expect(Number(cachedValue(cell(after, 'D4')))).toBe(10 * c4)
  }, 60_000)

  it('results are typed: numbers, text, booleans and errors', async () => {
    const { cached } = await saveWithResults('08-formulas-basic-shared.xlsx', [
      { sheet: 'Budget', row: 30, column: 0, formula: '=1+2' },
      { sheet: 'Budget', row: 30, column: 1, formula: '="a"&"b"' },
      { sheet: 'Budget', row: 30, column: 2, formula: '=1<2' },
      { sheet: 'Budget', row: 30, column: 3, formula: '=1/0' },
      { sheet: 'Budget', row: 30, column: 4, formula: '="TRUE"' },
    ])
    const xml = sheets(cached).get('Budget')!
    expect(cell(xml, 'A31')).toMatch(/^<c r="A31"(?![^>]*\bt=)[^>]*><f>1\+2<\/f><v>3<\/v><\/c>$/)
    expect(cell(xml, 'B31')).toMatch(/\bt="str"/)
    expect(cachedValue(cell(xml, 'B31'))).toBe('ab')
    expect(cell(xml, 'C31')).toMatch(/\bt="b"/)
    expect(cachedValue(cell(xml, 'C31'))).toBe('1')
    expect(cell(xml, 'D31')).toMatch(/\bt="e"/)
    expect(cachedValue(cell(xml, 'D31'))).toBe('#DIV/0!')
    expect(cell(xml, 'E31')).toMatch(/\bt="str"/)
    expect(cachedValue(cell(xml, 'E31'))).toBe('TRUE')
  }, 60_000)

  it('shared formula followers get their own cached values', async () => {
    const { cached } = await saveWithResults('08-formulas-basic-shared.xlsx', [
      { sheet: 'Mixed refs', row: 1, column: 0, value: 100 },
    ])
    const xml = sheets(cached).get('Mixed refs')!
    // B2 = $A2*B$1 is a shared formula; its row followers read A2 too
    const followers = cells(xml).filter((c) => /<f t="shared"[^>]*\/>/.test(c))
    expect(followers.length).toBeGreaterThan(0)
    for (const follower of followers) expect(follower).toMatch(/<v>[^<]+<\/v>/)
    const b1 = Number(cachedValue(cell(xml, 'B1')))
    const c1 = Number(cachedValue(cell(xml, 'C1')))
    expect(Number(cachedValue(cell(xml, 'B2')))).toBe(100 * b1)
    expect(Number(cachedValue(cell(xml, 'C2')))).toBe(100 * c1)
  }, 60_000)

  it('a workbook with array formulas gets no recalculated value: untouched formulas keep theirs', async () => {
    const name = '12-dynamic-arrays-errors.xlsx'
    const { saved, cached } = await saveWithResults(name, [
      { sheet: 'Dynamic arrays', row: 30, column: 0, formula: '=A18+1' },
    ])
    const before = sheets(saved).get('Dynamic arrays')!
    const after = sheets(cached).get('Dynamic arrays')!
    // A18 is a legacy array formula, F2 a dynamic one; both keep cell and value
    for (const address of ['A18', 'F2', 'A21', 'A22', 'G3']) {
      expect(cell(after, address)).toBe(cell(before, address))
    }
    // the typed formula gets no guessed result: Excel computes it on open
    expect(cell(after, 'A31')).not.toContain('<v>')
  }, 60_000)

  it('results the engine cannot give keep the stored value', async () => {
    const { saved, cached } = await saveWithResults('12-dynamic-arrays-errors.xlsx', [
      { sheet: 'Errors', row: 30, column: 0, formula: '=NOSUCHFUNCTION(1)' },
    ])
    const before = sheets(saved).get('Errors')!
    const after = sheets(cached).get('Errors')!
    // C4 is Excel's own #NAME? for an unknown function; the typed one has no result
    expect(cell(after, 'C4')).toBe(cell(before, 'C4'))
    expect(cell(after, 'A31')).not.toContain('<v>')
  }, 60_000)

  it('a formula the save did not change keeps its stored value where the engine disagrees', async () => {
    // C12 is TEXTJOIN(", ",TRUE,"red","","green","blue"), which the save did not change
    const { saved, cached } = await saveWithResults('10-text-date-functions.xlsx', [
      { sheet: 'Text', row: 40, column: 0, formula: '=LEN("abc")' },
    ])
    const before = sheets(saved).get('Text')!
    const after = sheets(cached).get('Text')!
    expect(cachedValue(cell(after, 'C12'))).toBe('red, green, blue')
    expect(cell(after, 'C12')).toBe(cell(before, 'C12'))
    expect(cachedValue(cell(after, 'A41'))).toBe('3')
  }, 60_000)

  it('the saved workbook still asks Excel to recalculate and has no calcChain', async () => {
    const { cached } = await saveWithResults('08-formulas-basic-shared.xlsx', [
      { sheet: 'Budget', row: 3, column: 1, value: 5 },
    ])
    const all = parts(cached)
    const text = (part: string) => new TextDecoder().decode(all[part])
    expect(text('xl/workbook.xml')).toMatch(/<calcPr\b[^>]*\bfullCalcOnLoad="1"/)
    expect(all['xl/calcChain.xml']).toBeUndefined()
    expect(text('[Content_Types].xml')).not.toContain('calcChain')
    expect(text('xl/_rels/workbook.xml.rels')).not.toContain('calcChain')
  }, 60_000)

  it('a workbook the engine cannot evaluate saves unchanged by the pass', async () => {
    // a 1904 workbook: the engine counts dates from 1900
    const { saved, cached, meta } = await saveWithResults('30-date-system-1904.xlsx', [
      { sheet: 'Timesheet', row: 40, column: 0, formula: '=1+1' },
    ])
    expect(meta.date1904).toBe(true)
    expect(cached).toBe(saved)
    // and bytes the engine cannot read come back as they were
    const garbage = new Uint8Array([1, 2, 3])
    expect(await cacheFormulaResults(client, garbage, { name: 'x.xlsx', changed: 'all' })).toBe(
      garbage,
    )
  }, 60_000)

  // Codex review 8: a sheet of plain text with row 20 added. A20 is an array formula, B20
  // reads it under IFERROR (Excel's value 1, the engine's 42), C20 reads nothing.
  const DISTRIBUTED = '31-distributed-alignment.xlsx'
  const withRow20 = (row: string, prefixed = false) => {
    const files = unzipSync(fixture(DISTRIBUTED))
    const part = 'xl/worksheets/sheet1.xml'
    let xml = strFromU8(files[part]!).replace(
      '</sheetData>',
      `<row r="20">${row}</row></sheetData>`,
    )
    if (prefixed)
      xml = xml
        .replace(/<(\/?)(?=[a-zA-Z])/g, '<$1x:')
        .replace('<x:worksheet xmlns=', '<x:worksheet xmlns:x=')
    files[part] = strToU8(xml)
    return zipSync(files)
  }
  const at = (row: number, column: number) => [
    { sheet: 'Distributed', startRow: row, endRow: row, startColumn: column, endColumn: column },
  ]
  const ARRAY = '<c r="A20"><f t="array" ref="A20">IFERROR(SEQUENCE(2),42)</f><v>1</v></c>'
  const B20 = '<c r="B20"><f>IFERROR(A20,42)</f><v>1</v></c>'
  const C20 = '<c r="C20"><f>1+1</f><v>2</v></c>'
  const forgetB20 = [{ sheetName: 'Distributed', cells: [{ row: 19, column: 1, value: null }] }]

  it('a workbook with an array formula never gets the fallback value of its dependent', async () => {
    // an unrelated edit, with the fallback recalculation giving B20 42: B20 keeps 1
    const results = await computeFormulaResults(client, withRow20(ARRAY + B20 + C20), {
      name: DISTRIBUTED,
      changed: at(29, 5),
      fallback: [{ sheetName: 'Distributed', row: 19, column: 1 }],
    })
    expect(results).toEqual([])
  }, 60_000)

  it('a formula reading an edited cell in an array workbook loses its stored value', async () => {
    // the array's input edited: the array and B20 may differ now; the array keeps its cell
    // (the planner never touches it), B20 gets no value, C20 keeps 2
    const results = await computeFormulaResults(client, withRow20(ARRAY + B20 + C20), {
      name: DISTRIBUTED,
      changed: at(19, 0),
    })
    expect(results).toEqual(forgetB20)
  }, 60_000)

  it('a recovery capture gives no result either, only forgets the changed ones', async () => {
    const plain = withRow20('<c r="A20"><v>5</v></c>' + B20 + C20)
    const results = await computeFormulaResults(client, plain, {
      name: DISTRIBUTED,
      changed: at(19, 0),
      engine: false,
    })
    expect(results).toEqual(forgetB20)
  }, 60_000)

  it('a value typed over the last array, with the fallback recalculation, leaves its readers to Excel', async () => {
    // A20 was an uncached array and is now 42: B20's stored 1 must not stay, nor be guessed
    const results = await computeFormulaResults(
      client,
      withRow20('<c r="A20"><v>42</v></c>' + B20 + C20),
      {
        name: DISTRIBUTED,
        changed: at(19, 0),
        fallback: [{ sheetName: 'Distributed', row: 19, column: 1 }],
      },
    )
    expect(results).toEqual(forgetB20)
  }, 60_000)

  it('an array without a result, text or not, in a plain or prefixed part, gives no reader a result', async () => {
    for (const [a20, prefixed] of [
      ['<c r="A20" t="str"><f t="array" ref="A20">"yes"</f></c>', false],
      ['<c r="A20"><f t="array" ref="A20">SUM(1,2)</f><v/></c>', false],
      [ARRAY, true],
    ] as const) {
      const results = await computeFormulaResults(
        client,
        withRow20(a20 + '<c r="B20"><f>IFERROR(A20,42)</f></c>' + C20, prefixed),
        { name: DISTRIBUTED, changed: at(29, 5) },
      )
      expect(results, a20).toEqual([])
    }
  }, 60_000)

  it('a data table, however its type is spelt, leaves every changed-or-not formula to Excel', async () => {
    // B20 reads nothing the edit changed, but a data table's results cannot be traced
    for (const type of [`t="dataTable"`, `t='dataTable'`, `t="dat&#97;Table"`]) {
      const results = await computeFormulaResults(
        client,
        withRow20(
          `<c r="A20"><v>1</v></c>${B20}<c r="D20"><f ${type} ref="D20:D21" dt2D="0" dtr="0" r1="A1"/><v>4</v></c>`,
        ),
        { name: DISTRIBUTED, changed: at(29, 5) },
      )
      expect(results, type).toEqual(forgetB20)
    }
  }, 60_000)

  it('without arrays, a formula over a function the engine lacks gives its readers no result', async () => {
    // B20 reads A20, which the engine cannot compute: Excel's IFERROR is not the engine's
    const results = await computeFormulaResults(
      client,
      withRow20(
        '<c r="A20"><f>NOSUCHFUNCTION(1)</f><v>7</v></c><c r="D20"><v>1</v></c>' +
          '<c r="B20"><f>IFERROR(A20+D20,42)</f><v>8</v></c>' +
          C20,
      ),
      { name: DISTRIBUTED, changed: at(19, 3) },
    )
    expect(results).toEqual(forgetB20)
  }, 60_000)

  it('without arrays, the formulas an edit changes get the engine result and the others keep theirs', async () => {
    // C20 stores a value the engine disagrees with, and reads nothing changed
    const results = await computeFormulaResults(
      client,
      withRow20(
        '<c r="A20"><v>5</v></c><c r="B20"><f>A20*2</f><v>1</v></c>' +
          '<c r="C20"><f>1+1</f><v>3</v></c><c r="D20"><f>A20+1</f></c>',
      ),
      { name: DISTRIBUTED, changed: at(19, 0) },
    )
    expect(results).toEqual([
      {
        sheetName: 'Distributed',
        cells: [
          { row: 19, column: 1, value: 10 },
          { row: 19, column: 3, value: 6 },
        ],
      },
    ])
  }, 60_000)

  it('a worksheet relationships part with whitespace between its elements, as LibreOffice writes it, still evaluates', async () => {
    const name = '17-tables.xlsx'
    const original = fixture(name)
    const files = unzipSync(original)
    const rels = 'xl/worksheets/_rels/sheet1.xml.rels'
    files[rels] = strToU8(
      strFromU8(files[rels]!)
        .replace(/></g, '>\n<')
        .replace('</Relationships>', '\n</Relationships>'),
    )
    const spaced = zipSync(files)
    const all = { name, changed: 'all' as const }
    expect(await computeFormulaResults(client, spaced, all)).toEqual(
      await computeFormulaResults(client, original, all),
    )
  }, 60_000)
})
