// SPDX-License-Identifier: Apache-2.0
// A heading numbered through its style is a list item in the editor and a heading for everybody who
// asks (docs/spec/docs-shared-agent.md, Numbered headings; docs/spec/docs-export-lifecycle.md).
import { Editor, type JSONContent } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { afterEach, describe, expect, it } from 'vitest'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { listGoToItems } from '@gladoffice/docs-core/editor/goto'
import { collectHeadings, shownHeadingLevel } from '@gladoffice/docs-core/editor/headings'
import { setHeadingLevel } from '@gladoffice/docs-core/editor/nav-outline'
import { executeOps } from '@gladoffice/docs-core/ai/ops'
import { buildDocumentContext, serializeRangeToHtml } from '@gladoffice/docs-core/ai/protocol'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { withNumberedHeadings } from '@gladoffice/docs-core/numbered-headings'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { encodeDocsAs } from '../src/web/save-encode'
import { exportMarkdownFile } from '../src/renderer/markdown-files'

const p = (text: string, props = '') =>
  `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`
const styled = (text: string, id: string) => p(text, `<w:pStyle w:val="${id}"/>`)
const item = (text: string) => p(text, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>')

const style = (level: number, outline: number) =>
  `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Kapitel${level}"><w:name w:val="heading ${level}"/>` +
  `<w:pPr><w:numPr><w:ilvl w:val="${level - 1}"/><w:numId w:val="7"/></w:numPr>` +
  `<w:outlineLvl w:val="${outline}"/></w:pPr></w:style>`

const level = (ilvl: number, text: string, pStyle = '') =>
  `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="decimal"/>${pStyle}<w:lvlText w:val="${text}"/></w:lvl>`
const NUMBERING =
  '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  `<w:abstractNum w:abstractNumId="7">${level(0, '%1', '<w:pStyle w:val="Kapitel1"/>')}${level(1, '%1.%2', '<w:pStyle w:val="Kapitel2"/>')}</w:abstractNum>` +
  `<w:abstractNum w:abstractNumId="2">${level(0, '%1.')}</w:abstractNum>` +
  '<w:num w:numId="7"><w:abstractNumId w:val="7"/></w:num>' +
  '<w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num></w:numbering>'

const BODY =
  styled('Intro', 'Kapitel1') +
  p('Text') +
  styled('Costs', 'Kapitel1') +
  styled('Staff', 'Kapitel2') +
  item('First') +
  item('Second')

const editors = new Set<Editor>()
afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors.clear()
})

async function open(outline = 0) {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml: BODY,
      extraStylesXml: style(1, outline) + style(2, outline && outline + 1),
      numberingXml: NUMBERING,
    }),
  )
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.add(editor)
  editor.storage.listNumbering.defs = parsed.numbering
  editor.storage.listNumbering.styles = parsed.styles
  // the numbers are drawn anew with the next transaction after new definitions
  editor.view.dispatch(editor.state.tr)
  return editor
}

const types = (editor: Editor) => editor.state.doc.content.content.map((node) => node.type.name)
const run = (editor: Editor, op: Record<string, unknown>) => executeOps(editor, [op])

describe('a heading numbered through its style', () => {
  it('is drawn as a heading of its level, and Go To lists it', async () => {
    const editor = await open()
    expect(types(editor)[0]).toBe('docListItem')
    const levels = [...editor.view.dom.children].map((el) => shownHeadingLevel(el))
    expect(levels).toEqual([1, 0, 1, 2, 0, 0])
    const styles = editor.storage.listNumbering.styles
    const labels = listGoToItems(editor.state.doc, 'heading', styles).map((each) => each.label)
    expect(labels).toEqual(['Intro', 'Costs', 'Staff'])
  })

  it("takes the paragraph's own outline level before the style's, also after an edit and a save", async () => {
    const numbered = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'
    const own = (level: number) => `<w:outlineLvl w:val="${level}"/>`
    const read = async (bytes: Uint8Array) => {
      const parsed = await parseDocx(bytes)
      const editor = new Editor({
        element: document.createElement('div'),
        extensions: editorExtensions,
        content: blocksToPmDoc(parsed.blocks) as never,
      })
      editors.add(editor)
      const headings = () =>
        collectHeadings(editor.state.doc, parsed.styles).map(({ text, level }) => [text, level])
      return { parsed, editor, headings }
    }
    const before = `<w:pPrChange w:id="9" w:author="A"><w:pPr>${own(0)}</w:pPr></w:pPrChange>`
    const { parsed, editor, headings } = await read(
      await buildDocx({
        bodyXml:
          p('Part', numbered + own(1)) +
          p('Body', '<w:pStyle w:val="Kapitel1"/>' + own(9)) +
          p('Was one', numbered + before),
        extraStylesXml: style(1, 0),
        numberingXml: NUMBERING,
      }),
    )
    expect(headings()).toEqual([['Part', 2]])
    const { bytes } = await encodeDocsAs('md', {
      title: 'Book',
      document: () => editor.getJSON(),
      numbering: () => ({ defs: parsed.numbering, styles: parsed.styles }),
    })
    expect(new TextDecoder().decode(bytes)).toBe('## 1. Part\n\n1. Body\n2. Was one\n')
    // Enter in the middle: both halves have the level, as in Word
    editor.chain().setTextSelection(3).splitBlock().run()
    expect(headings()).toEqual([
      ['Pa', 2],
      ['rt', 2],
    ])
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const again = await read(await saveDocx(parsed, plan.saveBlocks))
    expect(again.headings()).toEqual(headings())
    expect(again.editor.state.doc.child(2).attrs.outlineLevel).toBe(0)
  })

  it('with an own outline level keeps its other properties when it is centred or split', async () => {
    const kept =
      '<w:kinsoku w:val="0"/><w:snapToGrid w:val="0"/><w:textAlignment w:val="center"/>' +
      '<w:outlineLvl w:val="1"/><w:rPr><w:b/><w:color w:val="FF0000"/></w:rPr>'
    const numbered = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: p('Part', numbered + kept), numberingXml: NUMBERING }),
    )
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    editors.add(editor)
    const node = editor.state.doc.child(0)
    const centred = { ...node.attrs, align: 'center' }
    editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, centred))
    editor.chain().setTextSelection(3).splitBlock().run()
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const again = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
    const halves = again.blocks.filter((block) => block.type === 'listItem')
    expect(halves).toHaveLength(2)
    for (const { rawPPr } of halves) {
      expect(rawPPr).toContain('<w:jc w:val="center"/>')
      for (const property of kept.match(
        /<w:(?:kinsoku|snapToGrid|textAlignment|outlineLvl|color) [^>]*>/g,
      )!)
        expect(rawPPr).toContain(property)
    }
  })

  it('takes the level Promote and Demote give it, also over one of its own', async () => {
    const editor = await open()
    const { styles } = editor.storage.listNumbering
    const { tr, schema, doc } = editor.state
    tr.setNodeMarkup(0, undefined, { ...doc.child(0).attrs, outlineLevel: 2 })
    expect(collectHeadings(tr.doc, styles)[0]!.level).toBe(2)
    expect(setHeadingLevel(tr, schema, 0, 1, styles)).toBe(true)
    expect(collectHeadings(tr.doc, styles)[0]!.level).toBe(1)
  })

  it('keeps its level by its style name in a file whose outline levels are damaged', async () => {
    const editor = await open(-1)
    const levels = [...editor.view.dom.children].map((el) => shownHeadingLevel(el))
    expect(levels.slice(0, 4)).toEqual([1, 0, 1, 2])
  })

  it('has its number as text in Markdown, and the lists keep their own numbers', async () => {
    const editor = await open()
    const { defs, styles } = editor.storage.listNumbering
    const source = {
      id: 'save-as',
      frontmatter: '',
      encoding: 'utf-8' as const,
      bom: false,
      newline: '\n' as const,
      warnings: [],
    }
    const numbering = { defs, styles }
    const out = await exportMarkdownFile(editor.getJSON(), source, { lossy: true, numbering })
    expect(out.ok && out.markdown).toBe(
      '# 1 Intro\n\nText\n\n# 2 Costs\n\n## 2.1 Staff\n\n1. First\n2. Second\n',
    )
  })

  it('keeps the numbers of a list that starts again right after another in Markdown', async () => {
    const level = (start: number) => ({ numFmt: 'decimal', lvlText: '%1.', start })
    const def = (numId: string, start: number) => ({
      numId,
      abstractNumId: numId,
      levels: { 0: level(start), 1: level(1) },
      startOverrides: {},
    })
    const defs = new Map([def('1', 1), def('2', 5), def('3', 1)].map((each) => [each.numId, each]))
    const item = (numId: string, text: string, ilvl = 0) => ({
      type: 'docListItem',
      attrs: { kind: 'ordered', numId, ilvl },
      content: [{ type: 'text', text }],
    })
    const document = {
      type: 'doc',
      content: [
        item('1', 'One'),
        item('1', 'Inner', 1),
        item('1', 'Two'),
        item('2', 'Five'),
        item('2', 'Six'),
        item('3', 'Again'),
      ],
    }
    const source = {
      id: 'save-as',
      frontmatter: '',
      encoding: 'utf-8' as const,
      bom: false,
      newline: '\n' as const,
      warnings: [],
    }
    const out = await exportMarkdownFile(document, source, { lossy: true, numbering: { defs } })
    expect(out.ok && out.markdown).toBe(
      '1. One\n   1. Inner\n2. Two\n\n5) Five\n6) Six\n\n1. Again\n',
    )
    // one list in Word, a plain paragraph in it
    const parted = {
      type: 'doc',
      content: [
        item('1', 'One'),
        { type: 'docParagraph', content: [{ type: 'text', text: 'Plain' }] },
        item('1', 'Two'),
      ],
    }
    const apart = await exportMarkdownFile(parted, source, { lossy: true, numbering: { defs } })
    expect(apart.ok && apart.markdown).toBe('1. One\n\nPlain\n\n2. Two\n')
  })

  it('counts the numbers of headings that are not exported as such', () => {
    const attrs = { styleId: 'Kapitel1', kind: 'ordered', numId: '7', ilvl: 0 }
    const text = (value: string): JSONContent[] => [{ type: 'text', text: value }]
    const defs = new Map([
      [
        '7',
        {
          numId: '7',
          abstractNumId: '7',
          levels: { 0: { numFmt: 'decimal', lvlText: '%1', start: 1 } },
          startOverrides: {},
        },
      ],
    ])
    const out = withNumberedHeadings(
      {
        type: 'doc',
        content: [
          { type: 'docParagraph', attrs: { strayList: { numId: '7', ilvl: 0 } } },
          { type: 'docListItem', attrs, content: text('After') },
        ],
      },
      { defs, styles: new Map([['Kapitel1', { headingLevel: 1 }]]) },
    )
    expect(out.content![1]).toMatchObject({ type: 'docHeading', attrs: { level: 1 } })
    expect(out.content![1]!.content!.map((each) => each.text).join('')).toBe('2 After')
  })

  it('is a heading for the assistant, which gets no number to copy', async () => {
    const editor = await open()
    expect(serializeRangeToHtml(editor, 0, 4)).toBe(
      '<h1>Intro</h1>\n<p>Text</p>\n<h1>Costs</h1>\n<h2>Staff</h2>\n<ol><li>First</li></ol>',
    )
    expect(JSON.stringify(buildDocumentContext(editor))).toMatch(/h2[^\n]*Staff/)
  })

  it('is what a heading target means, and no list target', async () => {
    const editor = await open()
    const bold = (target: object) => run(editor, { op: 'setFont', target, bold: true }).results[0]
    expect(bold({ nodeType: 'docHeading' })?.matched).toBe(3)
    expect(bold({ nodeType: 'docHeading', headingLevel: 2 })?.matched).toBe(1)
    expect(bold({ nodeType: 'docListItem' })?.matched).toBe(2)
  })

  it('keeps its number when list ops or its own level are applied to it', async () => {
    const editor = await open()
    const target = { blockIndexes: [0, 2] }
    for (const op of [
      { op: 'setHeadingLevel', target, level: 1 },
      { op: 'setList', target, kind: 'bullet' },
      { op: 'clearList', target },
    ])
      expect(run(editor, op).results[0]?.changed, op.op).toBe(0)
    expect(types(editor)[0]).toBe('docListItem')
  })

  it('takes the number of its new style when setHeadingLevel moves it', async () => {
    const moved = { styleId: 'Kapitel2', numId: '7', ilvl: 1 }
    const editor = await open()
    run(editor, { op: 'setHeadingLevel', target: { blockIndexes: [2] }, level: 2 })
    expect(types(editor)[2]).toBe('docListItem')
    expect(editor.state.doc.child(2).attrs).toMatchObject(moved)
    // so do Promote and Demote, and a number of its own stays
    const demoted = (own: object) => {
      const { tr, schema, doc } = editor.state
      tr.setNodeMarkup(0, undefined, { ...doc.child(0).attrs, ...own })
      setHeadingLevel(tr, schema, 0, 2, editor.storage.listNumbering.styles)
      return tr.doc.child(0)
    }
    expect(demoted({}).type.name).toBe('docListItem')
    expect(demoted({}).attrs).toMatchObject(moved)
    expect(demoted({ numId: '2' }).attrs).toMatchObject({ numId: '2', ilvl: 0, outlineLevel: null })
  })

  it('demoted to a level without a number and promoted again is saved at its level', async () => {
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: BODY, extraStylesXml: style(1, 0), numberingXml: NUMBERING }),
    )
    const { styles } = parsed
    const content = blocksToPmDoc(parsed.blocks) as never
    const editor = new Editor({ extensions: editorExtensions, content })
    editors.add(editor)
    for (const level of [2, 1]) {
      const { tr, schema } = editor.state
      expect(setHeadingLevel(tr, schema, 0, level, styles)).toBe(true)
      editor.view.dispatch(tr)
      const { styleId } = editor.state.doc.child(0).attrs
      expect(styles.get(styleId)?.headingLevel).toBe(level)
    }
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    const again = await parseDocx(await saveDocx(parsed, plan.saveBlocks))
    const saved = new Editor({
      extensions: editorExtensions,
      content: blocksToPmDoc(again.blocks) as never,
    })
    editors.add(saved)
    expect(collectHeadings(saved.state.doc, again.styles)[0]).toMatchObject({ level: 1 })
  })

  it('is an entry of a new table of contents', async () => {
    const editor = await open()
    expect(run(editor, { op: 'insertToc', afterBlockIndex: -1 }).ok).toBe(true)
    const entries = editor.state.doc.content.content
      .map((node) => node.attrs.fieldDisplay)
      .filter(Boolean)
    expect(entries.map(({ left, level: at }) => [at, left])).toEqual([
      [1, 'Intro'],
      [1, 'Costs'],
      [2, 'Staff'],
    ])
  })

  it('stays numbered when the assistant writes it anew', async () => {
    const editor = await open()
    const input = {
      startBlockIndex: 2,
      endBlockIndex: 3,
      html: '<h1>Spending</h1><h2>People</h2>',
    }
    const done = await executeTool(
      editor,
      { id: '1', name: 'replace_blocks', input },
      { bullet: '1', ordered: '2' },
    )
    expect(done.isError).toBeFalsy()
    const [costs, staff] = [editor.state.doc.child(2), editor.state.doc.child(3)]
    expect([costs.textContent, staff.textContent]).toEqual(['Spending', 'People'])
    expect(costs.type.name).toBe('docListItem')
    expect(costs.attrs).toMatchObject({ styleId: 'Kapitel1', numId: '7', ilvl: 0 })
    expect(staff.attrs).toMatchObject({ styleId: 'Kapitel2', numId: '7', ilvl: 1 })
  })
})
