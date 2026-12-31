// SPDX-License-Identifier: Apache-2.0
// `design create --data` (docs/spec/data-film.md).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CanvasElement } from '@gladoffice/artboard/types'
import { readGladFile, run, tempDir } from './helpers'

const CSV = 'City,2021,2022,2023\nLisbon,"1.250,5",2000,2600\nPorto,900,2100,2200\n'

async function film(dir: string, spec: Record<string, unknown>) {
  const out = join(dir, 'film.glad')
  const r = await run(['design', 'create', '--data', JSON.stringify(spec), '--out', out, '--json'])
  return { r, out }
}
const texts = (els: CanvasElement[]): string[] =>
  els.flatMap((el) =>
    el.type === 'group' ? texts(el.children) : el.type === 'text' ? [el.text] : [],
  )

describe('design create --data', () => {
  it('design create --data makes a film from a workbook', async () => {
    const dir = tempDir()
    const csv = join(dir, 'stays.csv')
    writeFileSync(csv, 'Notes,,,\n,,,\n' + CSV.replace('"1.250,5"', '1250'))
    const book = join(dir, 'stays.xlsx')
    const made = await run(['create', '--type', 'xlsx', '--from', csv, '--out', book, '--json'])
    expect(made.code, made.stdout).toBe(0)
    const { r, out } = await film(dir, {
      file: book,
      range: 'A3:D5',
      kind: 'race',
      title: 'Stays',
      seconds: 20,
      portrait: true,
    })
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({
      kind: 'video',
      width: 1080,
      height: 1920,
      pages: 3,
      film: { kind: 'race', seconds: 20, names: 2, periods: 3, along: 'columns', notices: [] },
    })
    const doc = await readGladFile(out)
    expect(texts(doc.pages[1]!.elements)).toEqual(
      expect.arrayContaining(['Stays', '2023', 'Lisbon', '2,600', 'Porto', '2,200']),
    )
  })

  it('from a CSV, in the words of its region', async () => {
    const dir = tempDir()
    const csv = join(dir, 'stays.csv')
    writeFileSync(csv, CSV)
    const { r, out } = await film(dir, { file: csv, region: 'de' })
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.film).toMatchObject({ kind: 'line', names: 2, periods: 3 })
    const doc = await readGladFile(out)
    expect(texts(doc.pages[2]!.elements)).toContain('2.600,00')
  })

  it('a long table with a hidden row, and the film made again from its changed data', async () => {
    const dir = tempDir()
    const csv = join(dir, 'long.csv')
    const rows = ['Lisbon,2021,4', 'Lisbon,2022,5', 'Porto,2021,3', 'Porto,2022,6', 'Faro,2022,1']
    writeFileSync(csv, `City,Year,Stays\n${rows.join('\n')}\nTotal,2022,12\n`)
    const book = join(dir, 'long.xlsx')
    await run(['create', '--type', 'xlsx', '--from', csv, '--out', book, '--json'])
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setRowsHidden', row: 6, hidden: true }]))
    const hide = await run(['sheet', 'apply', book, '--ops', ops, '--json'])
    expect(hide.code, hide.stdout).toBe(0)
    const { r, out } = await film(dir, { file: book, kind: 'race', style: 'swiss', seconds: 20 })
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.film).toMatchObject({ names: 2, periods: 2, along: 'rows' })
    expect(r.json().detail.film.notices.join()).toMatch(
      /1 hidden.*1 row\(s\) or column\(s\) of totals/,
    )

    writeFileSync(csv, 'City,Year,Stays\nLisbon,2022,5\nLisbon,2023,77\n')
    const again = join(dir, 'again.glad')
    const spec = { file: csv, film: out, kind: 'line' }
    const made = await run([
      'design',
      'create',
      '--data',
      JSON.stringify(spec),
      '--out',
      again,
      '--json',
    ])
    expect(made.code, made.stdout).toBe(0)
    expect(made.json().detail.film).toMatchObject({ kind: 'line', seconds: 20 })
    const [before, after] = [await readGladFile(out), await readGladFile(again)]
    expect(after.id).toBe(before.id)
    expect(after.pages[1]!.background).toBe('#F5F5F2')
    expect(texts(after.pages[1]!.elements)).toContain('77')
    const wrong = await film(tempDir(), { file: csv, film: again, portrait: true })
    expect(wrong.r.json().message).toContain('keeps its shape')
  })

  it('says what is wrong with the table', async () => {
    const dir = tempDir()
    const csv = join(dir, 'stays.csv')
    writeFileSync(csv, 'City,2021,2022\nLisbon,-4,-5\nPorto,3,2\n')
    const wrong = async (spec: Record<string, unknown>) => {
      const { r } = await film(dir, spec)
      expect(r.code).toBe(1)
      return r.json().message as string
    }
    expect(await wrong({ file: csv, kind: 'ring' })).toContain('negative')
    expect(await wrong({ file: csv, kind: 'pie' })).toContain('race, columns, line, ring')
    expect(await wrong({ file: csv, colour: 'red' })).toContain('unknown field "colour"')
    expect(await wrong({ file: csv, range: 'A1:A3' })).toContain('no table')
    expect(await wrong({})).toContain('file is missing')
    const wide = join(dir, 'wide.csv')
    const years = Array.from({ length: 100 }, (_, i) => 1920 + i)
    writeFileSync(wide, `City,${years}\nA,${years.map(() => 1)}\nB,${years.map(() => 2)}\n`)
    expect(await wrong({ file: wide })).toContain('name the table in range')
  })
})
