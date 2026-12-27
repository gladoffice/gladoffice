// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladsheet.md, Acceptance: .gladsheet in git with the real CLI engine path. A base
// workbook (order rows with row formulas and a total, a summary sheet that sums them across
// sheets, a defined name, a merged title, styles) is committed as a .gladsheet folder; two
// branches each edit it with `sheet apply` (the engine save, ids carried, layout marks
// written), and plain `git merge` (no attributes, no driver) joins them. The scenarios are the
// proof of concept's (tmp/gladsheet-poc, RESULTS.md section 6): every clean merge reopens
// valid, the merges the proof of concept made with id-cell plain git are clean and right, and
// every clean merge that is not what the two edits made in sequence carries a review issue.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8 } from 'fflate'
import { afterAll, describe, expect, it } from 'vitest'
import {
  checkGladsheet,
  gladsheetToXlsx,
  xlsxToGladsheet,
  type GladsheetFiles,
} from '@gladoffice/gladsheet'
import { readPackageFolder } from '../src/package-folder'
import { run } from './helpers'

const hasGit = spawnSync('git', ['--version']).status === 0
const work = mkdtempSync(join(tmpdir(), 'gladsheet-merge-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

/** order rows of the base: rows 4 to LAST, the total two rows below */
const N = 300
const LAST = 3 + N
const TOTAL = LAST + 2

type Op = Record<string, unknown>
const sc = (sheet: string, address: string, value: unknown): Op => ({
  op: 'setCell',
  sheet,
  address,
  value,
})
const ins = (row: number, count = 1): Op => ({ op: 'insertRows', sheet: 'Orders', row, count })
const fmt = (range: string, format: Record<string, unknown>): Op => ({
  op: 'formatRange',
  sheet: 'Orders',
  range,
  format,
})
const formula = (sheet: string, address: string, text: string): Op => ({
  op: 'setFormula',
  sheet,
  address,
  formula: text,
})

/** `sheet apply` through the CLI, as an agent runs it */
async function apply(target: string, ops: Op[]): Promise<void> {
  const file = join(work, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  const r = await run(['sheet', 'apply', target, '--ops', file, '--json'])
  expect(r.code, `${target}: ${r.stdout}${r.stderr}`).toBe(0)
}

/** The base workbook, made with the CLI: create from data, then the layout and the name. */
async function baseWorkbook(): Promise<string> {
  const regions = ['North', 'South', 'East', 'West']
  const products = ['Keyboard', 'Mouse', 'Dock', 'Headset', 'Monitor', 'Webcam']
  const orders: unknown[][] = [
    ['Order book 2026'],
    [],
    ['Order', 'Date', 'Region', 'Product', 'Qty', 'Price', 'Amount', 'Status'],
  ]
  for (let k = 0; k < N; k++) {
    const r = 4 + k
    orders.push([
      `SO-${10000 + k}`,
      46023 + (k % 300),
      regions[k % 4],
      products[k % 6],
      1 + ((k * 7) % 40),
      20 + ((k * 13) % 200),
      `=E${r}*F${r}`,
      k % 3 ? 'Paid' : 'Open',
    ])
  }
  orders.push([], [null, null, null, null, null, 'Total', `=SUM(G4:G${LAST})`])
  const summary: unknown[][] = [['Tax rate', 0.19], [], ['Region', 'Amount', 'Tax']]
  regions.forEach((region, i) => {
    const r = 4 + i
    summary.push([
      region,
      `=SUMIF(Orders!C4:C${LAST},A${r},Orders!G4:G${LAST})`,
      `=B${r}*Summary!$B$1`,
    ])
  })
  summary.push([], ['Total', '=SUM(B4:B7)', '=SUM(C4:C7)'])
  const data = join(work, 'base.json')
  writeFileSync(
    data,
    JSON.stringify({
      sheets: [
        { name: 'Orders', rows: orders },
        { name: 'Summary', rows: summary },
        { name: 'Notes', rows: [['Notes'], ['Prices in EUR.'], ['Reviewed']] },
      ],
    }),
  )
  const xlsx = join(work, 'base.xlsx')
  const c = await run(['create', '--type', 'xlsx', '--from', data, '--out', xlsx, '--json'])
  expect(c.code, c.stdout + c.stderr).toBe(0)
  const fill = { fillColor: '#DDEBF7' }
  await apply(xlsx, [
    { op: 'mergeCells', sheet: 'Orders', range: 'A1:H1' },
    fmt('A1', { bold: true, fontSize: 14 }),
    fmt('A3:H3', { bold: true, ...fill, border: { type: 'bottom' } }),
    fmt(`B4:B${LAST}`, { numberFormat: 'yyyy-mm-dd' }),
    fmt(`F4:G${TOTAL}`, { numberFormat: '#,##0.00' }),
    fmt(`F${TOTAL}`, { bold: true }),
    ...[90, 90, 70, 90, 60, 70, 90, 70].map((widthPx, i) => ({
      op: 'setColWidth',
      sheet: 'Orders',
      column: 'ABCDEFGH'[i],
      widthPx,
    })),
    { op: 'setFreeze', sheet: 'Orders', rows: 3, columns: 0 },
    { op: 'formatRange', sheet: 'Summary', range: 'A3:C3', format: { bold: true, ...fill } },
  ])
  await apply(xlsx, [{ op: 'addDefinedName', name: 'TaxRate', ref: 'Summary!$B$1' }])
  return xlsx
}

interface Scenario {
  id: string
  a: Op[]
  b: Op[]
  /** the two edits in sequence; none when they really clash */
  both?: Op[]
  /**
   * clean: the proof of concept's id-cell plain git merged it right, so must this;
   * conflict: a genuine clash, git must stop; may: either, but a clean merge that is not
   * `both` needs a review issue; review: a clean merge needs a review issue (the silent
   * corruptions of positional text)
   */
  expect: 'clean' | 'conflict' | 'may' | 'review'
  /** review: a cell the review issues must name (a formula that may be a row off) */
  names?: string
}
const S = (
  id: string,
  a: Op[],
  b: Op[],
  both: Op[] | undefined,
  expect: Scenario['expect'],
  names?: string,
): Scenario => ({
  id,
  a,
  b,
  both,
  expect,
  ...(names ? { names } : {}),
})
const chart = (sheet: string, dataRange: string, title: string, anchorCell: string): Op => ({
  op: 'addChart',
  sheet,
  chartType: sheet === 'Notes' ? 'pie' : 'column',
  dataRange,
  title,
  anchorCell,
})
const name2 = { op: 'addDefinedName', name: 'Rate2', ref: 'Summary!$B$1' }
const disc = { op: 'addDefinedName', name: 'Disc', ref: 'Summary!$B$9' }
const cfA = {
  op: 'addConditionalFormat',
  sheet: 'Orders',
  range: 'E4:E100',
  rule: { kind: 'number', operator: 'greaterThan', value: 30, format: { fillColor: '#FFC7CE' } },
}
const cfB = {
  op: 'addConditionalFormat',
  sheet: 'Orders',
  range: 'F4:F100',
  rule: { kind: 'number', operator: 'lessThan', value: 40, format: { fillColor: '#C6EFCE' } },
}
const dvA = {
  op: 'setDataValidation',
  sheet: 'Orders',
  range: 'C4:C100',
  validation: { kind: 'list', values: ['North', 'South', 'East', 'West'] },
}
const dvB = {
  op: 'setDataValidation',
  sheet: 'Orders',
  range: 'H4:H100',
  validation: { kind: 'list', values: ['Open', 'Paid'] },
}
const note = { op: 'setNote', sheet: 'Orders', address: 'A10', text: 'Check this' }
const link = {
  op: 'setHyperlink',
  sheet: 'Orders',
  address: 'A20',
  target: 'https://example.org/x',
}
const notesData = {
  op: 'setRange',
  sheet: 'Notes',
  start: 'A5',
  values: [
    ['x', 1],
    ['y', 2],
    ['z', 3],
  ],
}
const total = (row: number) => `=SUM(Orders!G4:G${row})`

const SCENARIOS: Scenario[] = [
  S(
    's01',
    [sc('Orders', 'E10', 99)],
    [sc('Orders', 'H250', 'Void')],
    [sc('Orders', 'E10', 99), sc('Orders', 'H250', 'Void')],
    'clean',
  ),
  S(
    's02',
    [sc('Orders', 'E10', 99)],
    [sc('Orders', 'F10', 55)],
    [sc('Orders', 'E10', 99), sc('Orders', 'F10', 55)],
    'may',
  ),
  S(
    's03',
    [sc('Orders', 'E10', 99)],
    [sc('Orders', 'E11', 98)],
    [sc('Orders', 'E10', 99), sc('Orders', 'E11', 98)],
    'clean',
  ),
  S('s04', [sc('Orders', 'E10', 99)], [sc('Orders', 'E10', 98)], undefined, 'conflict'),
  S(
    's05',
    [sc('Orders', 'E10', 99)],
    [sc('Orders', 'E10', 99)],
    [sc('Orders', 'E10', 99)],
    'clean',
  ),
  S(
    's06',
    [sc('Notes', 'A4', 'From A')],
    [sc('Notes', 'A5', 'From B')],
    [sc('Notes', 'A4', 'From A'), sc('Notes', 'A5', 'From B')],
    'may',
  ),
  S('s07', [sc('Notes', 'A4', 'From A')], [sc('Notes', 'A4', 'From B')], undefined, 'conflict'),
  S('s08', [ins(100)], [ins(250)], [ins(100), ins(251)], 'review'),
  S('s09', [ins(100)], [ins(100)], [ins(100, 2)], 'review'),
  S(
    's10',
    [ins(100)],
    [sc('Orders', 'H250', 'Void')],
    [ins(100), sc('Orders', 'H251', 'Void')],
    'clean',
  ),
  S(
    's11',
    [sc('Orders', 'E10', 99)],
    [sc('Notes', 'A2', 'Prices in USD.')],
    [sc('Orders', 'E10', 99), sc('Notes', 'A2', 'Prices in USD.')],
    'clean',
  ),
  S(
    's12',
    [{ op: 'addSheet', name: 'Archive' }],
    [{ op: 'addSheet', name: 'Budget' }],
    [
      { op: 'addSheet', name: 'Archive' },
      { op: 'addSheet', name: 'Budget' },
    ],
    'clean',
  ),
  S(
    's13',
    [{ op: 'addSheet', name: 'Archive' }],
    [{ op: 'addSheet', name: 'Archive' }],
    [{ op: 'addSheet', name: 'Archive' }],
    'may',
  ),
  S(
    's14',
    [fmt('A10:H10', { bold: true, fillColor: '#FFEEAA' })],
    [fmt('A200:H200', { italic: true, fontColor: '#C00000' })],
    [
      fmt('A10:H10', { bold: true, fillColor: '#FFEEAA' }),
      fmt('A200:H200', { italic: true, fontColor: '#C00000' }),
    ],
    'clean',
  ),
  S(
    's15',
    [fmt('A10:H10', { fillColor: '#FFFF00' })],
    [fmt('A200:H200', { fillColor: '#FFFF00' })],
    [fmt('A10:H10', { fillColor: '#FFFF00' }), fmt('A200:H200', { fillColor: '#FFFF00' })],
    'clean',
  ),
  S(
    's16',
    [sc('Orders', 'E10', 99)],
    [formula('Summary', 'D4', '=B4/B9'), sc('Summary', 'D3', 'Share')],
    [sc('Orders', 'E10', 99), formula('Summary', 'D4', '=B4/B9'), sc('Summary', 'D3', 'Share')],
    'clean',
  ),
  S(
    's17',
    [{ op: 'deleteRows', sheet: 'Orders', row: 100, count: 1 }],
    [sc('Orders', 'E100', 99)],
    undefined,
    'conflict',
  ),
  S(
    's18',
    [{ op: 'insertCols', sheet: 'Orders', column: 'D', count: 1 }],
    [sc('Orders', 'H250', 'Void')],
    [{ op: 'insertCols', sheet: 'Orders', column: 'D', count: 1 }, sc('Orders', 'I250', 'Void')],
    'may',
  ),
  S(
    's19',
    [{ op: 'setColWidth', sheet: 'Orders', column: 'C', widthPx: 150 }],
    [{ op: 'setColWidth', sheet: 'Orders', column: 'E', widthPx: 90 }],
    [
      { op: 'setColWidth', sheet: 'Orders', column: 'C', widthPx: 150 },
      { op: 'setColWidth', sheet: 'Orders', column: 'E', widthPx: 90 },
    ],
    'clean',
  ),
  S('s20', [name2], [disc], [name2, disc], 'may'),
  S(
    's21',
    [ins(100)],
    [formula('Summary', 'D9', total(LAST))],
    [ins(100), formula('Summary', 'D9', total(LAST + 1))],
    'review',
  ),
  S(
    's22',
    [sc('Orders', `A${TOTAL + 5}`, 'SO-A')],
    [sc('Orders', `A${TOTAL + 6}`, 'SO-B')],
    [sc('Orders', `A${TOTAL + 5}`, 'SO-A'), sc('Orders', `A${TOTAL + 6}`, 'SO-B')],
    'may',
  ),
  S(
    's23',
    [fmt('A10:H10', { fillColor: '#FFFF00' })],
    [fmt('A10:H10', { fillColor: '#00FF00' })],
    undefined,
    'conflict',
  ),
  S(
    's24',
    [formula('Orders', 'G10', '=E10*F10*1.1')],
    [sc('Orders', 'E10', 99)],
    [formula('Orders', 'G10', '=E10*F10*1.1'), sc('Orders', 'E10', 99)],
    'clean',
  ),
  S(
    's25',
    [chart('Orders', 'E3:G20', 'A chart', 'K3')],
    [notesData, chart('Notes', 'A5:B7', 'B chart', 'F3')],
    [
      chart('Orders', 'E3:G20', 'A chart', 'K3'),
      notesData,
      chart('Notes', 'A5:B7', 'B chart', 'F3'),
    ],
    'may',
  ),
  // the format review's scenario: one branch inserts a row, the other inserts one lower down
  // and writes a formula that points into the sheet in the same save; the check names the cell
  S(
    's29',
    [ins(100)],
    [ins(250), formula('Summary', 'D9', total(LAST + 1))],
    [ins(100), ins(251), formula('Summary', 'D9', total(LAST + 2))],
    'review',
    'Summary!D9',
  ),
  S('s26', [cfA], [cfB], [cfA, cfB], 'may'),
  S('s27', [dvA], [dvB], [dvA, dvB], 'may'),
  S('s28', [note], [link], [note, link], 'may'),
  // a chart on one branch and a value outside its range on the other: the merged chart is the
  // one the edits in sequence give (its series, title and cache are content)
  S(
    's30',
    [chart('Orders', 'E3:G20', 'A chart', 'K3')],
    [sc('Summary', 'D12', 5)],
    [chart('Orders', 'E3:G20', 'A chart', 'K3'), sc('Summary', 'D12', 5)],
    'clean',
  ),
]

const git = (cwd: string, args: string[]) =>
  spawnSync(
    'git',
    [
      '-c',
      'core.autocrlf=false',
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  )

/**
 * What a merge must get right, compared with the two edits made in sequence: every sheet's
 * text with the row ids left out (new rows get new ids), and the sheet's order key and xlsx
 * part name (two sheets added on two branches may tie; the decoder allocates the part names),
 * and the defined names, and the charts and drawings kept as parts (gladsheet.md: no silent
 * corruption without an issue), compared as a set since each branch numbers its own new parts.
 * Layout marks are not content.
 */
function content(files: GladsheetFiles): Map<string, string> {
  const out = new Map<string, string>()
  const parts = new Map<string, string[]>()
  for (const [path, bytes] of files) {
    if (path === 'names.txt') out.set(path, strFromU8(bytes))
    const visual = /^parts\/xl\/(charts|drawings)\/[^/]+\.xml$/.exec(path)
    if (visual) parts.set(visual[1]!, [...(parts.get(visual[1]!) ?? []), strFromU8(bytes)])
    if (!path.endsWith('.gst')) continue
    const text = strFromU8(bytes)
      .replace(/^row \S+/gm, 'row')
      .replace(/^(#sheet .*?) order=\S+/m, '$1')
      .replace(/^(#sheet .*?) part=\S+/m, '$1')
    out.set(/^#sheet name=("(?:[^"\\]|\\.)*"|\S+)/m.exec(text)?.[1] ?? path, text)
  }
  // each new drawing gets a creation id of its own
  const same = (xml: string) => xml.replace(/<a16:creationId\b[^>]*>/g, '')
  for (const [kind, texts] of parts) out.set(kind, texts.map(same).sort().join('\n'))
  return out
}

/** the sheets whose content differs, for the table */
function differences(merged: GladsheetFiles, both: GladsheetFiles): string[] {
  const [m, b] = [content(merged), content(both)]
  return [...new Set([...m.keys(), ...b.keys()])].filter((k) => m.get(k) !== b.get(k))
}

interface Outcome {
  merge: 'clean' | 'conflict'
  review: string[]
  differs: string[]
  problems: string[]
}

let baseRepo: string | undefined
async function repository(): Promise<string> {
  if (baseRepo) return baseRepo
  const xlsx = await baseWorkbook()
  const dir = join(work, 'base-repo')
  mkdirSync(dir)
  git(dir, ['init', '-q', '-b', 'main'])
  const c = await run(['convert', xlsx, join(dir, 'book.gladsheet/'), '--json'])
  expect(c.code, c.stderr).toBe(0)
  git(dir, ['add', '-A'])
  git(dir, ['commit', '-q', '-m', 'base'])
  baseRepo = dir
  return dir
}

async function runScenario(s: Scenario): Promise<Outcome> {
  const base = await repository()
  const dir = join(work, s.id)
  git(work, ['clone', '-q', base, dir])
  const book = join(dir, 'book.gladsheet')
  for (const [branch, ops] of [
    ['A', s.a],
    ['B', s.b],
  ] as const) {
    git(dir, ['checkout', '-q', '-b', branch, 'main'])
    await apply(book, ops)
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-q', '-m', branch])
  }
  git(dir, ['checkout', '-q', 'A'])
  const outcome: Outcome = { merge: 'clean', review: [], differs: [], problems: [] }
  if (git(dir, ['merge', '--no-edit', 'B']).status !== 0) return { ...outcome, merge: 'conflict' }
  const merged = readPackageFolder(book)
  const issues = checkGladsheet(merged)
  outcome.review = issues.filter((i) => i.severity === 'review').map((i) => i.message)
  outcome.problems = issues.filter((i) => i.severity === 'error').map((i) => i.message)
  try {
    gladsheetToXlsx(merged)
  } catch (e) {
    outcome.problems.push(`cannot decode: ${(e as Error).message}`)
  }
  // the engine reopens the merged workbook
  const read = await run(['sheet', 'read', book, '--stats', '--json'])
  if (read.code !== 0) outcome.problems.push(`cannot reopen: ${read.stdout}${read.stderr}`)
  if (s.both) {
    const expected = join(work, `${s.id}-both.gladsheet`)
    cpSync(join(base, 'book.gladsheet'), expected, { recursive: true })
    await apply(expected, s.both)
    outcome.differs = differences(merged, readPackageFolder(expected))
  }
  return outcome
}

/** what is wrong with an outcome, by the scenario's expectation */
function wrong(s: Scenario, r: Outcome): string[] {
  const out = r.problems.map((p) => `${s.id}: ${p}`)
  if (s.expect === 'conflict')
    return r.merge === 'clean' ? [...out, `${s.id}: merged a genuine conflict`] : out
  if (r.merge === 'conflict') return s.expect === 'clean' ? [...out, `${s.id}: conflict`] : out
  if (s.expect === 'clean') {
    if (r.differs.length)
      out.push(`${s.id}: differs from the edits in sequence (${r.differs.join(', ')})`)
    if (r.review.length)
      out.push(`${s.id}: a review issue on a clean merge: ${r.review.join('; ')}`)
  }
  if (s.expect === 'review' && !r.review.length) out.push(`${s.id}: no review issue`)
  if (s.names && !r.review.some((m) => m.includes(s.names!)))
    out.push(`${s.id}: no review issue names ${s.names}: ${r.review.join('; ')}`)
  if (s.expect === 'may' && r.differs.length && !r.review.length)
    out.push(`${s.id}: silently differs (${r.differs.join(', ')})`)
  return out
}

describe.skipIf(!hasGit)('.gladsheet in git', () => {
  it('git merge of two branches merges cleanly where the proof of concept merged, every clean merge reopens valid, and every silent corruption is a review issue', async () => {
    const table: string[] = []
    const problems: string[] = []
    for (const s of SCENARIOS) {
      const r = await runScenario(s)
      const notes = [
        r.review.length ? 'review' : '',
        r.differs.length ? `differs (${r.differs.join(', ')})` : '',
        ...r.problems,
      ].filter(Boolean)
      table.push(
        `${s.id}: ${r.merge}${notes.length ? ' ' + notes.join('; ') : ''} [expected ${s.expect}]`,
      )
      problems.push(...wrong(s, r))
    }
    // the scenario table, for a report: GLADSHEET_MERGE_TABLE=<file>
    if (process.env.GLADSHEET_MERGE_TABLE)
      writeFileSync(process.env.GLADSHEET_MERGE_TABLE, table.join('\n') + '\n')
    expect(problems).toEqual([])
  }, 1_800_000)

  it('a one-cell edit through the engine changes one line and no ids', async () => {
    const dir = join(work, 'one-cell')
    git(work, ['clone', '-q', await repository(), dir])
    const book = join(dir, 'book.gladsheet')
    const before = readPackageFolder(book)
    await apply(book, [sc('Orders', 'E10', 99)])
    const after = readPackageFolder(book)
    const changed = [...after.keys()].filter(
      (name) => strFromU8(after.get(name)!) !== strFromU8(before.get(name) ?? new Uint8Array()),
    )
    expect(changed).toHaveLength(1)
    expect(changed[0]).toMatch(/^sheets\/[^/]+\.gst$/)
    const [A, B] = [before, after].map((f) => strFromU8(f.get(changed[0]!)!).split('\n'))
    expect(B).toHaveLength(A!.length)
    const diff = B!.map((line, i) => [A![i], line]).filter(([a, b]) => a !== b)
    expect(diff).toHaveLength(1)
    expect(diff[0]![1]).toMatch(/^ {2}E 99$|^ {2}E ~\S+ 99$/)
    // the decoder gives back the same workbook (no id moved, nothing else touched)
    expect(xlsxToGladsheet(gladsheetToXlsx(after), { previous: after })).toEqual(after)
  }, 600_000)
})
