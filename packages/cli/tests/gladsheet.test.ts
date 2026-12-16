// SPDX-License-Identifier: Apache-2.0
// .gladsheet in the CLI (docs/spec/gladsheet.md, CLI and MCP; acceptance names).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { isGladsheetZip, packGladsheet, unpackGladsheet } from '@gladoffice/gladsheet'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readPackageFolder } from '../src/package-folder'
import { run, tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const XLSX = join(REPO, 'fixtures/sheets/08-formulas-basic-shared.xlsx')

/**
 * the values and formulas `sheet read` gives for the active sheet; numbers to 12 significant
 * digits (the engine's results and Excel's cached ones differ in the last bit)
 */
async function cells(
  path: string,
): Promise<{ rows: unknown[][]; formulas: Record<string, string> }> {
  const r = await run(['sheet', 'read', path, '--json'])
  expect(r.code, r.stderr).toBe(0)
  const { rows, formulas } = r.json().detail as {
    rows: unknown[][]
    formulas: Record<string, string>
  }
  const round = (v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(12)) : v)
  return { rows: rows.map((row) => row.map(round)), formulas }
}

/** the .gst text entries of a folder form, by path */
function gstFiles(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const [name, bytes] of readPackageFolder(dir))
    if (name.endsWith('.gst')) out.set(name, Buffer.from(bytes).toString('utf-8'))
  return out
}

/** the row ids of a .gst text, in order */
const rowIds = (text: string) => [...text.matchAll(/^row (\S+)/gm)].map((m) => m[1])

const ops = (dir: string, list: Record<string, unknown>[]) => {
  const path = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(path, JSON.stringify(list))
  return path
}

describe('gladoffice and .gladsheet', () => {
  it('convert xlsx to gladsheet and back', async () => {
    const dir = tempDir()
    const zip = join(dir, 'budget.gladsheet')
    const c = await run(['convert', XLSX, zip, '--json'])
    expect(c.code, c.stderr).toBe(0)
    expect(isGladsheetZip(new Uint8Array(readFileSync(zip)))).toBe(true)
    // --to and --out say the same
    mkdirSync(join(dir, 'b'))
    const zip2 = join(dir, 'b', 'budget.gladsheet')
    expect((await run(['convert', XLSX, '--to', 'gladsheet', '--out', zip2])).code).toBe(0)
    expect(readFileSync(zip2)).toEqual(readFileSync(zip))

    // back to xlsx: the same cells as read, the formulas computed on read
    const back = join(dir, 'back.xlsx')
    const b = await run(['convert', zip, '--to', 'xlsx', '--out', back, '--json'])
    expect(b.code, b.stderr).toBe(0)
    // a .gladsheet stores no formula results: the xlsx keeps none (spreadsheet.md, Conversions)
    expect(b.json().detail.cached_values).toBe(false)
    const original = await cells(XLSX)
    expect(await cells(back)).toEqual(original)
    // a target of the xlsx, through the decoded workbook
    const csv = join(dir, 'budget.csv')
    expect((await run(['convert', zip, csv])).code).toBe(0)
    const fromXlsx = join(dir, 'from-xlsx.csv')
    expect((await run(['convert', XLSX, fromXlsx])).code).toBe(0)
    // the xlsx's own cached results against results computed from the .gladsheet: sums may
    // differ in the last bits of a double (Excel's order of addition)
    const fields = (file: string) =>
      readFileSync(file, 'utf-8')
        .split('\n')
        .map((line) => line.split(','))
    const ours = fields(csv)
    const theirs = fields(fromXlsx)
    expect(ours.map((row) => row.length)).toEqual(theirs.map((row) => row.length))
    ours.forEach((row, r) =>
      row.forEach((field, c) => {
        const other = theirs[r]![c]!
        const [x, y] = [Number(field), Number(other)]
        if (field !== '' && other !== '' && Number.isFinite(x) && Number.isFinite(y))
          expect(Math.abs(x - y), `${r},${c}`).toBeLessThanOrEqual(Math.abs(y) * 1e-12)
        else expect(field).toBe(other)
      }),
    )
  })

  it('a gladsheet with macros converts to xlsm with them and to xlsx without them', async () => {
    const dir = tempDir()
    const zip = join(dir, 'macros.gladsheet')
    const xlsm = join(REPO, 'apps/sheets/fixtures/compatibility-macro.xlsm')
    const c = await run(['convert', xlsm, zip])
    expect(c.code, c.stderr).toBe(0)
    const names = (path: string) => Object.keys(unzipSync(new Uint8Array(readFileSync(path))))
    const kept = join(dir, 'kept.xlsm')
    const k = await run(['convert', zip, kept, '--json'])
    expect(k.code, k.stderr || k.stdout).toBe(0)
    expect(names(kept)).toContain('xl/vbaProject.bin')
    const dropped = join(dir, 'dropped.xlsx')
    const d = await run(['convert', zip, dropped, '--json'])
    expect(d.code, d.stderr || d.stdout).toBe(0)
    expect(d.json().detail.macros_removed).toBe(true)
    expect(names(dropped).some((name) => /vbaProject/i.test(name))).toBe(false)
  })

  it('convert to a gladsheet folder', async () => {
    const dir = tempDir()
    const folder = join(dir, 'budget.gladsheet')
    const c = await run(['convert', XLSX, `${folder}/`, '--json'])
    expect(c.code, c.stderr).toBe(0)
    expect(statSync(folder).isDirectory()).toBe(true)
    // the folder holds exactly the ZIP's entries
    mkdirSync(join(dir, 'zip'))
    const zip = join(dir, 'zip', 'budget.gladsheet')
    expect((await run(['convert', XLSX, zip])).code).toBe(0)
    const fromZip = unpackGladsheet(new Uint8Array(readFileSync(zip)))
    expect(readPackageFolder(folder)).toEqual(fromZip)
    // --folder says the same
    mkdirSync(join(dir, 'flagged'))
    const flagged = join(dir, 'flagged', 'budget.gladsheet')
    expect(
      (await run(['convert', XLSX, '--to', 'gladsheet', '--out', flagged, '--folder'])).code,
    ).toBe(0)
    expect(readPackageFolder(flagged)).toEqual(fromZip)
    // and the folder converts back
    const back = join(dir, 'back.xlsx')
    expect((await run(['convert', folder, back])).code).toBe(0)
    expect(await cells(back)).toEqual(await cells(XLSX))
  })

  it('sheet read and apply accept a gladsheet file and folder', async () => {
    const dir = tempDir()
    const zip = join(dir, 'book.gladsheet')
    const folder = join(dir, 'folder.gladsheet')
    expect((await run(['convert', XLSX, zip])).code).toBe(0)
    expect((await run(['convert', XLSX, `${folder}/`])).code).toBe(0)
    const original = await cells(XLSX)
    expect(await cells(zip)).toEqual(original)
    expect(await cells(folder)).toEqual(original)
    expect((await run(['sheet', 'check', folder, '--json'])).code).toBe(0)

    // a git checkout keeps its .git beside the entries
    mkdirSync(join(folder, '.git'))
    writeFileSync(join(folder, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    const before = gstFiles(folder)
    const edit = ops(dir, [{ op: 'setCell', address: 'B8', value: 4 }])
    let written: string[] = []
    for (const path of [zip, folder]) {
      const r = await run(['sheet', 'apply', path, '--ops', edit, '--json'])
      expect(r.code, r.stderr).toBe(0)
      written = r.json().detail.gladsheet.written ?? []
      const after = await cells(path)
      expect(after.rows[7]![1]).toBe(4)
      // the formulas that read it were calculated again
      expect(after.rows[7]![3]).toBe(4 * 189.5)
    }
    expect(isGladsheetZip(new Uint8Array(readFileSync(zip)))).toBe(true)
    expect(existsSync(join(folder, '.git', 'HEAD'))).toBe(true)
    // only the changed sheet was written, and a one-cell edit changes one line and no ids
    const after = gstFiles(folder)
    const changed = [...after.keys()].filter((name) => before.get(name) !== after.get(name))
    expect(changed).toHaveLength(1)
    expect(written).toEqual(changed)
    const [oldLines, newLines] = [before, after].map((m) => m.get(changed[0]!)!.split('\n'))
    expect(newLines).toHaveLength(oldLines!.length)
    expect(newLines!.filter((line, i) => line !== oldLines![i])).toHaveLength(1)
    expect(rowIds(newLines!.join('\n'))).toEqual(rowIds(oldLines!.join('\n')))

    // --cells takes the same path, and an --out .gladsheet gets the input's ids
    const cellsFile = join(dir, 'cells.json')
    writeFileSync(cellsFile, JSON.stringify([{ cell: 'B9', value: 2 }]))
    const out = join(dir, 'out.gladsheet')
    const r = await run([
      'sheet',
      'apply',
      folder,
      '--cells',
      cellsFile,
      '--out',
      `${out}/`,
      '--json',
    ])
    expect(r.code, r.stderr).toBe(0)
    expect(statSync(out).isDirectory()).toBe(true)
    expect((await cells(out)).rows[8]![1]).toBe(2)
    const name = changed[0]!
    expect(rowIds(gstFiles(out).get(name)!)).toEqual(rowIds(after.get(name)!))
  })

  it('the name is never taken from the file or folder name: renaming changes no byte', async () => {
    const dir = tempDir()
    const one = join(dir, 'one.gladsheet')
    const two = join(dir, 'two.gladsheet')
    expect((await run(['convert', XLSX, `${one}/`])).code).toBe(0)
    expect((await run(['convert', XLSX, `${two}/`])).code).toBe(0)
    expect(readPackageFolder(one)).toEqual(readPackageFolder(two))
    expect(JSON.parse(readFileSync(join(one, 'workbook.json'), 'utf-8')).name).toBeUndefined()
    const before = readPackageFolder(one)
    const renamed = join(dir, 'renamed.gladsheet')
    renameSync(one, renamed)
    const again = await run(['convert', XLSX, `${renamed}/`, '--force', '--json'])
    expect(again.code, again.stderr).toBe(0)
    expect(again.json().detail.gladsheet.written).toEqual([])
    expect(readPackageFolder(renamed)).toEqual(before)
  })

  it('a gladsheet of a newer minor opens read-only: check warns and no write goes over it', async () => {
    const dir = tempDir()
    const folder = join(dir, 'newer.gladsheet')
    expect((await run(['convert', XLSX, `${folder}/`])).code).toBe(0)
    const json = join(folder, 'workbook.json')
    writeFileSync(
      json,
      readFileSync(json, 'utf-8').replace('"minor": 0,', '"minor": 1,\n  "colour": "red",'),
    )
    const snapshot = readPackageFolder(folder)
    const check = await run(['gladsheet', 'check', folder])
    expect(check.code, check.stderr).toBe(0)
    expect(check.stdout).toContain('made by a newer GladOffice')
    // it reads, and an edit in place or a conversion over it is refused and changes nothing
    const cellsFile = join(dir, 'cells.json')
    writeFileSync(cellsFile, JSON.stringify([{ cell: 'B9', value: 2 }]))
    const refused = await run(['sheet', 'apply', folder, '--cells', cellsFile, '--json'])
    expect(refused.code).toBe(2)
    expect(refused.stdout + refused.stderr).toContain('newer GladOffice')
    expect((await run(['convert', XLSX, `${folder}/`, '--force'])).code).toBe(2)
    expect((await run(['gladsheet', 'check', folder, '--reviewed'])).code).toBe(2)
    expect(readPackageFolder(folder)).toEqual(snapshot)
    expect((await cells(folder)).rows.length).toBeGreaterThan(0)
    // a copy elsewhere is the Save As, at minor 0
    const copy = join(dir, 'copy.gladsheet')
    const saved = await run([
      'sheet',
      'apply',
      folder,
      '--cells',
      cellsFile,
      '--out',
      copy,
      '--json',
    ])
    expect(saved.code, saved.stderr).toBe(0)
    const copied = unpackGladsheet(new Uint8Array(readFileSync(copy)))
    expect(JSON.parse(Buffer.from(copied.get('workbook.json')!).toString('utf-8'))).toMatchObject({
      schema: 1,
      minor: 0,
    })
    expect((await cells(copy)).rows[8]![1]).toBe(2)
  })

  it('a packed gladsheet of a newer minor opens read-only: no write goes over the file', async () => {
    const dir = tempDir()
    const file = join(dir, 'newer.gladsheet')
    expect((await run(['convert', XLSX, file])).code).toBe(0)
    const files = unpackGladsheet(new Uint8Array(readFileSync(file)))
    const meta = Buffer.from(files.get('workbook.json')!).toString('utf-8')
    files.set(
      'workbook.json',
      new Uint8Array(Buffer.from(meta.replace('"minor": 0,', '"minor": 1,\n  "colour": "red",'))),
    )
    writeFileSync(file, packGladsheet(files))
    const before = readFileSync(file)
    const check = await run(['gladsheet', 'check', file])
    expect(check.code, check.stderr).toBe(0)
    expect(check.stdout).toContain('made by a newer GladOffice')
    const cellsFile = join(dir, 'cells.json')
    writeFileSync(cellsFile, JSON.stringify([{ cell: 'B9', value: 2 }]))
    const refused = await run(['sheet', 'apply', file, '--cells', cellsFile, '--json'])
    expect(refused.code).toBe(2)
    expect(refused.json().code).toBe('output_exists')
    expect(refused.stdout + refused.stderr).toContain('newer GladOffice')
    expect((await run(['convert', XLSX, file, '--force'])).code).toBe(2)
    expect((await run(['gladsheet', 'check', file, '--reviewed'])).code).toBe(2)
    expect(readFileSync(file).equals(before)).toBe(true)
    expect((await cells(file)).rows.length).toBeGreaterThan(0)
  })

  it('gladsheet check names a conflict marker', async () => {
    const dir = tempDir()
    const folder = join(dir, 'book.gladsheet')
    expect((await run(['convert', XLSX, `${folder}/`])).code).toBe(0)
    expect((await run(['gladsheet', 'check', folder])).code).toBe(0)
    // a note put in the folder: sheet check (sheet_check over MCP) warns as gladsheet check does
    writeFileSync(join(folder, 'notes.txt'), 'to do')
    const noted = await run(['sheet', 'check', folder, '--json'])
    expect(JSON.stringify(noted.json().detail)).toContain('gladsheet_unknown-entry')
    rmSync(join(folder, 'notes.txt'))
    const [name, text] = [...gstFiles(folder)][0]!
    const lines = text.split('\n')
    lines.splice(1, 0, '<<<<<<< ours', lines[1]!, '=======', '>>>>>>> theirs')
    writeFileSync(join(folder, ...name.split('/')), lines.join('\n'))
    const r = await run(['gladsheet', 'check', folder])
    expect(r.code).not.toBe(0)
    expect(r.stderr).toContain(`${name}:2`)
    // sheet check names it too, as an error
    const s = await run(['sheet', 'check', folder, '--json'])
    expect(s.json().detail.issues[0]).toMatchObject({ level: 'error', path: `${name}:2` })
    // and the other commands refuse the file with its file and line
    const read = await run(['sheet', 'read', folder])
    expect(read.code).not.toBe(0)
    expect(read.stderr).toContain(`${name}:`)
  })

  it('gladsheet check reports a review issue and --reviewed clears it', async () => {
    const dir = tempDir()
    const base = join(dir, 'base.gladsheet')
    expect((await run(['convert', XLSX, `${base}/`])).code).toBe(0)
    // two branches each insert a row into Budget; a merge keeps both saves' layout marks
    const [a, b] = ['a.gladsheet', 'b.gladsheet'].map((n) => join(dir, n))
    for (const [copy, row] of [
      [a!, 6],
      [b!, 10],
    ] as const) {
      cpSync(base, copy, { recursive: true })
      const r = await run([
        'sheet',
        'apply',
        copy,
        '--ops',
        ops(dir, [{ op: 'insertRows', row, count: 1 }]),
        '--json',
      ])
      expect(r.code, r.stderr).toBe(0)
    }
    expect((await run(['gladsheet', 'check', a!])).code).toBe(0)
    cpSync(join(b!, 'marks'), join(a!, 'marks'), { recursive: true })

    const r = await run(['gladsheet', 'check', a!, '--json'])
    expect(r.code).not.toBe(0)
    const issues = JSON.parse(r.stdout).detail.issues as { severity: string; sheet?: string }[]
    expect(issues.filter((i) => i.severity === 'review').map((i) => i.sheet)).toContain('Budget')
    const s = await run(['sheet', 'check', a!, '--json'])
    expect(s.code).toBe(0)
    expect(s.json().detail.issues[0]).toMatchObject({
      code: 'gladsheet_rows-moved',
      sheet: 'Budget',
    })

    const reviewed = await run(['gladsheet', 'check', a!, '--reviewed', '--json'])
    expect(reviewed.code, reviewed.stderr).toBe(0)
    expect(reviewed.json().detail.issues).toEqual([])
    expect((await run(['gladsheet', 'check', a!])).code).toBe(0)
  })
})
