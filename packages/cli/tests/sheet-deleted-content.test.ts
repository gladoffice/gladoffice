// SPDX-License-Identifier: Apache-2.0
// What `sheet apply` deletes leaves the workbook, .xlsx and .gladsheet
// (docs/spec/editors/spreadsheet.md, Deleted content): the marked workbook of xlsx-gateway's
// tests, then a search of every part.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const MARKED = resolve(__dirname, '../../xlsx-gateway/tests/fixtures/deleted-content.xlsx')

const words = (file: string) =>
  Object.entries(unzipSync(new Uint8Array(readFileSync(file))))
    .map(([name, bytes]) => name + Buffer.from(bytes).toString('latin1').replaceAll('\0', ''))
    .join('\n')

/** The pictures and shapes of the first sheet, by the cell they stand on. */
async function visuals(file: string): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return
    const { id, anchor } = value as { id?: unknown; anchor?: unknown }
    if (/^v(?:isual-)?\d/.test(String(id)) && !found.has(String(anchor)))
      found.set(String(anchor), String(id))
    Object.values(value).forEach(visit)
  }
  visit((await run(['sheet', 'read', file, '--json'])).json())
  return found
}

const main = (op: string, rest: object) => ({ op, sheet: 'Main', ...rest })
const CASES: [name: string, ops: object[], gone: string[]][] = [
  [
    'cells (X1)',
    [
      main('clearCell', { address: 'A3' }),
      main('setCell', { address: 'A4', value: 'new' }),
      main('clearRange', { range: 'A5:B5' }),
    ],
    ['TKcelloverKT', 'TKcellreplKT', 'TKcellrichKT', 'TKphoneticKT'],
  ],
  [
    'rows, a hidden one too (X1)',
    [main('deleteRows', { row: 9, count: 2 })],
    ['TKcellrowKT', 'TKcellhiddenKT'],
  ],
  ['a column (X1)', [main('deleteCols', { column: 'E', count: 1 })], ['TKcellcolKT']],
  [
    'a table row (X1)',
    [{ op: 'deleteTableRow', sheet: 'Side', tableName: 'TKtablenameKT', row: 1 }],
    ['TKtablecellKT'],
  ],
  [
    'every note and thread (X2, X6)',
    ['C2', 'C3', 'C4', 'C5'].map((address) => main('setNote', { address, text: null })),
    ['TKthreadKT', 'TKreplyKT', 'TKthreadkeepKT', 'TKnoteKT', 'TKnotepicKT'],
  ],
  [
    'a chart’s category and series name (X3)',
    [main('clearCell', { address: 'A2' }), main('clearCell', { address: 'C1' })],
    ['TKcellplainKT', 'TKseriesnameKT'],
  ],
  [
    'a shape filled with a picture (X4)',
    [{ op: 'deleteVisual', visualId: '@I41' }],
    ['TKfillpicKT'],
  ],
  [
    'a linked picture',
    [{ op: 'deleteVisual', visualId: '@I61' }],
    ['TKlinkedpicKT', 'TKpiclinkKT'],
  ],
  [
    'the header’s picture (X5)',
    [main('setPageSetup', { header: null })],
    ['TKheaderpicKT', 'TKheadertitleKT'],
  ],
  [
    'rows with threads and a link (X7)',
    [main('deleteRows', { row: 2, count: 4 })],
    ['TKthreadKT', 'TKreplyKT', 'TKthreadkeepKT', 'TKnoteKT', 'TKlinkurlKT', 'TKlinktipKT'],
  ],
  [
    'a sheet',
    [{ op: 'deleteSheet', sheet: 'TKsheetnameKT' }],
    [
      ...['TKsheetcellKT', 'TKsheetnameKT', 'TKsheetlinkKT', 'TKsheetchartKT', 'TKprinterKT'],
      ...['TKsheetpictureKT', 'TKsheetchartcacheKT', 'TKsheetthreadKT'],
    ],
  ],
]

describe.each(['xlsx', 'gladsheet'])('sheet apply on .%s', (format) => {
  it.each(CASES)(
    'drops %s',
    async (_name, ops, gone) => {
      const dir = tempDir()
      const file = join(dir, `marked.${format}`)
      if (format === 'xlsx') writeFileSync(file, readFileSync(MARKED))
      else expect((await run(['convert', MARKED, file])).code).toBe(0)
      const before = words(file)
      expect(gone.filter((word) => !before.includes(word))).toEqual([])
      const at = await visuals(file)
      const list = join(dir, 'ops.json')
      const text = JSON.stringify(ops).replace(/@(\w+)/g, (_all, cell: string) => at.get(cell)!)
      writeFileSync(list, text)
      const applied = await run(['sheet', 'apply', file, '--ops', list])
      expect(applied.code, applied.stderr + applied.stdout).toBe(0)
      const after = words(file)
      expect(gone.filter((word) => after.includes(word))).toEqual([])
      expect(after).toContain('TKpicturekeepKT')
    },
    60_000,
  )
})

/** The marked workbook with pictures in cells, a text box linked to A2, and a chart on another
 *  workbook that says A2's text too. */
async function withCopies(): Promise<Uint8Array> {
  const picture = (sheetName: string, row: number, word: string) => ({
    sheetName,
    row,
    column: 0,
    mediaType: 'image/png' as const,
    base64: Buffer.from(word).toString('base64'),
  })
  const marked = readFileSync(MARKED)
  const pictures = [
    picture('Main', 29, 'TKfirstKT'),
    picture('Main', 30, 'TKsecondKT'),
    picture('Main', 31, 'TKkeptKT'),
    picture('TKsheetnameKT', 29, 'TKthirdKT'),
  ]
  // the pictures are the 28th argument
  const none = Array.from({ length: 25 })
  const plan = await planCellEditsToXlsx(
    ...([await createBufferEntrySource(marked), [], ...none, pictures] as unknown as Parameters<
      typeof planCellEditsToXlsx
    >),
  )
  const parts = unzipSync(new Uint8Array((await assembleWithJsZip(marked, plan)).buffer))
  const edit = (part: string, from: string | RegExp, to: string) => {
    const text = strFromU8(parts[part]!)
    expect(text).toMatch(from)
    parts[part] = strToU8(text.replace(from, () => to))
  }
  edit(
    'xl/drawings/drawing1.xml',
    '</xdr:wsDr>',
    '<xdr:twoCellAnchor><xdr:from><xdr:col>9</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>70</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>10</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>72</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:sp macro="" textlink="$A$2"><xdr:nvSpPr><xdr:cNvPr id="90" name="Box"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr/><xdr:txBody><a:bodyPr/><a:p><a:r><a:t>box TKcellplainKT</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>',
  )
  edit('xl/charts/chart1.xml', /<c:f>Main!\$A\$2:[^<]*/, '<c:f>[1]Data!$A$2:$A$4')
  return zipSync(parts)
}

it('sheet apply clears copies in other parts, and no copy of another workbook', async () => {
  const file = join(tempDir(), 'copies.xlsx')
  writeFileSync(file, await withCopies())
  const list = join(tempDir(), 'ops.json')
  const ops = [
    main('clearCell', { address: 'A2' }),
    main('setCell', { address: 'A30', value: 'new' }),
    main('deleteRows', { row: 31, count: 1 }),
    { op: 'deleteSheet', sheet: 'TKsheetnameKT' },
  ]
  writeFileSync(list, JSON.stringify(ops))
  const chart = unzipSync(new Uint8Array(readFileSync(file)))['xl/charts/chart1.xml']!
  const external = /\[1\]Data![\s\S]*?<\/c:strCache>/.exec(strFromU8(chart))![0]
  expect(external).toContain('TKcellplainKT')
  const applied = await run(['sheet', 'apply', file, '--ops', list])
  expect(applied.code, applied.stderr + applied.stdout).toBe(0)
  const parts = unzipSync(new Uint8Array(readFileSync(file)))
  expect(strFromU8(parts['xl/charts/chart1.xml']!)).toContain(external)
  const after = words(file).replace(external, '')
  const gone = ['TKcellplainKT', 'TKfirstKT', 'TKsecondKT', 'TKthirdKT']
  expect(gone.filter((word) => after.includes(word))).toEqual([])
  expect(after).toContain('TKkeptKT')
}, 60_000)
