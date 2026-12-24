// SPDX-License-Identifier: Apache-2.0
// A CSV becomes the workbook Sheets opens it as (docs/spec/conversions.md, CSV to a workbook
// in the CLI): the engine's open_csv, as apps/sheets/src/web/bridge.ts calls it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { blankXlsxBuffer, decodeCsvBuffer } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { XlsxEngineClient } from '../src/formats/xlsx-engine'
import { run, tempDir } from './helpers'

/** every cell of the first sheet: `s:` text or `n:` number, with formulas as `f:` */
function cells(bytes: Uint8Array): Record<string, string> {
  const files = unzipSync(bytes)
  const shared = files['xl/sharedStrings.xml']
    ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
        m[1]!.replace(/<[^>]+>/g, ''),
      )
    : []
  const out: Record<string, string> = {}
  for (const m of strFromU8(files['xl/worksheets/sheet1.xml']!).matchAll(
    /<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
  )) {
    const type = /t="(\w+)"/.exec(m[2]!)?.[1]
    const body = m[3] ?? ''
    const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
    const f = /<f>([\s\S]*?)<\/f>/.exec(body)?.[1]
    const inline = /<is>([\s\S]*?)<\/is>/.exec(body)?.[1]
    out[m[1]!] = f
      ? `f:${f}`
      : type === 's'
        ? `s:${shared[Number(v)]}`
        : type === 'inlineStr'
          ? `s:${inline!.replace(/<[^>]+>/g, '')}`
          : `n:${v}`
  }
  return out
}

/** what Sheets opens the CSV as */
async function opened(path: string): Promise<Record<string, string>> {
  const client = new XlsxEngineClient()
  try {
    const { bytes } = await client.openCsv(
      new TextEncoder().encode(decodeCsvBuffer(new Uint8Array(readFileSync(path)))),
      new Uint8Array(await blankXlsxBuffer('S')),
      'data.csv',
    )
    return cells(bytes)
  } finally {
    client.stop()
  }
}

const TABLE =
  '﻿Item,Qty,Price,When,Code\n' +
  'Widget,42,3.5,2024-01-15,007\n' +
  '"Gadget, large",7,1e3,2024-01-15 10:30,+86\n' +
  '"say ""hi""",-0.5,.5,2024-02-30,12345678901234567\n' +
  'Formula,=1+2,"1,5",15/01/2024,TRUE\n'

describe('a CSV as Sheets opens it', () => {
  it('convert csv→xlsx writes the cells Sheets opens from the CSV', async () => {
    const dir = tempDir()
    const csv = join(dir, 'table.csv')
    writeFileSync(csv, TABLE)
    const out = join(dir, 'table.xlsx')
    const r = await run(['convert', csv, '--to', 'xlsx', '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    const written = cells(new Uint8Array(readFileSync(out)))
    expect(written).toEqual(await opened(csv))
    expect(written).toMatchObject({ B2: 'n:42', C3: 'n:1000', E2: 's:007', B5: 's:=1+2' })
  })

  it('convert csv→xlsx keeps the columns of a Windows-1252 CSV with single quotes', async () => {
    const dir = tempDir()
    const csv = join(dir, 'orte.csv')
    writeFileSync(csv, "id;'Name';'Ort'\n1;'Müller';'Köln'\n2;'Jäger';'Lübeck'\n", 'latin1')
    const out = join(dir, 'orte.xlsx')
    const r = await run(['convert', csv, '--to', 'xlsx', '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(cells(new Uint8Array(readFileSync(out)))).toMatchObject({
      A2: 'n:1',
      B2: "s:'Müller'",
      C3: "s:'Lübeck'",
    })
  })

  it('convert csv→xlsx writes an empty CSV as an empty sheet', async () => {
    const dir = tempDir()
    const csv = join(dir, 'empty.csv')
    writeFileSync(csv, '')
    const out = join(dir, 'empty.xlsx')
    const r = await run(['convert', csv, '--to', 'xlsx', '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(cells(new Uint8Array(readFileSync(out)))).toEqual({})
    expect(strFromU8(unzipSync(new Uint8Array(readFileSync(out)))['xl/workbook.xml']!)).toContain(
      'name="empty"',
    )
  })

  it('create --from csv splits the rows as Sheets opens them and adds its dates and formulas', async () => {
    const dir = tempDir()
    const table = join(dir, 'table.csv')
    writeFileSync(table, TABLE)
    const out = join(dir, 'table.xlsx')
    const r = await run(['create', '--type', 'xlsx', '--from', table, '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ sheets: 1, cells: 25 })
    const made = cells(new Uint8Array(readFileSync(out)))
    const plain = await opened(table)
    // the dates and the formula are the command's own; every other cell is the open's
    expect(made).toMatchObject({ D2: 'n:45306', D3: 'n:45306.4375', B5: 'f:1+2' })
    for (const key of ['D2', 'D3', 'B5']) {
      delete made[key]
      delete plain[key]
    }
    expect(made).toEqual(plain)
    // a note whose lines hold semicolons is one column, as the prose guard of the open keeps it
    const note = join(dir, 'note.csv')
    writeFileSync(note, 'Shopping\napples; pears\nbread; milk; eggs\n')
    const noteOut = join(dir, 'note.xlsx')
    const n = await run(['create', '--type', 'xlsx', '--from', note, '--out', noteOut, '--json'])
    expect(n.code, n.stdout).toBe(0)
    expect(cells(new Uint8Array(readFileSync(noteOut)))).toEqual({
      A1: 's:Shopping',
      A2: 's:apples; pears',
      A3: 's:bread; milk; eggs',
    })
  })

  it('sheet read takes a CSV that starts with PK for text', async () => {
    const dir = tempDir()
    const csv = join(dir, 'stock.csv')
    writeFileSync(csv, 'PKG,Qty\r\nBox,2\r\n')
    const r = await run(['sheet', 'read', csv, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.rows).toEqual([
      ['PKG', 'Qty'],
      ['Box', 2],
    ])
    // a sep= line ended by a lone CR is a declaration (the shared case table)
    const sep = join(dir, 'pipes.csv')
    writeFileSync(sep, 'sep=|\rA|B\r1|2\r')
    const piped = await run(['sheet', 'read', sep, '--json'])
    expect(piped.json().detail.rows).toEqual([
      ['A', 'B'],
      [1, 2],
    ])
  })
})
