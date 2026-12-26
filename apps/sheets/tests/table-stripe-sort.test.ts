// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A table's stripes belong to its rows, a fill of its own to the cell (docs/spec/editors/
// spreadsheet.md, Moved references).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'
import { SHEET, tablePart, withTable } from './helpers/table-workbook'

afterEach(closeWorkbooks)

const RED = '#FF0000'

/** Table Sales, A1:B10, with banded rows; B5 is empty. */
function striped(): Uint8Array {
  const files = unzipSync(withTable())
  const edit = (name: string, from: string | RegExp, to: string) => {
    files[name] = strToU8(strFromU8(files[name]!).replace(from, to))
  }
  edit(
    tablePart(0),
    '</table>',
    '<tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>',
  )
  edit(SHEET, /<c r="B5">.*?<\/c>/, '')
  return zipSync(files)
}

describe('a sorted table', () => {
  it('keeps its stripes in place, while the fill of a cell goes along, through Undo and Redo', async () => {
    const b = await liveWorkbook(striped())
    const fills = (column: string, from: number) =>
      Array.from(
        { length: 5 },
        (_, at) =>
          b
            .sheet('Data')
            .getRange(`${column}${from + at}`)
            .getCellStyleData()?.bg?.rgb || '',
      )
    const [stripe] = fills('A', 2)
    expect(stripe).toMatch(/^#/)
    expect(fills('A', 2)).toEqual([stripe, '', stripe, '', stripe])
    // the table has moved since it was read
    await perform(b, { kind: 'insert', axis: 'row', sheet: 'Data', at: 0, count: 1 })
    b.sheet('Data').getRange('B4').setBackground(RED)
    const before = [stripe, RED, stripe, '', stripe]
    expect(fills('B', 3)).toEqual(before)

    const box = { r0: 2, c0: 0, r1: 5, c1: 1 }
    await perform(b, { kind: 'sort', sheet: 'Data', box, rows: [5, 4, 3, 2] })
    const after = [stripe, '', RED, '', stripe]
    expect(b.cell('Data', 'A3')).toBe(50)
    expect(fills('A', 3)).toEqual([stripe, '', stripe, '', stripe])
    expect(fills('B', 3)).toEqual(after)
    await b.run('univer.command.undo')
    expect(fills('B', 3)).toEqual(before)
    await b.run('univer.command.redo')
    expect(fills('B', 3)).toEqual(after)

    const saved = strFromU8(unzipSync(await b.save())[SHEET]!)
    const styled = [...saved.matchAll(/<c r="([A-Z]+\d+)"[^>]*\bs="[1-9]/g)].map(([, cell]) => cell)
    expect(styled).toEqual(['B5'])
  }, 60_000)
})
