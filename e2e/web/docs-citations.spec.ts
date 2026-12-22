// SPDX-License-Identifier: Apache-2.0
// Reference-manager citations in Docs (docs/spec/docs-citation-fields.md): a Word file with a
// Zotero, an EndNote, a Mendeley and a Citavi citation opens showing each cached result, stays
// editable beside and inside a citation, and saves back with every field code and plugin
// property it had. The fixture is the unit tests' (tools/corpus/citation-fields.mjs).
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import {
  CITATION_FIXTURE_ALL,
  citationFields,
  citationFixtureDocx,
  citationKind,
  pluginProperties,
} from '../../tools/corpus/citation-fields.mjs'
import { closeActive, dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { clipboardCarriesHtml } from './helpers/clipboard'
import { caretKey } from './helpers/keyboard'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** the citation fields (code and result) and the plugins' document properties of a docx */
function pluginData(bytes: Uint8Array) {
  const parts = unzipSync(bytes)
  return {
    fields: citationFields(strFromU8(parts['word/document.xml']!)),
    props: pluginProperties(strFromU8(parts['docProps/custom.xml']!)),
  }
}

/**
 * The paragraphs with a citation of each plugin: the text before it, its cached result, and
 * the result after `X` is typed in after its first character (null: no typing inside; the
 * EndNote result is a link, and the unit test types inside it). A Zotero citation split over
 * 60 w:instrText runs stands for the plugins whose long codes are split.
 */
const CITATIONS = [
  { before: 'Zotero says ', result: '(Doe, 2020)', typed: '(DXoe, 2020)' },
  { before: 'EndNote says ', result: '(Doe 2020)', typed: null },
  { before: 'Split code ', result: '(Doe, 2020)', typed: '(DXoe, 2020)' },
  { before: 'Mendeley says ', result: '(Roe, 2019)', typed: '(RXoe, 2019)' },
  { before: 'Citavi says ', result: '(Poe, 2018)', typed: '(PXoe, 2018)' },
]

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Zotero, EndNote, Mendeley and Citavi citations open, stay editable and save back with their codes', async ({
  page,
}, info) => {
  test.slow()
  const source = Buffer.from(citationFixtureDocx({ allPlugins: true }))
  const was = pluginData(source)
  // the fixture: each plugin's citation, and the Zotero, EndNote and Mendeley bibliographies
  expect(was.fields.map((field) => citationKind(field.instr))).toEqual([
    'ZOTERO_ITEM',
    'EN.CITE',
    'ZOTERO_ITEM',
    'CSL_CITATION',
    'CitaviPlaceholder',
    'ZOTERO_BIBL',
    'EN.REFLIST',
    'Mendeley',
  ])
  expect(Object.keys(was.props)).toEqual(
    expect.arrayContaining(['ZOTERO_PREF_1', 'Mendeley Document_1']),
  )

  await dropFile(page, 'Citations.docx', source, DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  // each citation and bibliography shows its cached result as ordinary text, no field code
  for (const text of CITATION_FIXTURE_ALL) await expect(content).toContainText(text)
  await expect(content).not.toContainText('ADDIN')
  await expect(content).not.toContainText('CSL_CITATION')

  // nothing edited: the file saves with the bytes it had
  const untouched = await saveDownload(page, info, 'citations-untouched.docx')
  expect(untouched.bytes).toEqual(source)

  // type beside each citation (the start of its paragraph) and inside its result
  for (const { before, typed } of CITATIONS) {
    await content
      .locator('p')
      .filter({ hasText: before })
      .click({ position: { x: 4, y: 4 } })
    await page.keyboard.press(caretKey('Home'))
    await page.keyboard.type('New ')
    if (typed) {
      // past the text before the citation, its opening bracket and its first character
      for (let i = 0; i < before.length + 2; i++) await page.keyboard.press('ArrowRight')
      await page.keyboard.type('X')
    }
  }
  for (const { before, result, typed } of CITATIONS)
    await expect(content).toContainText(`New ${before}${typed ?? result}`)

  // the save keeps every code and plugin property; only the typed results changed
  const edited = await saveDownload(page, info, 'citations-edited.docx')
  const now = pluginData(edited.bytes)
  expect(now.props).toEqual(was.props)
  expect(now.fields.map((field) => field.code)).toEqual(was.fields.map((field) => field.code))
  expect(now.fields.map((field) => field.result)).toEqual([
    ...CITATIONS.map(({ result, typed }) => typed ?? result),
    ...was.fields.slice(CITATIONS.length).map((field) => field.result),
  ])

  // and the saved file reopens the same: the citations as text, the typed text in place
  await closeActive(page)
  await dropFile(page, 'Citations edited.docx', edited.bytes, DOCX)
  const reopened = (await editor(page, 'docs')).locator('.editor-scroll .tiptap').first()
  for (const { before, result, typed } of CITATIONS)
    await expect(reopened).toContainText(`New ${before}${typed ?? result}`)
  await expect(reopened).not.toContainText('ADDIN')
})

test('a citation copied and pasted inside Docs keeps its code', async ({ page }, info) => {
  test.skip(
    !(await clipboardCarriesHtml(page)),
    'this browser build drops text/html from its clipboard',
  )
  const source = Buffer.from(citationFixtureDocx())
  const was = pluginData(source)
  const zotero = was.fields.find((field) => citationKind(field.instr) === 'ZOTERO_ITEM')!
  await dropFile(page, 'Citations.docx', source, DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Closing paragraph.')
  const editorState = () =>
    content.evaluate((element) => {
      const { state } = (
        element as HTMLElement & {
          editor: {
            state: {
              selection: {
                empty: boolean
                from: number
                $from: { parent: { textContent: string }; parentOffset: number }
              }
            }
          }
        }
      ).editor
      const { $from } = state.selection
      return {
        empty: state.selection.empty,
        text: $from.parent.textContent,
        at: $from.parentOffset,
      }
    })
  // the editor reads the selection on selectionchange, so copy only once it has it
  await expect(async () => {
    await content.locator('p').filter({ hasText: 'Zotero says' }).click()
    await page.keyboard.press(caretKey('Home'))
    await page.keyboard.press(caretKey('Shift+End'))
    expect((await editorState()).empty).toBe(false)
  }).toPass({ timeout: 20_000 })
  await page.keyboard.press('ControlOrMeta+c')
  await content.getByText('Closing paragraph.', { exact: true }).click()
  await page.keyboard.press(caretKey('End'))
  await expect
    .poll(async () => {
      const { text, at } = await editorState()
      return text === 'Closing paragraph.' && at === text.length
    })
    .toBe(true)
  await page.keyboard.press('ControlOrMeta+v')
  await expect(content).toContainText('Closing paragraph.Zotero says (Doe, 2020) in the text.')

  // a second citation of the same source: the code it had, the result it showed
  const saved = pluginData((await saveDownload(page, info, 'citation-pasted.docx')).bytes)
  expect(saved.fields.map((field) => field.code)).toEqual([
    ...was.fields.map((field) => field.code),
    zotero.code,
  ])
  expect(saved.fields.at(-1)?.result).toBe('(Doe, 2020)')
  expect(saved.props).toEqual(was.props)
})
