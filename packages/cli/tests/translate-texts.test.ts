// SPDX-License-Identifier: Apache-2.0
// A whole document's texts for a translation by an outside agent (docs/spec/translate-document.md,
// Outside agents): `read --texts` and the op writeTexts of docs, slides and design.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { expect, it } from 'vitest'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import { run, tempDir, writeGladFile } from './helpers'
import { book, cells, part } from './xlsx-helpers'

const FIXTURES = resolve(__dirname, '../../ooxml-repair/tests/fixtures')

async function workbook(): Promise<string> {
  const dir = tempDir()
  const path = await book(dir, [
    ['Task', 'State', 'Days'],
    ['Paint', 'open', 3],
    ['Build', 'done', 5],
    ['Total', '=COUNTIF(B2:B3,"open")', '=SUM(C2:C3)'],
  ])
  const r = await apply('sheet', path, [
    { op: 'setNote', sheet: 'table', address: 'A2', text: 'Twice' },
    { op: 'setPageSetup', sheet: 'table', header: { center: 'Plan, page &P' } },
    { op: 'addDefinedName', name: 'Days', ref: 'table!$C$2:$C$3' },
    {
      op: 'addChart',
      sheet: 'table',
      chartType: 'column',
      dataRange: 'A1:C3',
      columns: ['A', 'C'],
      title: 'Work',
    },
  ])
  expect(r.code, r.stdout).toBe(0)
  return path
}

interface Listed {
  id: string
  text: string
  page?: number
}

async function texts(command: string, file: string, ...flags: string[]): Promise<Listed[]> {
  const r = await run([command, 'read', file, '--texts', '--json', ...flags])
  expect(r.code, r.stdout).toBe(0)
  return r.json().detail.texts
}

async function apply(command: string, file: string, ops: unknown[], ...flags: string[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run([command, 'apply', file, '--ops', path, '--json', ...flags])
}

const shout = (list: Listed[]) =>
  Object.fromEntries(list.map(({ id, text }) => [id, text.toUpperCase()]))

async function files(): Promise<[string, string][]> {
  const dir = tempDir()
  const office = (['docx', 'pptx'] as const).map((ext) => {
    copyFileSync(join(FIXTURES, `hidden-data.${ext}`), join(dir, `file.${ext}`))
    return join(dir, `file.${ext}`)
  })
  const doc = createDocument({ name: 'Poster', width: 400, height: 300 })
  doc.pages[0]!.elements = [createText({ id: 'title', text: 'Hello' })]
  return [
    ['docs', office[0]!],
    ['slides', office[1]!],
    ['design', await writeGladFile(join(dir, 'poster.glad'), doc)],
  ]
}

it('read --texts lists every text, and writeTexts writes a translation of them', async () => {
  for (const [command, file] of await files()) {
    const before = await texts(command, file)
    expect(before.length, command).toBeGreaterThan(0)
    const done = await apply(command, file, [
      { op: 'writeTexts', texts: shout(before), lang: 'fr' },
    ])
    expect(done.code, done.stdout).toBe(0)
    expect(await texts(command, file), command).toEqual(
      before.map((text) => ({ ...text, text: text.text.toUpperCase() })),
    )
  }
}, 180_000)

it('a workbook is translated with its sheet names, notes, header and chart, and its results stay', async () => {
  const file = await workbook()
  const r = await run(['sheet', 'read', file, '--texts', '--json'])
  const { texts: before, kept } = r.json().detail
  expect(before.map(({ text }: Listed) => text)).toEqual([
    'table',
    'Task',
    'State',
    'Days',
    'Paint',
    'Build',
    'Total',
    'Work',
    'Twice',
    'Plan, page',
  ])
  expect(kept.map(({ text }: Listed) => text)).toEqual(['open', 'done'])
  const given = Object.fromEntries(before.map(({ id, text }: Listed) => [id, `${text} é`]))
  const done = await apply('sheet', file, [{ op: 'writeTexts', texts: given, lang: 'ar' }])
  expect(done.code, done.stdout).toBe(0)
  const now = await cells(file, 'xl/worksheets/sheet1.xml')
  expect(now.get('A2')!.value).toBe('Paint é')
  expect(now.get('B2')!.value).toBe('open')
  expect(now.get('B4')!.formula).toBe('COUNTIF(B2:B3,"open")')
  const sheet = await part(file, 'xl/worksheets/sheet1.xml')
  expect(sheet).toContain('Plan, page é &amp;P')
  expect(sheet).toMatch(/rightToLeft="1"/)
  expect(await part(file, 'xl/workbook.xml')).toContain("'table é'!$C$2:$C$3")
  const chart = await part(file, 'xl/charts/chart1.xml')
  expect(chart).toContain('Work é')
  expect(chart).toContain("'table é'!$C$2:$C$3")
  expect(chart).not.toContain('table!')
  expect((await texts('sheet', file)).map(({ text }) => text)).toEqual(
    before.map(({ text }: Listed) => `${text} é`),
  )
  expect(await texts('sheet', file, '--sheet', 'table é')).toHaveLength(before.length)
}, 180_000)

it('a workbook refuses a wrong id, wrong marks, a compared text and other ops, and stays', async () => {
  const file = await workbook()
  const was = readFileSync(file)
  const op = { op: 'writeTexts', texts: { 's1/A1': 'Tâche' }, lang: 'fr' }
  for (const [why, ops] of [
    [/no text has the id s1\/B2/, [{ ...op, texts: { 's1/B2': 'ouvert' } }]],
    [/marks are not those/, [{ ...op, texts: { 's1/A1': '<9>Tâche</9>' } }]],
    [/no room for s1\/chart1\/title/, [{ ...op, texts: { 's1/chart1/title': 'x'.repeat(256) } }]],
    [/alone in its batch/, [op, { op: 'setCell', address: 'A9', value: 1 }]],
    [/lang must be/, [{ ...op, lang: '' }]],
  ] as const) {
    const r = await apply('sheet', file, [...ops])
    expect(r.code, r.stdout).not.toBe(0)
    expect(r.stdout + r.stderr).toMatch(why)
    expect(readFileSync(file).equals(was)).toBe(true)
  }
}, 180_000)

it('one sheet of the texts is that one alone, also beside a name that ends in a !', async () => {
  const file = await workbook()
  const ops = [
    { op: 'addSheet', name: 'table!' },
    { op: 'setCell', sheet: 'table!', address: 'A1', value: 'Private' },
  ]
  const r = await apply('sheet', file, ops)
  expect(r.code, r.stdout).toBe(0)
  const words = async (sheet: string) =>
    (await texts('sheet', file, '--sheet', sheet)).map(({ text }) => text)
  expect(await words('table')).not.toContain('Private')
  expect(await words('table!')).toEqual(['table!', 'Private'])
}, 180_000)

it('one slide or page of the texts, counted from 0', async () => {
  const [, [, deck], [, design]] = (await files()) as [never, [string, string], [string, string]]
  expect(new Set((await texts('slides', deck, '--slide', '0')).map(({ page }) => page))).toEqual(
    new Set([0]),
  )
  expect((await texts('design', design, '--page', '0'))[0]!.page).toBe(0)
}, 180_000)

it('a wrong id, wrong marks, other ops beside it and --track are refused, and the file stays', async () => {
  for (const [command, file] of await files()) {
    const was = readFileSync(file)
    const [first] = await texts(command, file)
    const refused = async (why: RegExp, ops: unknown[], ...flags: string[]) => {
      const r = await apply(command, file, ops, ...flags)
      expect(r.code, command).not.toBe(0)
      expect(r.stdout + r.stderr).toMatch(why)
      expect(readFileSync(file).equals(was), command).toBe(true)
    }
    const op = { op: 'writeTexts', texts: { [first!.id]: 'Bonjour' }, lang: 'fr' }
    await refused(/no text has the id nope/, [{ ...op, texts: { nope: 'x' } }])
    await refused(/marks are not those/, [{ ...op, texts: { [first!.id]: '<9>Bonjour</9>' } }])
    if (command === 'design') continue
    await refused(/lang must be/, [{ ...op, lang: '' }])
    await refused(/alone in its batch/, [op, op])
    if (command === 'docs') await refused(/tracked changes/, [op], '--track')
  }
}, 180_000)

it('a PDF is translated in place, and a page of its texts is counted from 1', async () => {
  const pdf = await PDFDocument.create()
  for (const words of ['First page', 'Second page'])
    pdf.addPage([400, 400]).drawText(words, { x: 50, y: 300, size: 12 })
  const file = join(tempDir(), 'two.pdf')
  writeFileSync(file, await pdf.save())
  const before = await texts('pdf', file)
  expect(before).toEqual([
    { id: 'p1.1', page: 1, text: 'First page' },
    { id: 'p2.1', page: 2, text: 'Second page' },
  ])
  expect(await texts('pdf', file, '--page', '2')).toEqual(before.slice(1))
  const done = await apply('pdf', file, [
    { op: 'pdf_texts_write', texts: { 'p1.1': 'Première page', 'p2.1': '第二页' }, lang: 'fr' },
  ])
  expect(done.code, done.stdout).toBe(0)
  expect((await texts('pdf', file)).map(({ text }) => text)).toEqual(['Première page', '第二页'])
}, 180_000)

it('setDocumentInfo joins a translation, for the translated title', async () => {
  for (const [command, file] of (await files()).slice(0, 2)) {
    const [first] = await texts(command!, file!)
    const done = await apply(command!, file!, [
      { op: 'writeTexts', texts: { [first!.id]: first!.text }, lang: 'fr' },
      { op: 'setDocumentInfo', title: 'Le plan' },
    ])
    expect(done.code, done.stdout).toBe(0)
    expect(done.json().detail.info.title).toBe('Le plan')
  }
}, 180_000)
