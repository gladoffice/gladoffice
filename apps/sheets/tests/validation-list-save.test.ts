// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A dropdown list typed in the Data Validation panel, in the saved file and opened again
// (docs/spec/sheets-agent.md, Data validation). Univer keeps such a list as JSON.
import { afterEach, expect, it } from 'vitest'
import { ICommandService } from '@univerjs/core'
import { deserializeListOptions, serializeListOptions } from '@univerjs/sheets'
import { AddSheetDataValidationCommand } from '@univerjs/sheets-data-validation'
import JSZip from 'jszip'
import { dvListLosses, toUniverDvRule } from '../src/renderer/univer-sync/data-validation'
import { buildEditFixture } from './fixture-builder'
import { save, saveRequest } from './helpers/browser-save'
import { parityWorkbook } from './parity-workbook'
import { XlsxTestEngine } from './xlsx-wasm-engine'

const ends: (() => void)[] = []
afterEach(() => ends.splice(0).forEach((end) => end()))

/** The rule the saved file holds for a list the panel stores with these choices. */
async function saved(choices: string[], rule: Record<string, unknown> = {}) {
  const book = parityWorkbook({}, true, { validation: true })
  ends.push(book.dispose)
  book.runtime.univer
    .__getInjector()
    .get(ICommandService)
    .syncExecuteCommand(AddSheetDataValidationCommand.id, {
      unitId: 'parity-workbook',
      subUnitId: 'sheet-1',
      rule: {
        uid: 'rule',
        type: 'list',
        formula1: serializeListOptions(choices),
        // the panel's colours, one for each choice
        formula2: choices.map(() => '').join(','),
        ranges: [{ startRow: 1, endRow: 8, startColumn: 0, endColumn: 0 }],
        ...rule,
      },
    })
  const { sheetXml } = await book.save()
  const xml = new DOMParser().parseFromString(sheetXml, 'application/xml')
  const entry = xml.querySelector('dataValidation')!
  const [formula1, formula2] = ['formula1', 'formula2'].map(
    (name) => entry.querySelector(name)?.textContent,
  )
  return {
    type: entry.getAttribute('type'),
    prompt: entry.getAttribute('prompt'),
    formula1,
    formula2,
  }
}

const opened = (formula: string) =>
  toUniverDvRule(
    {
      ruleType: 'list',
      formulas: [formula, '",,"'],
      ranges: [{ startRow: 1, endRow: 8, startColumn: 0, endColumn: 0 }],
    } as never,
    'rule',
  )!.formula1

it('a list typed in the panel is saved as the choices Excel offers, without a second formula', async () => {
  expect(await saved(['Pen', 'Ink', 'Paper'])).toMatchObject({
    type: 'list',
    formula1: '"Pen,Ink,Paper"',
    formula2: undefined,
  })
  const pipes = await saved(['5" pipe', '6" pipe'])
  expect(pipes.formula1).toBe('"5"" pipe,6"" pipe"')
  expect(opened(pipes.formula1!)).toBe('5" pipe,6" pipe')
})

it.each([
  ['a comma in a choice', ['Smith, John', 'Doe, Jane']],
  ['a choice that starts with =', ['=x', 'y']],
  ['over 255 characters', ['x'.repeat(200), 'y'.repeat(100)]],
])('choices Excel cannot hold leave the messages alone: %s', async (_name, choices) => {
  expect(await saved(choices, { showInputMessage: true, prompt: 'Who?' })).toEqual({
    type: null,
    prompt: 'Who?',
    formula1: undefined,
    formula2: undefined,
  })
})

it('a list an older version saved as JSON opens with its own choices', () => {
  expect(opened('"[""Pen"",""Ink"",""Paper""]"')).toBe('Pen,Ink,Paper')
  expect(opened('"[""5\\"" pipe"",""b""]"')).toBe('5" pipe,b')
  // no comma list holds these: they stay as Univer reads them
  expect(opened('"[""Smith , John"",""b""]"')).toBe('["Smith , John","b"]')
  // a file's own list may look the same at its start
  expect(opened('"[a], b"')).toBe('[a],b')
})

it('the next save repairs a list an older version saved as JSON, whatever it edits', async () => {
  const rule = (range: string, list: string, colours = '') =>
    `<dataValidation type="list" sqref="${range}"><formula1>${list}</formula1>${colours}</dataValidation>`
  const others =
    rule('B2:B9', '"[""Smith, John"",""b""]"') + rule('C2:C9', '"[a],b"', '<formula2>0</formula2>')
  const zip = await JSZip.loadAsync(await buildEditFixture())
  const path = 'xl/worksheets/sheet1.xml'
  const sheet = await zip.file(path)!.async('string')
  const list = rule('A2:A9', '"[""R&amp;D"",""5\\"" pipe""]"', '<formula2>","</formula2>')
  zip.file(
    path,
    sheet.replace(
      '</sheetData>',
      () => `</sheetData><dataValidations count="3">${list}${others}</dataValidations>`,
    ),
  )
  const engine = new XlsxTestEngine()
  ends.push(() => void engine.stop())
  const { saved: bytes } = await save(
    (await engine.archive()) as never,
    await zip.generateAsync({ type: 'uint8array' }),
    { sheets: [{ id: 'sheet-1', name: 'Data' }] } as never,
    saveRequest(crypto.randomUUID(), [
      { sheetId: 'sheet-1', row: 0, column: 2, writeValue: true, value: 12 },
    ]),
  )
  const after = await (await JSZip.loadAsync(bytes)).file(path)!.async('string')
  expect(after).toContain(rule('A2:A9', '"R&amp;D,5"" pipe"') + others)
})

it('a choice that looks like JSON, or 1 and 0, opens as the list it was', async () => {
  for (const choices of [['["a"]'], ['[]'], ['1', '0']]) {
    const { formula1 } = await saved(choices)
    const rule = toUniverDvRule(
      { ruleType: 'list', formulas: [formula1], ranges: [] } as never,
      'rule',
    )!
    expect(rule.type).toBe('list')
    expect(deserializeListOptions(String(rule.formula1))).toEqual(choices)
  }
})

/** What the save says of a list on A2:A9. */
function losses(formula1: string, type = 'list') {
  const { runtime, dispose } = parityWorkbook({}, true, { validation: true })
  ends.push(dispose)
  const area = { startRow: 1, endRow: 8, startColumn: 0, endColumn: 0 }
  return dvListLosses(runtime, [
    { sheetId: 'sheet-1', rules: [{ ranges: [area], rule: { type, formula1 } }] },
  ])
}

it('names the lists whose choices the file does not hold, with their sheet and cells', () => {
  expect(losses('["Pen","Ink"]')).toEqual([])
  expect(losses('=$C$1:$C$3')).toEqual([])
  expect(losses('["Smith, John"]')).toEqual([expect.stringContaining('Data!A2:A9')])
})

it('a list of several choices for a cell is saved as an ordinary one, and named', async () => {
  expect(await saved(['Pen', 'Ink'], { type: 'listMultiple' })).toMatchObject({
    type: 'list',
    formula1: '"Pen,Ink"',
  })
  expect(losses('["Pen","Ink"]', 'listMultiple')).toEqual([expect.stringContaining('Data!A2:A9')])
  expect(losses('["Smith, John"]', 'listMultiple')).toEqual(losses('["Smith, John"]'))
})
