// SPDX-License-Identifier: Apache-2.0
// docs/spec/cli-merge.md, In Docs: the dialog's preview and files, and the assistant's tool.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { recordsForFields } from '@gladoffice/docs-core/mail-merge'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { buildStandaloneHtml } from '../src/renderer/html-export'
import { mergeForAgent } from '../src/renderer/ai/merge-tool'
import { mergedFiles, previewHtml, tableText } from '../src/renderer/mail-merge'
import MailMergeDialog from '../src/web-svelte/MailMergeDialog.svelte'
import { renderNative } from './helpers/native-component'

vi.mock('../src/renderer/file-export-more', () => ({
  pageHtml: async () => '<body><p>Dear {{<b>Name</b>}}, {{Gone}}</p></body>',
}))

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const letter = (text: string) =>
  zipSync({
    'word/document.xml': strToU8(
      `<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`,
    ),
  })
const textOf = (docx: Uint8Array) =>
  strFromU8(unzipSync(docx)['word/document.xml']!).replace(/<[^>]+>/g, '')
const people = (...names: string[]) =>
  recordsForFields(
    ['Name'],
    ['name'],
    names.map((name) => ({ name })),
  ).records
const bodyOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body

afterEach(() => document.body.replaceChildren())

it('the preview fills a field in several formats, and its value is text', () => {
  const html = '<body><p>Dear {{<b>Na</b>me}}, {{Name}} {{Gone}}</p></body>'
  const body = bodyOf(previewHtml(html, people('<i>Ada</i>', 'Bo'), 0, false))
  expect(body.textContent).toBe('Dear <i>Ada</i>, <i>Ada</i> {{Gone}}')
  expect(body.querySelector('i')).toBeNull()
})

it('the preview fills Word’s merge fields as the merge does', () => {
  const root = document.body.appendChild(document.createElement('div'))
  const code = 'MERGEFIELD Name \\* Upper'
  root.innerHTML = `<p><span data-instr-field=" ${code} "><b>«Na</b>me»</span> «Name» <span data-instr-field="PAGE">1</span></p>`
  const html = buildStandaloneHtml(root, { title: 'T', mergeFields: true })
  expect(bodyOf(previewHtml(html, people('Ada'), 0, false)).textContent!.trim()).toBe(
    'ADA «Name» 1',
  )
  expect(bodyOf(buildStandaloneHtml(root, { title: 'T' })).textContent).toContain('«Name» «Name» 1')
})

it('the preview of labels shows the sheet that begins with the record', () => {
  const cell = (text: string, width = 200) => `<td style="width: ${width}px">${text}</td>`
  const html = `<body><table><tbody><tr>${cell('{{Name}}')}${cell('', 9)}${cell('', 201.3)}</tr><tr>${cell('')}${cell('', 9)}${cell('old')}</tr></tbody></table></body>`
  const cells = (at: number) =>
    [...bodyOf(previewHtml(html, people('A', 'B', 'C', 'D'), at, true)).querySelectorAll('td')].map(
      (each) => each.textContent,
    )
  expect(cells(0)).toEqual(['A', '', 'B', 'C', '', 'D'])
  expect(cells(2)).toEqual(['C', '', 'D', '', '', ''])
})

it('separate files are named by the document, the number and the first value', async () => {
  const file = await mergedFiles({
    template: letter('Dear {{Name}}'),
    stem: 'Letter',
    records: people('Ada/Bo', ''),
    labels: false,
  })
  expect(file.name).toBe('Letter-merged.zip')
  const files = unzipSync(file.bytes as Uint8Array)
  expect(Object.keys(files)).toEqual(['Letter 1 Ada-Bo.docx', 'Letter 2.docx'])
  expect(textOf(files['Letter 1 Ada-Bo.docx']!)).toBe('Dear Ada/Bo')
})

it('a table file is read as text rows', async () => {
  expect(await tableText(new File(['\uFEFFName,Town\nAda,Rome\n'], 'a.csv'))).toBe(
    'Name,Town\nAda,Rome\n',
  )
})

it('merge_records makes one document, and says what it cannot do', async () => {
  const read = async () => ({ template: letter('Dear {{Name}} {{Town}}'), stem: 'Letter' })
  const merged = await mergeForAgent({ records: [{ name: 'Ada' }, { name: 7 }] }, read)
  if (typeof merged === 'string') throw new Error(merged)
  expect(merged.file.name).toBe('Letter-merged.docx')
  expect(textOf(merged.file.bytes as Uint8Array)).toBe('Dear Ada {{Town}}Dear 7 {{Town}}')
  expect(merged.output).toContain('without a value: Town')
  expect(await mergeForAgent({ records: [] }, read)).toContain('records is required')
  expect(await mergeForAgent({ records: [{ other: 'x' }] }, read)).toContain('Name, Town')
  const plain = async () => ({ template: letter('Hello'), stem: 'Letter' })
  expect(await mergeForAgent({ records: [{ name: 'x' }] }, plain)).toContain('no {{fields}}')
})

async function open(text: string) {
  const openNew = vi.fn()
  const exportFile = vi.fn(async () => true)
  const onClose = vi.fn()
  const vm = {
    doc: { fileName: 'Letter.docx' },
    fileCtxRef: { current: { host: { openNew, exportFile } } },
    serializeDocument: async () => ({ bytes: letter(text) }),
  } as unknown as DocumentController
  const host = document.createElement('div')
  document.body.append(host)
  renderNative(MailMergeDialog, { vm, lang: 'en', onClose }, host)
  await vi.waitFor(() => {
    flushSync()
    expect(host.querySelector('textarea')?.placeholder ?? 'none').not.toBe('')
  })
  const paste = (rows: string) => {
    const table = host.querySelector('textarea')!
    table.value = rows
    table.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  const one = () => host.querySelector<HTMLButtonElement>('[data-mail-merge-one]')!
  const alert = () => host.querySelector('[role=alert]')?.textContent ?? ''
  return { host, openNew, onClose, paste, one, alert }
}

it('the dialog shows a record, steps to the next, and opens one document', async () => {
  const { host, openNew, onClose, paste, one, alert } = await open('Dear {{Name}}, {{Gone}}')
  expect(one().disabled).toBe(true)
  paste('Name\tTown\nAda\tRome\nBo\tOslo')
  expect(alert()).toContain('{{Gone}}')
  const page = () => bodyOf(host.querySelector('iframe')!.getAttribute('srcdoc')!).textContent
  expect(page()).toBe('Dear Ada, {{Gone}}')
  expect(host.querySelector('iframe')!.getAttribute('sandbox')).toBe('')
  host.querySelector<HTMLButtonElement>('[aria-label="Next record"]')!.click()
  flushSync()
  expect(page()).toBe('Dear Bo, {{Gone}}')
  one().click()
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  expect(textOf(openNew.mock.calls[0]![0].bytes)).toBe('Dear Ada, {{Gone}}Dear Bo, {{Gone}}')
})

it('the dialog refuses two columns of one name, and explains fields where there are none', async () => {
  const { paste, one, alert } = await open('Dear {{Name}}')
  paste('Name\tname\nAda\tBo')
  expect(alert()).toContain('name')
  expect(one().disabled).toBe(true)
  document.body.replaceChildren()

  const { host } = await open('Hello')
  await vi.waitFor(() => {
    flushSync()
    expect(host.textContent).toContain('{{Name}}')
  })
  expect(host.querySelector('textarea')).toBeNull()
})

it('a workbook whose parts are stored in other capitals is a table too', async () => {
  const rel = (type: string, target: string) =>
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  const book = zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    '_rels/.rels': strToU8(rel('officeDocument', 'xl/workbook.xml')),
    'xl/Workbook.xml': strToU8(
      `<workbook ${main} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="People" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(rel('worksheet', 'worksheets/sheet1.xml')),
    'xl/worksheets/SHEET1.XML': strToU8(
      `<worksheet ${main}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Ada</t></is></c></row></sheetData></worksheet>`,
    ),
  })
  expect((await tableText(new File([book], 'people.xlsx'))).trim()).toBe('Name\nAda')
})
