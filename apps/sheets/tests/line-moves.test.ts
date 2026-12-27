// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, What moves with the cells: a moved row or column is no edit
// of the rules, notes and filter it takes along. The save moves the file's own, and the grid
// moves the same ones by the same function.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { save, saveRequest } from './helpers/browser-save'
import { savedFormat } from '../src/renderer/format-rules'
import { collectDvStates } from '../src/renderer/univer-sync/data-validation'
import { editWorkbook, madeWorkbook, textParts } from './helpers/edit-workbook'
import { settle } from './ribbon-ops-harness'
import { InProcessWorker } from './helpers/in-process-worker'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
const fixture = (name: string) =>
  new Uint8Array(fs.readFileSync(path.join(__dirname, '../../../fixtures/sheets', name)))

const MARKS = ['cfDirty', 'dvDirty', 'noteDirty', 'filterDirty'] as const
type Grid = Awaited<ReturnType<typeof editWorkbook>>
let f: Grid
afterEach(() => f.dispose())

const MOVES: Record<string, [StructuralOp, (f: Grid) => unknown]> = {
  'a row inserted above': [
    { kind: 'insert-rows', index: 0, count: 1 },
    ({ worksheet }) => worksheet.insertRowsBefore(0, 1),
  ],
  'rows inserted inside': [
    { kind: 'insert-rows', index: 4, count: 2 },
    ({ worksheet }) => worksheet.insertRowsBefore(4, 2),
  ],
  'the first data row deleted': [
    { kind: 'remove-rows', index: 1, count: 1 },
    ({ worksheet }) => worksheet.deleteRows(1, 1),
  ],
  'a column inserted': [
    { kind: 'insert-cols', index: 1, count: 1 },
    ({ worksheet }) => worksheet.insertColumnsBefore(1, 1),
  ],
  'a column deleted': [
    { kind: 'remove-cols', index: 2, count: 1 },
    ({ worksheet }) => worksheet.deleteColumns(2, 1),
  ],
  'rows dragged down': [
    { kind: 'move-rows', index: 2, count: 2, before: 8 },
    ({ worksheet }) => worksheet.moveRows(worksheet.getRange('3:4'), 8),
  ],
}

// the grid's rewritten formulas still count as typed, so their results go
const withoutResults = (parts: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(parts).map(([name, xml]) => [
      name,
      xml.replace(/(<\/f>|<f\b[^>]*\/>)<v>[^<]*<\/v>/g, (_all, f: string) => f),
    ]),
  )

// the filter of the deleted column goes: only rows the other one ("over 1000" in H) hides stay so
const SHEET1 = 'xl/worksheets/sheet1.xml'
const withRowsBack = (parts: Record<string, string>) => ({
  ...parts,
  [SHEET1]: parts[SHEET1]!.replace(
    /(<row\b[^>]*?) hidden="1"([^>]*>)(.*?)(?=<\/row>)/gs,
    (all, a, b, cells) =>
      Number(/<c r="G\d+"[^>]*>.*?<v>([^<]*)/s.exec(cells)?.[1]) > 1000 ? a + b + cells : all,
  ),
})

describe.each([
  ['13-cf-cell-rules.xlsx', 0],
  ['14-cf-scales-bars-icons.xlsx', 1],
  ['15-cf-formula-rules.xlsx', 0],
  ['16-data-validation.xlsx', 0],
  ['18-autofilter-sort.xlsx', 0],
  ['23-comments-hyperlinks.xlsx', 0],
])('%s, sheet %i', (name, at) => {
  it.each(Object.keys(MOVES))(
    '%s: the file is saved as the CLI saves it, and Undo leaves nothing to save',
    async (title) => {
      const bytes = fixture(name)
      f = await editWorkbook(client, bytes, at)
      const [op, run] = MOVES[title]!
      await run(f)
      const session = '11111111-1111-4111-8111-111111111111'
      const alone = saveRequest(session, [], [{ sheetId: 'data', ...op }])
      const names = { sheets: [{ id: 'data', name: f.name }] } as WorkbookFile
      const expected = (await save(client, bytes, names, alone)).saved
      expect(f.state.editJournal.structuralOps.get('data')).toEqual([op])
      const lostFilter = name.startsWith('18-') && title === 'a column deleted'
      const parts = textParts(expected)
      expect(withoutResults((await f.saved()).parts)).toEqual(
        withoutResults(lostFilter ? withRowsBack(parts) : parts),
      )
      const moved = rulesOf(f)
      await f.runtime.univerAPI.undo()
      await settle()
      const { editJournal } = f.state
      expect(editJournal.structuralOps.size).toBe(0)
      expect(MARKS.flatMap((mark) => [...editJournal[mark]])).toEqual([])
      expect(editJournal.definedNames.dirty).toBe(false)
      const back = rulesOf(f)
      f.dispose()
      f = await editWorkbook(client, bytes, at)
      expect(back).toEqual(rulesOf(f))
      f.dispose()
      f = await editWorkbook(client, expected, at)
      expect(moved).toEqual(rulesOf(f))
    },
    60_000,
  )
})

describe.each([
  ['13-cf-cell-rules.xlsx', 0],
  ['14-cf-scales-bars-icons.xlsx', 1],
  ['15-cf-formula-rules.xlsx', 0],
  ['16-data-validation.xlsx', 0],
  ['23-comments-hyperlinks.xlsx', 0],
])('%s, sheet %i', (name, at) => {
  // the second place covers cells with rules, and a note; the last block takes parts of rules
  it.each([
    ['B1:C60', 'T5:U64'],
    ['C1:C60', 'A1:A60'],
    ['A3:C5', 'B8:D10'],
  ])(
    'a dragged block takes its rules and notes along in the file, and Undo leaves nothing to save: %s to %s',
    async (from, to) => {
      const bytes = fixture(name)
      f = await editWorkbook(client, bytes, at)
      const all = () => [copiesInOrder(rulesOf(f)), notesOf(f)]
      const before = all()
      const range = (a1: string) => f.worksheet.getRange(a1).getRange()
      await f.command('sheet.command.move-range', {
        fromRange: range(from),
        toRange: range(to),
      })
      await settle()
      const { editJournal } = f.state
      expect(editJournal.structuralOps.get('data')).toHaveLength(1)
      expect(MARKS.flatMap((mark) => [...editJournal[mark]])).toEqual([])
      const moved = all()
      expect(moved).not.toEqual(before)
      const { bytes: saved } = await f.saved()
      await f.runtime.univerAPI.undo()
      await settle()
      expect(editJournal.structuralOps.size).toBe(0)
      expect(MARKS.flatMap((mark) => [...editJournal[mark]])).toEqual([])
      expect(all()).toEqual(before)
      f.dispose()
      f = await editWorkbook(client, saved, at)
      expect(all()).toEqual(moved)
    },
    60_000,
  )
})

const notesOf = ({ worksheet }: Grid) =>
  worksheet
    .getNotes()
    .map(({ row, col, note }) => [row, col, note])
    .sort()

/** A rule torn by a move is several of one priority on different cells: their order says nothing. */
function copiesInOrder(sheets: { rules: { rule: { style?: object } }[] }[]) {
  return sheets.map(({ rules, ...sheet }) => {
    const looks = rules.map(({ rule }) => JSON.stringify(rule.style))
    const key = (at: number) => [
      String(looks.indexOf(looks[at]!)).padStart(3),
      JSON.stringify(rules[at]),
    ]
    return { ...sheet, rules: rules.map((_, at) => key(at)).sort() }
  })
}

/** The grid's rules as a save would write them, without the ids each session makes. */
function rulesOf({ runtime, state, worksheet }: Grid) {
  const { dvDirty } = state.editJournal
  const marked = dvDirty.has('data')
  dvDirty.add('data')
  const formats = worksheet.getConditionalFormattingRules().map(savedFormat)
  const rules = [{ rules: formats }, ...collectDvStates(runtime, state)]
  if (!marked) dvDirty.delete('data')
  return JSON.parse(
    JSON.stringify(rules, (key, value) => (['cfId', 'uid'].includes(key) ? undefined : value)),
  )
}

/** Data with the filter A1:D10 and a note in each of `cells`. */
function withNotes(cells: readonly string[]): Uint8Array {
  const files = unzipSync(madeWorkbook('<autoFilter ref="A1:D10"/>'))
  const OFFICE = 'http://schemas.openxmlformats.org'
  const comments = cells.map(
    (ref) => `<comment ref="${ref}" authorId="0"><text><t>${ref}</t></text></comment>`,
  )
  const types = strFromU8(files['[Content_Types].xml']!).replace(
    '</Types>',
    () =>
      '<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/></Types>',
  )
  return zipSync({
    ...files,
    '[Content_Types].xml': strToU8(types),
    'xl/worksheets/_rels/sheet1.xml.rels': strToU8(
      `<Relationships xmlns="${OFFICE}/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument/2006/relationships/comments" Target="../comments1.xml"/></Relationships>`,
    ),
    'xl/comments1.xml': strToU8(
      `<comments xmlns="${OFFICE}/spreadsheetml/2006/main"><authors><author>Ann</author></authors><commentList>${comments.join('')}</commentList></comments>`,
    ),
  })
}

it('rows deleted around rows a filter hides leave the notes of these', async () => {
  f = await editWorkbook(client, withNotes(['B3', 'B4', 'B6', 'B8']))
  const { worksheet } = f
  const notes = () =>
    worksheet
      .getNotes()
      .map(({ row, note }) => `${row + 1} ${note.split('\n').at(-1)}`)
      .sort()
  const before = notes()
  const shown = ['20', '30', '60', '70', '80', '90', '100']
  worksheet.getFilter()!.setColumnFilterCriteria(0, { colId: 0, filters: { filters: shown } })
  await settle()
  worksheet.deleteRows(2, 4)
  await settle()
  expect(notes()).toEqual(['3 B4', '6 B8'])
  await f.runtime.univerAPI.undo()
  await settle()
  expect(notes()).toEqual(before)
  await f.runtime.univerAPI.redo()
  await settle()
  expect(notes()).toEqual(['3 B4', '6 B8'])
  const inFile = async () => {
    const { parts } = await f.saved()
    const name = Object.keys(parts).find((part) => /comments\d*\.xml$/.test(part))!
    return [...parts[name]!.matchAll(/<comment\b[^>]*ref="(\w+)"/g)].map(([, ref]) => ref)
  }
  expect(await inFile()).toEqual(['B3', 'B6'])
  worksheet
    .getRange('A1')
    .createOrUpdateNote({ id: 'made', row: 0, col: 0, width: 9, height: 9, note: 'n' })
  await settle()
  expect((await inFile()).sort()).toEqual(['A1', 'B3', 'B6'])
}, 60_000)

const RULES =
  '<conditionalFormatting sqref="A2:C9"><cfRule type="expression" dxfId="0" priority="2"><formula>$A2&gt;$D$1</formula></cfRule></conditionalFormatting>' +
  '<conditionalFormatting sqref="B2:B9"><cfRule type="cellIs" dxfId="0" priority="1" operator="lessThan"><formula>50</formula></cfRule></conditionalFormatting>' +
  '<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="D2:D9"><formula1>$A$1</formula1></dataValidation></dataValidations>'
type Mark = (typeof MARKS)[number]
const NEW_FORMAT = {
  cfId: 'made',
  ranges: [{ startRow: 1, endRow: 2, startColumn: 1, endColumn: 1 }],
  stopIfTrue: false,
  rule: {
    type: 'highlightCell',
    subType: 'formula',
    operator: 'containsText',
    value: '=B2>70',
    style: { bl: 1 },
  },
}
const formatId = ({ worksheet }: Grid, at = 0) =>
  worksheet.getConditionalFormattingRules()[at]!.cfId!
const ruleOf = ({ worksheet }: Grid) => worksheet.getRange('D3').getDataValidation()!

/** One edit of each kind by the user. */
const EDITS: Record<string, [Mark, (f: Grid) => unknown]> = {
  'a format added': [
    'cfDirty',
    ({ command }) => command('sheet.command.add-conditional-rule', { rule: NEW_FORMAT }),
  ],
  'a format changed': [
    'cfDirty',
    (f) => {
      const [rule] = f.worksheet.getConditionalFormattingRules()
      const { cfId } = rule!
      return f.command('sheet.command.set-conditional-rule', {
        cfId,
        rule: { ...NEW_FORMAT, cfId },
      })
    },
  ],
  'a format deleted': [
    'cfDirty',
    (f) => f.command('sheet.command.delete-conditional-rule', { cfId: formatId(f) }),
  ],
  'the formats put in another order': [
    'cfDirty',
    (f) =>
      f.command('sheet.command.move-conditional-rule', {
        start: { id: formatId(f), type: 'self' },
        end: { id: formatId(f, 1), type: 'after' },
      }),
  ],
  'the formats cleared': [
    'cfDirty',
    ({ command }) => command('sheet.command.clear-worksheet-conditional-rule'),
  ],
  'a validation changed': [
    'dvDirty',
    (f) =>
      ruleOf(f).setCriteria('whole' as never, ['equal' as never, '7', undefined as never], true),
  ],
  'a validation deleted': ['dvDirty', (f) => ruleOf(f).delete()],
  'a note written': [
    'noteDirty',
    ({ worksheet }) =>
      worksheet
        .getRange('C3')
        .createOrUpdateNote({ id: 'made', row: 2, col: 2, width: 9, height: 9, note: 'n' }),
  ],
  'a filter set': ['filterDirty', ({ worksheet }) => worksheet.getRange('A1:D10').createFilter()],
}

describe.each(Object.keys(EDITS))('%s', (title) => {
  const [mark, change] = EDITS[title]!
  const open = async () => {
    f = await editWorkbook(client, madeWorkbook(RULES))
    return f.state.editJournal[mark]
  }

  it('is an edit, also after rows moved and came back', async () => {
    const marks = await open()
    expect([...marks]).toEqual([])
    await change(f)
    await settle()
    expect([...marks]).toEqual(['data'])
    f.worksheet.insertRowsBefore(4, 2)
    await settle()
    f.worksheet.deleteRows(2, 1)
    await settle()
    expect([...marks]).toEqual(['data'])
    const { parts, bytes } = await f.saved()
    expect(parts['xl/worksheets/sheet1.xml']).not.toContain(RULES)
    const mine = rulesOf(f)
    f.dispose()
    f = await editWorkbook(client, bytes)
    expect(rulesOf(f)).toEqual(mine)
  }, 60_000)

  it('is an edit after a moved row', async () => {
    const marks = await open()
    f.worksheet.insertRowsBefore(0, 1)
    await settle()
    expect([...marks]).toEqual([])
    await change(f)
    await settle()
    expect([...marks]).toEqual(['data'])
    await f.runtime.univerAPI.undo()
    await f.runtime.univerAPI.redo()
    await settle()
    expect([...marks]).toEqual(['data'])
  }, 60_000)
})
