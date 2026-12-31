// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Format Cells parity: `sheet apply` writes the Format Cells
// dialog's border line styles and outline, alignment variants, cell protection and
// double underline as Excel stores them.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'
import { book, part } from './xlsx-helpers'

async function apply(file: string, ops: unknown[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run(['sheet', 'apply', file, '--ops', path, '--json'])
}

const nth = (xml: string, list: string, item: string, index: number): string => {
  const body = new RegExp(`<${list}\\b[^>]*>([\\s\\S]*?)</${list}>`).exec(xml)?.[1] ?? ''
  const items = body.match(new RegExp(`<${item}\\b[^>]*?(?:/>|>[\\s\\S]*?</${item}>)`, 'g')) ?? []
  return items[index] ?? ''
}

/** The cell's xf, border and font elements in the saved file. */
async function cellFormat(file: string, address: string) {
  const sheet = await part(file, 'xl/worksheets/sheet1.xml')
  const styles = await part(file, 'xl/styles.xml')
  const s = Number(new RegExp(`<c r="${address}"[^>]*?\\bs="(\\d+)"`).exec(sheet)?.[1] ?? 0)
  const xf = nth(styles, 'cellXfs', 'xf', s)
  const id = (name: string) => Number(new RegExp(`\\b${name}="(\\d+)"`).exec(xf)?.[1] ?? 0)
  return {
    xf,
    border: nth(styles, 'borders', 'border', id('borderId')),
    font: nth(styles, 'fonts', 'font', id('fontId')),
  }
}

const edge = (border: string, side: string) =>
  new RegExp(`<${side}\\b[^>]*\\bstyle="([a-zA-Z]+)"`).exec(border)?.[1] ?? null

it('sheet apply draws an outline in the chosen line style and keeps the inside free', async () => {
  const file = await book(tempDir(), [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
  ])
  const result = await apply(file, [
    {
      op: 'formatRange',
      sheet: 'table',
      range: 'A1:C3',
      format: { border: { type: 'outline', style: 'thick', color: '#FF0000' } },
    },
    {
      op: 'formatRange',
      sheet: 'table',
      range: 'E3:E5',
      format: { border: { type: 'bottom', style: 'double' } },
    },
  ])
  expect(result.code).toBe(0)
  const corner = (await cellFormat(file, 'A1')).border
  expect([edge(corner, 'left'), edge(corner, 'top')]).toEqual(['thick', 'thick'])
  expect([edge(corner, 'right'), edge(corner, 'bottom')]).toEqual([null, null])
  expect(corner).toContain('FF0000')
  const side = (await cellFormat(file, 'C2')).border
  expect([edge(side, 'right'), edge(side, 'top'), edge(side, 'left')]).toEqual([
    'thick',
    null,
    null,
  ])
  expect(edge((await cellFormat(file, 'B2')).border, 'top')).toBeNull()
  // one side draws on the range's outer edge only, as the app does
  expect(edge((await cellFormat(file, 'E5')).border, 'bottom')).toBe('double')
  expect(edge((await cellFormat(file, 'E3')).border, 'bottom')).toBeNull()
})

it('sheet apply keeps the old border form: all edges, thin', async () => {
  const file = await book(tempDir(), [[1]])
  expect(
    (
      await apply(file, [
        { op: 'formatRange', sheet: 'table', range: 'A1', format: { border: { type: 'all' } } },
      ])
    ).code,
  ).toBe(0)
  const border = (await cellFormat(file, 'A1')).border
  for (const side of ['left', 'right', 'top', 'bottom']) expect(edge(border, side)).toBe('thin')
})

it('sheet apply writes alignment variants and cell protection', async () => {
  const file = await book(tempDir(), [['a', 'b', 'c']])
  const result = await apply(file, [
    {
      op: 'formatRange',
      sheet: 'table',
      range: 'A1',
      format: { horizontalAlign: 'justify', verticalAlign: 'distributed', locked: false },
    },
    {
      op: 'formatRange',
      sheet: 'table',
      range: 'B1',
      format: { horizontalAlign: 'distributed', justifyLastLine: true, hidden: true },
    },
  ])
  expect(result.code).toBe(0)
  const a = (await cellFormat(file, 'A1')).xf
  expect(a).toMatch(/<alignment\b[^>]*horizontal="justify"/)
  expect(a).toMatch(/<alignment\b[^>]*vertical="distributed"/)
  expect(a).toMatch(/<protection\b[^>]*locked="0"/)
  const b = (await cellFormat(file, 'B1')).xf
  expect(b).toMatch(/<alignment\b[^>]*horizontal="distributed"/)
  expect(b).toMatch(/<alignment\b[^>]*justifyLastLine="1"/)
  expect(b).toMatch(/<protection\b[^>]*hidden="1"/)

  // a later plain distributed alignment drops the flag, as the app does
  const later = await apply(file, [
    {
      op: 'formatRange',
      sheet: 'table',
      range: 'B1:C1',
      format: { horizontalAlign: 'distributed', justifyLastLine: true },
    },
    { op: 'formatRange', sheet: 'table', range: 'B1', format: { horizontalAlign: 'distributed' } },
  ])
  expect(later.code).toBe(0)
  expect((await cellFormat(file, 'B1')).xf).not.toContain('justifyLastLine')
  expect((await cellFormat(file, 'C1')).xf).toMatch(/justifyLastLine="1"/)
})

it('sheet apply refuses justifyLastLine without distributed alignment', async () => {
  const file = await book(tempDir(), [['a']])
  const result = await apply(file, [
    { op: 'formatRange', sheet: 'table', range: 'A1', format: { justifyLastLine: true } },
  ])
  expect(result.code).not.toBe(0)
  expect(result.stdout + result.stderr).toContain('justifyLastLine')
})

it('sheet apply writes a double underline and the boolean still means single', async () => {
  const file = await book(tempDir(), [['a', 'b']])
  const result = await apply(file, [
    { op: 'formatRange', sheet: 'table', range: 'A1', format: { underlineStyle: 'double' } },
    { op: 'formatRange', sheet: 'table', range: 'B1', format: { underline: true } },
  ])
  expect(result.code).toBe(0)
  expect((await cellFormat(file, 'A1')).font).toContain('<u val="double"/>')
  expect((await cellFormat(file, 'B1')).font).toContain('<u/>')
  const refused = await apply(file, [
    {
      op: 'formatRange',
      sheet: 'table',
      range: 'A1',
      format: { underline: false, underlineStyle: 'double' },
    },
  ])
  expect(refused.code).not.toBe(0)
})

it('sheet apply lets a later boolean underline in the batch turn a double one single', async () => {
  const file = await book(tempDir(), [['a'], ['b']])
  const result = await apply(file, [
    { op: 'formatRange', sheet: 'table', range: 'A1:A2', format: { underlineStyle: 'double' } },
    { op: 'formatRange', sheet: 'table', range: 'A1', format: { underline: true } },
  ])
  expect(result.code).toBe(0)
  expect((await cellFormat(file, 'A1')).font).toContain('<u/>')
  expect((await cellFormat(file, 'A2')).font).toContain('<u val="double"/>')
})

it('sheet apply refuses cell protection over more than 10,000 cells', async () => {
  const file = await book(tempDir(), [['a']])
  const result = await apply(file, [
    { op: 'formatRange', sheet: 'table', range: 'A1:Z400', format: { bold: true, locked: false } },
  ])
  expect(result.code).not.toBe(0)
  expect(result.stdout + result.stderr).toContain('10,000')
})

it('a deleted edge takes its outline along, and the next row gets none', async () => {
  const file = await book(tempDir(), [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
  ])
  const outline = { border: { type: 'outline', style: 'thick' } }
  const result = await apply(file, [
    { op: 'formatRange', sheet: 'table', range: 'A1:C3', format: outline },
    { op: 'deleteRows', sheet: 'table', row: 3, count: 1 },
    { op: 'insertCols', sheet: 'table', column: 'A', count: 1 },
  ])
  expect(result.code, result.stdout).toBe(0)
  const sides = async (address: string) => {
    const { border } = await cellFormat(file, address)
    return ['top', 'right', 'bottom', 'left'].filter((side) => edge(border, side))
  }
  expect(await sides('B1')).toEqual(['top', 'left'])
  expect(await sides('B2')).toEqual(['left'])
  expect(await sides('C2')).toEqual([])
  expect(await sides('D2')).toEqual(['right'])
})

it('null takes an alignment back to the default', async () => {
  const file = await book(tempDir(), [[1]])
  const format = (horizontalAlign: string | null, verticalAlign: string | null) => ({
    op: 'formatRange',
    sheet: 'table',
    range: 'A1',
    format: { horizontalAlign, verticalAlign },
  })
  expect((await apply(file, [format('distributed', 'distributed')])).code).toBe(0)
  expect((await cellFormat(file, 'A1')).xf).toContain('vertical="distributed"')
  expect((await apply(file, [format(null, null)])).code).toBe(0)
  expect((await cellFormat(file, 'A1')).xf).not.toMatch(/horizontal=|vertical=/)
  // and one set earlier in the same batch
  expect((await apply(file, [format('center', 'top'), format(null, null)])).code).toBe(0)
  expect((await cellFormat(file, 'A1')).xf).not.toMatch(/horizontal=|vertical=/)
})
