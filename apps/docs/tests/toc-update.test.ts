// SPDX-License-Identifier: Apache-2.0
// Update Table on the fields of an opened file (docs/spec/docs-references-ui.md).
import { parseDocx } from '@gladoffice/docx-engine'
import { updateReferencesToc } from '@gladoffice/docs-core/editor/references'
import { t } from '@gladoffice/docs-core/i18n/locale'
import type { Editor } from '@tiptap/core'
import { expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { editAndSave, run, saved } from './helpers/checked-save'

const heading = (level: number, s: string) =>
  `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/><w:outlineLvl w:val="${level - 1}"/></w:pPr>${run(s)}</w:p>`
const TAB = '<w:tab w:val="right" w:leader="hyphen" w:pos="7777"/>'
const char = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
/** a field of one cached line, its instruction in one or more runs */
const field = (style: string, line: string, ...code: string[]) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:tabs><w:tab w:val="left" w:pos="440"/>${TAB}</w:tabs></w:pPr>` +
  char('begin') +
  code.map((s) => `<w:r><w:instrText xml:space="preserve">${s}</w:instrText></w:r>`).join('') +
  `${char('separate')}${run(line)}<w:r><w:tab/></w:r>${run('1')}${char('end')}</w:p>`
const FIGURES = field('TableofFigures', 'Figure 1', ' TOC \\h \\z \\c "Figure" ')
const HEADINGS = heading(1, 'One') + heading(2, 'Two') + heading(3, 'Three')

async function updated(body: string, pages?: () => number[]) {
  const { blocks, styles } = await parseDocx(await buildDocx({ bodyXml: body }))
  let result: string | undefined
  const written = saved(
    await editAndSave(body, (editor: Editor) => {
      editor.storage.listNumbering.styles = styles
      result = updateReferencesToc(editor, blocks, t, pages)
    }),
  )
  const xml = written.xml.replace(/ w14:paraId="\w+"/g, '')
  const lines = [...xml.matchAll(/<w:p>(?:(?!<\/w:p>).)*?w:val="(TOC\d)".*?<\/w:p>/g)]
  return {
    result,
    xml,
    lines: lines.map(
      (m) => `${m[1]} ${m[0].replace(/<w:instrText.*?<\/w:instrText>|<[^>]*>/g, '')}`,
    ),
  }
}

it('Update Table passes over a list of figures', async () => {
  const contents = field('TOC1', 'Old', ' TOC \\o "1-3" \\h \\z \\u ')
  const { xml, lines } = await updated(FIGURES + contents + HEADINGS)
  expect(xml).toContain(FIGURES)
  expect(lines).toEqual(['TOC1 One', 'TOC2 Two', 'TOC3 Three'])
  const alone = await updated(FIGURES + HEADINGS)
  expect(alone.result).toBe('ribbonTocNotFound')
  expect(alone.xml).toContain(FIGURES)
})

it('Update Table keeps the instruction, its levels and the tab stop', async () => {
  const body = field('TOC1', 'Old', ' TOC \\o "2-', '3" \\h \\p "-" ') + HEADINGS
  const { xml, lines } = await updated(body, () => [4, 5, 6])
  expect(xml).toContain(' TOC \\o "2-3" \\h \\p "-" ')
  expect(lines).toEqual(['TOC2 Two5', 'TOC3 Three6'])
  expect(xml.split(TAB)).toHaveLength(3)
  expect(xml).not.toContain('9350')
})

it('Update Table takes the headings of the level when a named style is not in the file', async () => {
  // a localised Word names its own styles, the file has "heading 1"
  const body = (code: string) => field('TOC1', 'Old', code) + HEADINGS
  const both = await updated(body(' TOC \\o "2-3" \\t "Überschrift 1;1" '), () => [4, 5, 6])
  expect(both.lines).toEqual(['TOC1 One4', 'TOC2 Two5', 'TOC3 Three6'])
  const only = await updated(body(' TOC \\t "Überschrift 1;1" '))
  expect(only.lines).toEqual(['TOC1 One'])
})

it('Update Table lists the paragraphs of the styles the instruction names', async () => {
  const quote = `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/></w:pPr>${run('Appendix')}</w:p>`
  const body = (code: string) => field('TOC1', 'Old', code) + HEADINGS + quote
  const both = await updated(body(' TOC \\o "1-1" \\t "List Paragraph,2" '), () => [4, 5, 6])
  expect(both.lines).toEqual(['TOC1 One4', 'TOC2 Appendix'])
  const only = await updated(body(' TOC \\t "List Paragraph;1" '))
  expect(only.lines).toEqual(['TOC1 Appendix'])
})
