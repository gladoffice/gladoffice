// SPDX-License-Identifier: Apache-2.0
// One name per document (docs/spec/shell.md, Header › Tabs › Names, Page title and tooltip).
import { expect, it } from 'vitest'
import {
  copyTitle,
  fileNameFor,
  firstSaveStem,
  kindKey,
  newDocumentTitle,
  pageTitle,
  renamedTitle,
  tabTooltip,
} from '../src/doc-name'
import { en } from '../src/i18n/en'
import zh from '../src/i18n/zh'

it("a renamed name keeps the file's extension and ignores a blank one", () => {
  expect(renamedTitle('report.docx', '  Q3 plan ', true)).toBe('Q3 plan.docx')
  expect(renamedTitle('report.docx', 'Q3 plan.docx', true)).toBe('Q3 plan.docx')
  expect(renamedTitle('report.DOCX', 'Q3 plan.pdf', true)).toBe('Q3 plan.pdf.DOCX')
  // a document never saved has no extension to keep
  expect(renamedTitle('Untitled document', 'v1.2 notes', false)).toBe('v1.2 notes')
  expect(renamedTitle('report.docx', '', true)).toBeUndefined()
  expect(renamedTitle('report.docx', '   ', true)).toBeUndefined()
})

it("the saved file takes the tab's name and the capture's extension", () => {
  expect(fileNameFor('Q3 plan', 'Untitled document.docx', false)).toBe('Q3 plan.docx')
  expect(fileNameFor('v1.2 notes', 'x.md', false)).toBe('v1.2 notes.md')
  expect(fileNameFor('Q3 plan.docx', 'report.docx', true)).toBe('Q3 plan.docx')
  // a Save As in another format keeps the name, with the new format's extension
  expect(fileNameFor('Q3 plan.docx', 'report.pdf', true)).toBe('Q3 plan.pdf')
  expect(fileNameFor('notes.md', 'x.md', false)).toBe('notes.md')
})

it("a copy's name keeps the extension at the end", () => {
  const copy = (name: string) => en.copyName.replace('{name}', name)
  expect(copyTitle('report.docx', true, copy)).toBe('report (copy).docx')
  expect(copyTitle('Untitled document', false, copy)).toBe('Untitled document (copy)')
})

it('the page title and the tooltip name the kind in English and Chinese', () => {
  const kinds = [
    ['docs', undefined],
    ['sheets', undefined],
    ['slides', 'deck'],
    ['pdf', undefined],
    ['design', 'design'],
    ['design', 'site'],
    ['design', 'app'],
    ['design', 'deck'],
    ['design', 'video'],
    ['code', undefined],
    ['music', undefined],
  ] as const
  expect(kinds.map(([kind, doc]) => en[kindKey(kind, doc)])).toEqual([
    'Document',
    'Spreadsheet',
    'Presentation',
    'PDF',
    'Design',
    'Website',
    'App',
    'Presentation',
    'Video',
    'Code',
    'Music',
  ])
  expect(pageTitle('report.docx', false, en[kindKey('docs')])).toBe(
    'report.docx · GladOffice Document',
  )
  expect(pageTitle('report.docx', true, zh[kindKey('docs')])).toBe(
    `• report.docx · GladOffice ${zh.label_docs}`,
  )
  expect(tabTooltip('a.xlsx', en.statusSaved, en[kindKey('sheets')])).toBe(
    `a.xlsx — ${en.statusSaved} — Spreadsheet`,
  )
  expect(tabTooltip('a.xlsx', zh.statusSaved, zh[kindKey('sheets')])).toBe(
    `a.xlsx — ${zh.statusSaved} — ${zh.label_sheets}`,
  )
  expect(zh.label_docs).not.toBe(en.label_docs)
})

it("a new document's name fits its kind", () => {
  // Code & Text keeps the whole name: its extension picks the syntax and the Save name
  expect(newDocumentTitle('code', 'test_inventory.py')).toBe('test_inventory.py')
  expect(newDocumentTitle('code', 'README.md')).toBe('README.md')
  expect(newDocumentTitle('code', 'Makefile')).toBe('Makefile')
  // an extension no editor claims is text Code & Text opens
  expect(newDocumentTitle('code', 'lib.zig2')).toBe('lib.zig2')
  // other kinds drop their own extension; Save adds the format's
  expect(newDocumentTitle('docs', 'Q3 report.docx')).toBe('Q3 report')
  expect(newDocumentTitle('sheets', 'Budget.XLSX')).toBe('Budget')
  expect(newDocumentTitle('web', 'Launch.glad')).toBe('Launch')
  expect(newDocumentTitle('docs', 'Q3 report')).toBe('Q3 report')
  expect(newDocumentTitle('docs', 'v1.2 notes')).toBe('v1.2 notes')
  // a name another editor opens does not fit
  expect(newDocumentTitle('docs', 'notes.txt')).toBeUndefined()
  expect(newDocumentTitle('code', 'report.docx')).toBeUndefined()
})

it('the suggested name is trimmed, on one line, without characters a file name cannot hold and at most 60 characters', () => {
  expect(firstSaveStem('  Spring\n\tlaunch   plan  ')).toBe('Spring launch plan')
  expect(firstSaveStem('Q3: "Growth" / <plan>? *|\\')).toBe('Q3 Growth plan')
  expect(firstSaveStem('Bell\u0007 ring')).toBe('Bell ring')
  // a name cannot end in a dot or a space
  expect(firstSaveStem('Coming soon...')).toBe('Coming soon')
  const long = firstSaveStem('A'.repeat(50) + ' tail of the title that goes on')
  expect(long.length).toBeLessThanOrEqual(60)
  expect(long).toBe(`${'A'.repeat(50)} tail of`)
  // one word longer than the cap is cut, never left empty; CJK keeps its characters
  expect(firstSaveStem('x'.repeat(80))).toBe('x'.repeat(60))
  expect(firstSaveStem('春季新品发布会')).toBe('春季新品发布会')
  expect(firstSaveStem(' \n /:* ')).toBe('')
})
