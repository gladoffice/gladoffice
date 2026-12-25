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

it('Update Table writes no page number on the levels of the n switch', async () => {
  const body = (code: string) => field('TOC1', 'Old', code) + HEADINGS
  const some = await updated(body(' TOC \\o "1-3" \\n 2-3 \\h '), () => [4, 5, 6])
  expect(some.lines).toEqual(['TOC1 One4', 'TOC2 Two', 'TOC3 Three'])
  // the tab before a page number goes with it
  expect(some.xml.match(/<w:tab\/>/g)).toHaveLength(1)
  const all = await updated(body(' TOC \\o "1-3" \\n \\h '), () => [4, 5, 6])
  expect(all.lines).toEqual(['TOC1 One', 'TOC2 Two', 'TOC3 Three'])
  expect(all.xml).not.toContain('<w:tab/>')
  // a quoted separator is no switch
  const quoted = await updated(body(' TOC \\o "1-3" \\p "\\n" '), () => [4, 5, 6])
  expect(quoted.lines).toEqual(['TOC1 One4', 'TOC2 Two5', 'TOC3 Three6'])
  // Word needs no space around an argument, nor small letters
  for (const code of [' TOC \\n "2-3"\\o"1-3" ', ' TOC \\O "1-3" \\N 2-3 ', ' TOC \\n "2 - 3" ']) {
    const { lines } = await updated(body(code), () => [4, 5, 6])
    expect(lines, code).toEqual(['TOC1 One4', 'TOC2 Two', 'TOC3 Three'])
  }
  const odd = await updated(body(' TOC \\o "1-3" \\n "x" '), () => [4, 5, 6])
  expect(odd.result).toBe('ribbonTocFieldUnread')
  expect(odd.xml).toContain('Old')
})

const BOOKMARK = [
  '<w:bookmarkStart w:id="7" w:name="Part_B"/>',
  '<w:bookmarkEnd w:id="7"/>',
] as const
const inLine = (paragraph: string, marks: string) =>
  paragraph.replace('</w:pPr>', `</w:pPr>${marks}`)

it('Update Table lists only the headings inside the bookmark of the b switch', async () => {
  const contents = field('TOC1', 'Old', ' TOC \\o "1-3" \\b part_b ')
  const [start, end] = BOOKMARK
  // Word ends a range of whole paragraphs before the first text of the next one
  const range =
    heading(1, 'One') + inLine(heading(2, 'Two'), start) + heading(3, 'Three') + '<w:p/>'
  const after = inLine(heading(1, 'Four'), end) + heading(1, 'Five')
  const part = await updated(contents + range + after, () => [4, 5, 6, 7, 8])
  expect(part.lines).toEqual(['TOC2 Two5', 'TOC3 Three6'])
  expect(part.xml).toContain('\\b part_b')
  // marks that stand between paragraphs
  const between = await updated(
    contents + heading(1, 'One') + start + heading(2, 'Two') + end + heading(3, 'Three'),
  )
  expect(between.lines).toEqual(['TOC2 Two'])
})

it('Update Table finds a bookmark beside the headings of one content control', async () => {
  const contents = field('TOC1', 'Old', ' TOC \\o "1-3" \\b Part_B ')
  const [start, end] = BOOKMARK
  const control = (content: string) =>
    `<w:sdt><w:sdtPr><w:id w:val="5"/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
  const [one, two, three] = [heading(1, 'One'), heading(2, 'Two'), heading(3, 'Three')]
  for (const [body, lines] of [
    [control(start + one + two + end) + three, ['TOC1 One', 'TOC2 Two']],
    [control(one + start + two + end) + three, ['TOC2 Two']],
    [control(start + one + end + two) + three, ['TOC1 One']],
    [control(start + one + end) + two, ['TOC1 One']],
  ] as const)
    expect((await updated(contents + body)).lines).toEqual(lines)
})

it('Update Table leaves a table whose bookmark it cannot follow', async () => {
  const contents = field('TOC1', 'Old', ' TOC \\o "1-3" \\b Part_B ')
  const [start, end] = BOOKMARK
  const cut = heading(2, 'Two').replace('</w:p>', `${start}${run(' more')}</w:p>`)
  for (const rest of [
    HEADINGS,
    heading(1, 'One') + inLine(heading(2, 'Two'), start),
    heading(1, 'One') + cut + heading(3, 'Three') + inLine(heading(1, 'Four'), end),
  ]) {
    const { result, xml } = await updated(contents + rest)
    expect(result).toBe('ribbonTocFieldUnread')
    expect(xml).toContain(contents)
  }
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
