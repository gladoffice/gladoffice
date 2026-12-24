// SPDX-License-Identifier: Apache-2.0
// What `sheet apply` deletes leaves the workbook, .xlsx and .gladsheet
// (docs/spec/editors/spreadsheet.md, Deleted content): the marked workbook of xlsx-gateway's
// tests, then a search of every part.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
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
    if (String(id).startsWith('visual') && !found.has(String(anchor)))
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
