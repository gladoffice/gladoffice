// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { NodeSelection, type Transaction } from '@tiptap/pm/state'
import { encodeText, decodeText } from '@gladoffice/platform'
import { parseMarkdown } from '@gladoffice/markdown-docx'
import { altOfNode } from '@gladoffice/docs-core/accessibility'
import { parseInlineFragment, serializeRangeToHtml } from '@gladoffice/docs-core/ai/protocol'
import { inlineToRuns } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { moveBlocks } from '@gladoffice/docs-core/editor/move-block'
import { importMarkdownFile, exportMarkdownFile } from '../src/renderer/markdown-files'
import { MarkdownMetadata } from '../src/renderer/markdown-metadata'
import { buildDocBytes } from '../src/renderer/doc-bytes'
import { computeListMarkerInfos } from '@gladoffice/docs-core/editor/numbering'
import { importHtml } from '../src/renderer/html-import'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { createTextFormatAdapter } from '../src/web/text-format-adapter'
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import { fileActionContext } from './helpers/save-editor'

// jsdom has no ClipboardEvent; ProseMirror's pasteHTML only needs the constructor
;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
function editing(imported: Awaited<ReturnType<typeof importMarkdownFile>>) {
  expect(imported.ok, JSON.stringify(imported.diagnostics)).toBe(true)
  if (!imported.ok) throw new Error('Import failed')
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [...editorExtensions, MarkdownMetadata],
    editorProps: { handleScrollToSelection: () => true },
    content: imported.document,
  })
  editors.push(editor)
  return { editor, imported }
}

async function open(
  text: string,
  encoding = 'utf-8' as 'utf-8' | 'utf-16le' | 'utf-16be',
  bom = false,
) {
  const { editor, imported } = editing(await importMarkdownFile(encodeText(text, encoding, bom)))
  const save = async () => {
    const result = await exportMarkdownFile(editor.getJSON(), imported.source)
    expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true)
    if (!result.ok) throw new Error('Export failed')
    return {
      ...result,
      tree: await parseMarkdown(
        decodeText(result.bytes)!.text.replace(imported.source.frontmatter, ''),
      ),
    }
  }
  return { imported, editor, save }
}
function textNodes(value: unknown): string {
  return JSON.stringify(value)
}

it('Markdown files import editable headings and inline formatting and save edits', async () => {
  const view = await open(
    '# Heading\n\n**bold** *italic* ~~strike~~ `literal *code*` [link](https://example.com "Title")\n',
  )
  expect([...view.imported.docxBytes.subarray(0, 2)]).toEqual([80, 75])
  expect(view.editor.state.doc.firstChild?.type.name).toBe('docHeading')
  let codeFont: unknown
  view.editor.state.doc.descendants((node) => {
    if (node.text === 'literal *code*')
      codeFont = node.marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs.fontAscii
  })
  expect(codeFont).toBe('Consolas')
  view.editor.commands.insertContentAt(1, 'Edited ')
  const saved = await view.save()
  expect(saved.markdown).toContain('# Edited Heading')
  expect(saved.markdown).toContain('**bold**')
  expect(saved.markdown).toContain('*italic*')
  expect(saved.markdown).toContain('~~strike~~')
  expect(saved.markdown).toContain('`literal *code*`')
  expect(saved.markdown).toContain('[link](https://example.com "Title")')
})

it('Markdown files keep the link around a picture, and refuse an unsafe one', async () => {
  const badges =
    '[![Build](https://ci.example/badge.svg)](https://ci.example/run "Runs") [![npm](npm.svg)](https://npm.example)'
  const view = await open(
    `# Title\n\n${badges}\n\n- [![In a list](a.png)](https://example.com/a)\n\n| [![In a cell](b.png)](https://example.com/b) |\n| --- |\n| x |\n`,
  )
  view.editor.commands.insertContentAt(1, 'X')
  const saved = await view.save()
  expect(saved.markdown).toContain('# XTitle')
  for (const picture of [
    ...badges.split(/ (?=\[!)/),
    '- [![In a list](a.png)](https://example.com/a)',
    '| [![In a cell](b.png)](https://example.com/b) |',
  ])
    expect(saved.markdown).toContain(picture)
  for (const text of ['[![a](a.png)](file:///etc/passwd)', '- [![a](a.png)](file:///etc/passwd)']) {
    const refused = await importMarkdownFile(encodeText(text, 'utf-8', false))
    expect(refused.ok, text).toBe(false)
    expect(refused.diagnostics.map((item) => item.code)).toContain('unsafe-link')
  }
})

it('Markdown files keep a wrapped line wrapped, and a forced break forced', async () => {
  const body =
    'Wrapped at a\nfixed **width, as\nmost** [read\nme](https://example.com) files.\n\n' +
    'Forced  \nbreak.\n\n' +
    '> quoted and\n> wrapped\n\n' +
    '- an item over\n  two lines\n\n1. one and\n   more\n\n- [ ] a task\n  over two\n\n' +
    'Text before\n![a picture](a.png)\nand after it.\n\n' +
    '[![a](a.png)](https://a.example)\n[![b](b.png)](https://b.example) ![c](c.png)\n'
  const view = await open(`# Title\n\n${body}`)
  view.editor.commands.insertContentAt(1, 'X')
  expect((await view.save()).markdown).toBe(`# XTitle\n\n${body}`)
  // the canvas shows the lines of the file
  expect(view.editor.state.doc.child(1).textBetween(0, 20, '', '|')).toBe('Wrapped at a|fixed w')
})

async function asWord(view: ReturnType<typeof editing>) {
  const { ctx, state } = fileActionContext(view.editor)
  const { parsed } = view.imported
  Object.assign(state, { doc: { parsed }, sections: readSections(parsed) })
  return parseDocx((await buildDocBytes(ctx))!)
}

it('plain text saved as Word reopens with the direction of each line', async () => {
  const txt = createTextFormatAdapter('txt')
  const bytes = encodeText('42 مرحبا ABC\nEnglish שלום\nשלום', 'utf-8', false)
  const view = editing(await txt.importFile(bytes))
  const { blocks } = await asWord(view)
  const lines = blocks.filter((b) => b.type === 'paragraph')
  expect(lines.map((b) => !!b.format?.bidi)).toEqual([true, false, true])
  const text = await txt.exportFile(view.editor.getJSON(), view.imported.source)
  expect(text.ok && text.bytes).toEqual(bytes)
})

it('right-to-left text of a Markdown file is saved as Word with its direction, and the file holds none', async () => {
  const body = 'שלום ABC עולם.\n\n- פריט iPhone 15\n\n| תא X |\n| --- |\n| b |\n\nPlain\n'
  const view = await open(body)
  view.editor.commands.insertContentAt(view.editor.state.doc.content.size - 1, ' text')
  const xml = (await asWord(view)).internal.documentXml
  const paragraphs = xml.match(/<w:p[ >].*?<\/w:p>/gs)!.map((p) => ({
    bidi: p.includes('<w:bidi/>'),
    latin: p
      .match(/<w:r[ >].*?<\/w:r>/gs)!
      .filter((run) => !run.includes('<w:rtl/>'))
      .map((run) => run.replace(/<[^>]*>/g, '')),
  }))
  expect(paragraphs).toEqual([
    { bidi: true, latin: ['ABC'] },
    { bidi: true, latin: ['iPhone 15'] },
    // the page draws an unmarked cell from the left
    { bidi: false, latin: [' X'] },
    { bidi: false, latin: ['b'] },
    { bidi: false, latin: ['Plain text'] },
  ])
  expect((await view.save()).markdown).toBe(body.replace('Plain', 'Plain text'))
})

it('a wrapped paragraph gets no forced break when pasted, rewritten by the agent or saved as Word', async () => {
  const text = 'one\ntwo\n\nlast  \nline\n'
  const cut = (view: Awaited<ReturnType<typeof open>>, from: number, to: number) => {
    const { dom } = view.editor.view.serializeForClipboard(view.editor.state.doc.slice(from, to))
    view.editor.commands.deleteRange({ from, to })
    return dom.innerHTML
  }
  const pasted = await open(text)
  const html = cut(pasted, 1, 8)
  pasted.editor.commands.setTextSelection(1)
  pasted.editor.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
  expect((await pasted.save()).markdown).toBe(text)

  // in a Word document, which has no such line end, it is the break it is shown as
  const word = new Editor({ extensions: [...editorExtensions, MarkdownMetadata] })
  editors.push(word)
  word.view.pasteHTML(html, new Event('paste') as ClipboardEvent)
  expect(inlineToRuns(word.getJSON().content![0].content!)[0].text).toBe('one\ntwo')

  const rewritten = await open(text)
  const seen = serializeRangeToHtml(rewritten.editor, 0, 1)
  expect(seen).toContain('one two')
  rewritten.editor.commands.insertContentAt({ from: 1, to: 8 }, parseInlineFragment('one two!'))
  expect((await rewritten.save()).markdown).toBe('one two!\n\nlast  \nline\n')

  const [wrapped, forced] = rewritten.imported.document.content!
  expect(inlineToRuns(wrapped.content!).map((run) => run.text)).toEqual(['one two'])
  expect(inlineToRuns(forced.content!).map((run) => run.text)).toEqual(['last\nline'])
})

it('a line emptied or a heading made of wrapped lines stays one block', async () => {
  const view = await open('one\ntwo\nthree\n\nTwo line\nheading\n===\n\n- first\n  second\n')
  // the words of the middle line, then of the item's first one
  view.editor.commands.deleteRange({ from: 5, to: 8 })
  let item = 0
  view.editor.state.doc.descendants((node, pos) => {
    if (node.text === 'first') item = pos
  })
  view.editor.commands.deleteRange({ from: item, to: item + 5 })
  expect((await view.save()).markdown).toBe('one\nthree\n\nTwo line\nheading\n===\n\n- second\n')
  // a space left on the line is as good as nothing
  view.editor.commands.insertContentAt(5, ' ')
  expect((await view.save()).markdown).toBe('one\nthree\n\nTwo line\nheading\n===\n\n- second\n')
  view.editor.view.dispatch(
    view.editor.state.tr.insertText('A ', view.editor.state.doc.child(0).nodeSize + 1),
  )
  expect((await view.save()).markdown).toBe('one\nthree\n\n# A Two line heading\n\n- second\n')
})

it('Markdown files preserve nested loose lists, ordered starts and task state', async () => {
  const view = await open(
    '7. Seven\n\n   Continuation\n\n   - Nested\n8. Eight\n\n- [ ] Open\n- [x] Done\n',
  )
  const saved = await view.save()
  expect(saved.markdown).toContain('7. Seven')
  expect(saved.markdown).toContain('8. Eight')
  expect(saved.markdown).toMatch(/Seven\n\n\s+Continuation/)
  expect(saved.markdown).toContain('- Nested')
  expect(saved.markdown).toContain('- [ ] Open')
  expect(saved.markdown).toContain('- [x] Done')
  let at = -1
  view.editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.startsWith('☐')) at = pos
  })
  expect(at).toBeGreaterThan(0)
  view.editor.commands.insertContentAt({ from: at, to: at + 1 }, '☑')
  expect((await view.save()).markdown).toContain('- [x] Open')
})

it('Markdown files preserve quotes, code languages, dividers and formulas', async () => {
  const view = await open(
    '> Quoted **bold**\n>\n> Second paragraph\n\n```ts\nconst value = `code`;\n\nnext();\n```\n\n---\n\nInline $x^2$\n\n$$\ny^2\n$$\n',
  )
  const saved = await view.save()
  expect(saved.markdown).toContain('> Quoted **bold**')
  let codeFont: unknown
  view.editor.state.doc.descendants((node) => {
    if (node.text?.startsWith('const value')) {
      const style = node.marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs
      codeFont = style?.fontAscii ?? style?.font
    }
  })
  expect(codeFont).toBe('Consolas')
  expect(saved.markdown).toContain('> Second paragraph')
  expect(saved.markdown).toContain('```ts\nconst value = `code`;\n\nnext();\n```')
  expect(saved.tree.content?.some((node) => node.type === 'horizontalRule')).toBe(true)
  expect(textNodes(saved.tree)).toContain('inlineMath')
  expect(textNodes(saved.tree)).toContain('blockMath')
})

it('Markdown prices open as text and save back unchanged', async () => {
  const view = await open('It costs $5 and $10 later.\n\nSave $5 (20% off), now $20.\n')
  expect(view.editor.state.doc.textContent).toBe(
    'It costs $5 and $10 later.Save $5 (20% off), now $20.',
  )
  view.editor.commands.insertContentAt(1, 'Now ')
  const saved = await view.save()
  expect(saved.markdown).toBe('Now It costs $5 and $10 later.\n\nSave $5 (20% off), now $20.\n')
  expect(textNodes(saved.tree)).not.toContain('inlineMath')
})

it('Markdown text that would read as a formula saves with escaped dollars', async () => {
  const view = await open('# Prices\n')
  view.editor.commands.insertContentAt(view.editor.state.doc.content.size, {
    type: 'docParagraph',
    content: [{ type: 'text', text: 'Pay $x$ or $5' }],
  })
  const saved = await view.save()
  expect(saved.markdown).toContain('Pay \\$x\\$ or \\$5')
  expect(textNodes(saved.tree)).not.toContain('inlineMath')
})

it('Markdown with KaTeX blackboard letters opens with its formula', async () => {
  const view = await open('Let $x \\in \\R$ hold.\n')
  let math = 0
  view.editor.state.doc.descendants((node) => {
    if (node.type.name === 'docInlineMath') math++
  })
  expect(math).toBe(1)
})

it('Markdown block formulas outside the subset open as source and save', async () => {
  const view = await open('Water:\n\n$$\\ce{H2O}$$\n')
  view.editor.commands.insertContentAt(1, 'Pure ')
  const saved = await view.save()
  expect(saved.markdown).toBe('Pure Water:\n\n$$\\ce{H2O}$$\n')
  expect(saved.tree.content?.[1]).toMatchObject({
    type: 'blockMath',
    attrs: { latex: '\\ce{H2O}' },
  })
})

it('Markdown block formulas save as one only while their text still is one', async () => {
  const text = 'A\n\n$$\\ce{H2O}$$\n\n$$\\ce{CO2}$$\n\nB\n'
  const edited = async (edit: (tr: Transaction) => void) => {
    const view = await open(text)
    const { tr, doc } = view.editor.state
    expect(doc.textBetween(4, 16)).toBe('$$\\ce{H2O}$$')
    edit(tr)
    view.editor.view.dispatch(tr)
    const { markdown } = await view.save()
    view.editor.commands.undo()
    expect((await view.save()).markdown).toBe(text)
    return markdown
  }
  const edits: [(tr: Transaction) => void, string][] = [
    [(tr) => tr.insertText('_3', 13), 'A\n\n$$\n\\ce{H2O_3}\n$$\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.insertText(' ', 16), text],
    [(tr) => tr.insertText('A sentence.', 4, 16), 'A\n\nA sentence.\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.insertText('Not $x$', 4, 16), 'A\n\nNot \\$x\\$\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.insertText('Pay $5', 4, 16), 'A\n\nPay $5\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.delete(4, 16), 'A\n\n\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.delete(6, 14), 'A\n\n\\$\\$\\$\\$\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.split(10), 'A\n\n\\$\\$\\\\ce{\n\nH2O}\\$\\$\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.join(3), 'A\\$\\$\\\\ce{H2O}\\$\\$\n\n$$\\ce{CO2}$$\n\nB\n'],
    [(tr) => tr.join(17), 'A\n\n\\$\\$\\\\ce{H2O}\\$\\$\\$\\$\\\\ce{CO2}\\$\\$\n\nB\n'],
  ]
  const saved: string[] = []
  for (const [edit] of edits) saved.push(await edited(edit))
  expect(saved).toEqual(edits.map(([, expected]) => expected))
  // an equation of the model, selected and typed over
  const equation = await open('A\n\n$$\ny^2\n$$\n')
  const { tr, doc } = equation.editor.state
  expect(doc.child(1).attrs.formulaDisplay).toBeTruthy()
  equation.editor.view.dispatch(
    tr.setSelection(NodeSelection.create(doc, 3)).insertText('A sentence.'),
  )
  expect((await equation.save()).markdown).toBe('A\n\nA sentence.\n')
  // a formula of several lines
  const lines = await open('A\n\n$$\n\\ce{H2O}\n\\ce{CO2}\n$$\n')
  lines.editor.view.dispatch(lines.editor.state.tr.insertText('_3', 13))
  expect((await lines.save()).markdown).toBe('A\n\n$$\n\\ce{H2O_3}\n\\ce{CO2}\n$$\n')
})

it('Markdown inline formulas outside the subset open as source and save as formulas', async () => {
  const text =
    'Water $\\ce{H2O}$ boils, \\$x\\$ is text.\n\n- Item $\\ce{CO2}$\n\n\n| A         |\n| --------- |\n| $\\ce{O2}$ |\n'
  const view = await open(text)
  expect(view.editor.state.doc.textContent).toContain('Water $\\ce{H2O}$ boils, $x$ is text.')
  view.editor.commands.insertContentAt(1, 'Pure ')
  expect((await view.save()).markdown).toBe(`Pure ${text}`)
  // formatting on a part of the source, and an edit inside it, leave it a formula
  const at = 'Pure Water $\\ce{H'.length + 1
  view.editor
    .chain()
    .setTextSelection({ from: at, to: at + 1 })
    .setMark('bold')
    .run()
  view.editor.view.dispatch(view.editor.state.tr.insertText('_2', at + 2))
  expect((await view.save()).markdown).toContain('Water $\\ce{H2O_2}$ boils')
  // an edit that leaves no formula is text
  view.editor.commands.deleteRange({
    from: 'Pure Water '.length + 1,
    to: 'Pure Water $'.length + 1,
  })
  expect((await view.save()).markdown).toContain('Water \\\\ce{H2O\\_2}\\$ boils')
})

it('Markdown export writes each of two display equations in one paragraph', async () => {
  const equation = (text: string) =>
    `<m:oMathPara><m:oMath><m:r><m:t>${text}</m:t></m:r></m:oMath></m:oMathPara>`
  const view = await open('A\n')
  const node = {
    type: 'docProtected',
    attrs: { formulaDisplay: { tokens: ['x', 'y'], omml: equation('x') + equation('y') } },
  }
  const saved = await exportMarkdownFile(
    { type: 'doc', attrs: { markdownId: view.imported.source.id }, content: [node] },
    view.imported.source,
  )
  expect(saved).toMatchObject({ ok: true, markdown: '$$\nx\n$$\n\n$$\ny\n$$\n' })
})

it('the source of a formula stays one through cut and paste', async () => {
  ;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}
  const view = await open('A $\\ce{H2O}$ b\n')
  const { dom } = view.editor.view.serializeForClipboard(view.editor.state.doc.slice(3, 13))
  view.editor.commands.setContent('<p></p>')
  view.editor.view.pasteHTML(dom.innerHTML)
  const saved = await exportMarkdownFile(
    { ...view.editor.getJSON(), attrs: { markdownId: view.imported.source.id } },
    view.imported.source,
  )
  expect(saved).toMatchObject({ ok: true, markdown: '$\\ce{H2O}$\n' })
})

it('Markdown code that holds a backslash and a pipe in a table cell saves and opens again', async () => {
  const view = await open('| A |\n| --- |\n| `x` |\n')
  let at = 0
  view.editor.state.doc.descendants((node, pos) => {
    if (node.text === 'x') at = pos + 1
  })
  view.editor.view.dispatch(view.editor.state.tr.insertText('\\|y', at))
  const saved = await view.save()
  expect(saved.markdown).toContain('| <code>x&#92;&#124;y</code> |')
  const again = await open(saved.markdown)
  expect(JSON.stringify(again.editor.getJSON())).toContain('x\\\\|y')
  expect((await again.save()).markdown).toBe(saved.markdown)
})

it('Markdown files preserve table cells and inline formatting after edits', async () => {
  const view = await open('| A | B |\n|---|---|\n| **bold** | [link](https://example.com) |\n')
  expect(view.editor.state.doc.firstChild?.type.name).toBe('docTable')
  view.editor.commands.insertContentAt(4, 'Edited ')
  const saved = await view.save()
  expect(saved.markdown).toContain('Edited A')
  expect(saved.markdown).toContain('**bold**')
  expect(saved.markdown).toContain('[link](https://example.com)')
  expect(saved.tree.content?.[0]?.content).toHaveLength(2)
})

it('Markdown files preserve inert image references without network requests', async () => {
  const fetch = vi.fn(() => {
    throw new Error('Unexpected network')
  })
  vi.stubGlobal('fetch', fetch)
  const view = await open(
    'Before ![remote](https://example.com/pic.png "Remote") after\n\n![local](assets/pic.png)\n',
  )
  expect(view.editor.view.dom.querySelector('img[src^="https:"]')).toBeNull()
  expect(view.editor.view.dom.querySelector('img[src^="assets/"]')).toBeNull()
  expect(view.imported.diagnostics.some((item) => item.code === 'image-not-embedded')).toBe(true)
  const saved = await view.save()
  expect(saved.markdown).toContain('Before ![remote](https://example.com/pic.png "Remote") after')
  expect(saved.markdown).toContain('![local](assets/pic.png)')
  expect(fetch).not.toHaveBeenCalled()
})

it('Markdown files embed data images and export replacement image bytes', async () => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 2, height: 3, close: vi.fn() })),
  )
  const png = 'data:image/png;base64,iVBORw0KGgo='
  const view = await open(`![pixel](${png})`)
  const first = view.editor.state.doc.firstChild!
  expect(first.attrs.imageDataUrl).toBe(png)
  view.editor.view.dispatch(
    view.editor.state.tr.setNodeMarkup(0, undefined, {
      ...first.attrs,
      imageReplace: { mime: 'image/png', base64: 'bmV3' },
      imageDataUrl: 'data:image/png;base64,bmV3',
    }),
  )
  expect((await view.save()).markdown).toContain('![pixel](data:image/png;base64,bmV3)')
})

it('a new alternative text of a Markdown picture is saved, and the file opens again', async () => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 2, height: 3, close: vi.fn() })),
  )
  const png = 'data:image/png;base64,iVBORw0KGgo='
  const view = await open(`![pixel](${png})`)
  const { attrs } = view.editor.state.doc.firstChild!
  expect(altOfNode(view.editor.state.doc.firstChild!)).toEqual({ text: 'pixel' })
  const described = async (alt: object) => {
    view.editor.view.dispatch(view.editor.state.tr.setNodeMarkup(0, undefined, { ...attrs, alt }))
    const { markdown } = await view.save()
    expect((await open(markdown)).imported.ok).toBe(true)
    return markdown.trim()
  }
  expect(await described({ text: 'Diagram of <main>' })).toBe(`![Diagram of &#60;main>](${png})`)
  expect(await described({ text: '', decorative: true })).toBe(`![](${png})`)
})

it('Markdown files retain frontmatter, encoding, BOM and line endings', async () => {
  for (const encoding of ['utf-8', 'utf-16le', 'utf-16be'] as const) {
    const view = await open(
      '---\r\ntitle: "Kept exactly"\r\n---\r\n\r\n# Heading\r\n',
      encoding,
      true,
    )
    expect(view.editor.state.doc.textContent).toBe('Heading')
    view.editor.commands.insertContentAt(1, 'New ')
    const saved = await view.save(),
      decoded = decodeText(saved.bytes)!
    expect(decoded.encoding).toBe(encoding)
    expect(decoded.bom).toBe(true)
    expect(decoded.text).toContain('---\r\ntitle: "Kept exactly"\r\n---\r\n')
    expect(decoded.text).toContain('# New Heading\r\n')
    expect(decoded.text.replace(/\r\n/g, '')).not.toContain('\n')
  }
})

it('Markdown frontmatter round trips without adding a blank line', async () => {
  for (const source of ['---\ntitle: x\n---\n# Title\n', '---\ntitle: x\n---\n\n# Title\n']) {
    const view = await open(source)
    view.editor.commands.insertContentAt(1, 'New ')
    expect((await view.save()).markdown).toBe(source.replace('# Title', '# New Title'))
  }
})

it('Markdown metadata survives edits, moves and undo', async () => {
  const view = await open('First\n\n```js\ncode();\n```\n')
  view.editor.commands.setTextSelection(view.editor.state.doc.firstChild!.nodeSize + 1)
  expect(moveBlocks(view.editor, -1)).toBe(true)
  expect((await view.save()).markdown).toMatch(/^```js/)
  view.editor.commands.undo()
  expect((await view.save()).markdown).toMatch(/^First/)
})

it('Markdown files refuse unsupported content and missing metadata instead of dropping it', async () => {
  const view = await open('# Kept')
  const missing = await exportMarkdownFile({ type: 'doc', content: [] }, view.imported.source)
  expect(missing.ok).toBe(false)
  expect(missing.diagnostics).toEqual(
    expect.arrayContaining([expect.objectContaining({ code: 'missing-metadata' })]),
  )
  view.editor.commands.insertContentAt(view.editor.state.doc.content.size, {
    type: 'docProtected',
    attrs: { blockType: 'chart', label: 'Chart' },
  })
  const unsupported = await exportMarkdownFile(view.editor.getJSON(), view.imported.source)
  expect(unsupported.ok).toBe(false)
  expect(unsupported).not.toHaveProperty('bytes')
  expect(unsupported.diagnostics).toEqual(
    expect.arrayContaining([expect.objectContaining({ code: 'unsupported-node' })]),
  )
})

it('Markdown files report invalid text input without creating editing bytes', async () => {
  const result = await importMarkdownFile(new Uint8Array([0, 255, 254, 0]))
  expect(result.ok).toBe(false)
  expect(result).not.toHaveProperty('docxBytes')
  expect(result.diagnostics).toEqual([expect.objectContaining({ code: 'invalid-encoding' })])
})

it('Markdown ordered starts are visible in the editing numbering definitions', async () => {
  const view = await open('7. Seven\n8. Eight\n')
  const first = view.editor.state.doc.firstChild!
  const definition = view.imported.parsed.numbering.get(String(first.attrs.numId))!
  expect(definition.startOverrides[0] ?? definition.levels[0].start).toBe(7)
})

it('HTML import keeps the ordered start in Word', async () => {
  const html = await importHtml('<ol start="5"><li>Five</li><li>Six</li></ol>')
  if (!html.ok) throw new Error(JSON.stringify(html.diagnostics))
  const id = html.document.content![0].attrs!.numId
  expect(html.parsed.numbering.get(String(id))?.startOverrides[0]).toBe(5)
})

it('HTML import keeps the values of list items in Word', async () => {
  const html = await importHtml(
    '<ol start="5"><li>Five</li><li value="7">Seven<ol><li>a</li><li value="4">d</li></ol></li><li>Eight</li></ol>',
  )
  if (!html.ok) throw new Error(JSON.stringify(html.diagnostics))
  const items = html.document.content!.map(({ attrs }) => ({
    numId: String(attrs!.numId),
    ilvl: Number(attrs!.ilvl),
  }))
  expect(computeListMarkerInfos(items, html.parsed.numbering).map((m) => m?.value)).toEqual([
    5, 7, 1, 4, 8,
  ])
})

it('Markdown lists preserve native item splitting and newly inserted nested lists', async () => {
  const view = await open('7. Seven\n')
  view.editor.commands.setTextSelection(4)
  const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  expect(
    view.editor.view.someProp('handleKeyDown', (handler) => handler(view.editor.view, event)),
  ).toBe(true)
  expect((await view.save()).markdown).toContain('7. Sev\n8. en')
  const append = view.editor.state.doc.content.size
  view.editor.commands.insertContentAt(append, [
    { type: 'docParagraph', content: [{ type: 'text', text: 'New list' }] },
    {
      type: 'docListItem',
      attrs: { kind: 'bullet', ilvl: 0 },
      content: [{ type: 'text', text: 'Parent' }],
    },
    {
      type: 'docListItem',
      attrs: { kind: 'bullet', ilvl: 1 },
      content: [{ type: 'text', text: 'Nested' }],
    },
    {
      type: 'docListItem',
      attrs: { kind: 'bullet', ilvl: 0 },
      content: [{ type: 'text', text: 'Next' }],
    },
  ])
  const saved = await view.save()
  expect(saved.markdown).toMatch(/- Parent\n\s+- Nested\n- Next/)
})

it('Markdown files refuse merged tables, edited image placeholders and foreign source metadata', async () => {
  const table = await open('| A | B |\n|---|---|\n| C | D |\n')
  const json: JSONContent = table.editor.getJSON()
  json.content![0].content![0].content![0].attrs!.colspan = 2
  expect((await exportMarkdownFile(json, table.imported.source)).diagnostics).toContainEqual(
    expect.objectContaining({ code: 'unsupported-table' }),
  )
  const image = await open('- ![Alt](local.png)')
  image.editor.commands.insertContentAt(2, 'changed')
  expect(
    (await exportMarkdownFile(image.editor.getJSON(), image.imported.source)).diagnostics,
  ).toContainEqual(expect.objectContaining({ code: 'edited-image-placeholder' }))
  expect((await exportMarkdownFile(table.editor.getJSON(), image.imported.source)).ok).toBe(false)
})

it('a cell picture shows its alt text or the word Image, never its data: URL, and saves unchanged', async () => {
  setModuleLang('en')
  const dot = 'data:image/png;base64,iVBORw0KGgo='
  const text = `| ![](${dot}) | ![Logo](${dot}) |\n| --- | --- |\n| a | b |\n`
  const view = await open(text)
  const shown = view.editor.state.doc.textContent
  expect(shown).toContain('[Image]')
  expect(shown).toContain('[Logo]')
  expect(shown).not.toContain('data:')
  // the picture stays in the file as it was
  const saved = await view.save()
  expect(saved.markdown).toContain(`![](${dot})`)
  expect(saved.markdown).toContain(`![Logo](${dot})`)
})

it('Markdown raw HTML is diagnosed while code containing HTML stays editable', async () => {
  const unsupported = await importMarkdownFile(
    encodeText('<video src="private.mp4">Caption</video>', 'utf-8', false),
  )
  expect(unsupported.ok).toBe(false)
  expect(unsupported.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'unsupported-html' }),
  )
  const view = await open(
    '```html\n<video src="private.mp4">Caption</video>\n```\n\n`<span>code</span>`\n',
  )
  expect((await view.save()).markdown).toContain('<video src="private.mp4">Caption</video>')
})

it('a save changes nothing but what was edited, through undo, moves, copies and paste', async () => {
  const file =
    '__One__ [r]\n* a\n* b\n    + c\n\n\n\n***\nTwo\n===\n| x | y\n|:-:|--:\n| _1_ | 2\n\n```js  \nz()\n```\n\n[r]: https://r.example'
  const view = await open(file)
  const { editor } = view
  const saved = async () => (await view.save()).markdown
  const at = (text: string) => {
    let found = -1
    editor.state.doc.descendants((node, pos) => {
      const index = node.text?.indexOf(text) ?? -1
      if (found < 0 && index >= 0) found = pos + index
    })
    return found
  }
  expect(await saved()).toBe(file)
  editor.view.dispatch(editor.state.tr.insertText('!', at('2')))
  expect((await saved()).replace(/ +\|/g, ' |')).toBe(file.replace('| _1_ | 2', '| *1* | !2 |'))
  editor.commands.undo()
  expect(await saved()).toBe(file)
  // split and joined again
  editor.commands.setTextSelection(at('wo'))
  editor.commands.splitBlock()
  expect(await saved()).toContain('***\n# T\n\n')
  editor.commands.joinBackward()
  expect(await saved()).toBe(file)
  // moved down, and back
  editor.commands.setTextSelection(at('One'))
  expect(moveBlocks(editor, 1)).toBe(true)
  expect(moveBlocks(editor, -1)).toBe(true)
  expect(await saved()).toBe(file)
  // copied, and pasted at the end
  const code = editor.state.doc.childCount - 1
  let start = 0
  for (let i = 0; i < code; i++) start += editor.state.doc.child(i).nodeSize
  const copy = editor.state.doc.child(code)
  editor.view.dispatch(editor.state.tr.insert(start, copy))
  expect(await saved()).toBe(file.replace('```js', '```js  \nz()\n```\n\n```js'))
  editor.view.dispatch(editor.state.tr.delete(start, start + copy.nodeSize))
  const { dom } = editor.view.serializeForClipboard(editor.state.doc.slice(0, at('a')))
  expect(dom.innerHTML).not.toMatch(/__|r\.example"? ?raw/)
  editor.commands.setTextSelection(at('a'))
  editor.view.pasteHTML('<p>one <b>bold</b></p>', new Event('paste') as ClipboardEvent)
  expect(await saved()).toBe(file.replace('* a', '* one **bold**a'))
})

it('the source of a Markdown file is not in its document', async () => {
  const view = await open('__bold__ text\n\n[unused]: https://secret.example\n')
  expect(JSON.stringify(view.editor.getJSON())).not.toMatch(/__bold__|secret/)
  expect(view.editor.getHTML()).not.toMatch(/__bold__|secret/)
  expect(JSON.stringify(view.imported.parsed.blocks)).not.toMatch(/__bold__|secret/)
  view.editor.commands.insertContentAt(1, 'X')
  expect((await view.save()).markdown).toBe('**Xbold** text\n\n[unused]: https://secret.example\n')
})

it('a list may start at 0, and lettered lists are written with numbers', async () => {
  const view = await open('0. zero\n1. one\n')
  const first = view.editor.state.doc.firstChild!
  const definition = view.imported.parsed.numbering.get(String(first.attrs.numId))!
  expect(definition.startOverrides[0]).toBe(0)
  view.editor.commands.insertContentAt(1, 'X')
  expect((await view.save()).markdown).toBe('0. Xzero\n1. one\n')
  const html = await importHtml('<p>Do:</p><ol type="a"><li>one</li><li>two</li></ol>')
  expect(html.ok && html.document.content!.map((node) => node.type)).toEqual([
    'docParagraph',
    'docListItem',
    'docListItem',
  ])
})

it('Markdown files keep the space between list items and reject unsafe links', async () => {
  const view = await open('- First\n\n- Second\n')
  expect(view.imported.diagnostics).toEqual([])
  view.editor.commands.insertContentAt(1, 'X')
  expect((await view.save()).markdown).toBe('- XFirst\n\n- Second\n')
  const link = await importMarkdownFile(
    encodeText('[unsafe](javascript:alert%281%29)', 'utf-8', false),
  )
  expect(link.ok).toBe(false)
  expect(link.diagnostics).toContainEqual(expect.objectContaining({ code: 'unsafe-link' }))
})

it('Markdown files preserve list toggles and diagnose unsupported structure edits', async () => {
  const view = await open('- First\n- Second\n')
  const first = view.editor.state.doc.firstChild!
  view.editor.view.dispatch(
    view.editor.state.tr.setNodeMarkup(0, undefined, { ...first.attrs, kind: 'ordered' }),
  )
  expect((await view.save()).markdown).toContain('1. First')
  view.editor.view.dispatch(
    view.editor.state.tr.setNodeMarkup(0, view.editor.schema.nodes.docParagraph, first.attrs),
  )
  expect((await view.save()).markdown).toMatch(/^First\n\n- Second/)
  view.editor.view.dispatch(
    view.editor.state.tr.setNodeMarkup(0, view.editor.schema.nodes.docListItem, {
      ...first.attrs,
      ilvl: 2,
    }),
  )
  const depth = await exportMarkdownFile(view.editor.getJSON(), view.imported.source)
  expect(depth.ok).toBe(false)
  expect(depth.diagnostics).toContainEqual(expect.objectContaining({ code: 'changed-list-depth' }))
  const code = await open('```js\ncode\n```')
  code.editor.view.dispatch(
    code.editor.state.tr.setNodeMarkup(0, code.editor.schema.nodes.docHeading, {
      ...code.editor.state.doc.firstChild!.attrs,
      level: 2,
    }),
  )
  expect(
    (await exportMarkdownFile(code.editor.getJSON(), code.imported.source)).diagnostics,
  ).toContainEqual(expect.objectContaining({ code: 'changed-block-kind' }))
})

it('Markdown import maps quotes, code blocks and inline code to Word styles', async () => {
  const imported = await importMarkdownFile(
    encodeText('> Quoted\n\n```js\nlet a = 1\n```\n\nSay `hi` now\n', 'utf-8', false),
  )
  if (!imported.ok) throw new Error('Import failed')
  const blocks = imported.document.content!
  expect(blocks[0].attrs).toMatchObject({ styleId: 'Quote', align: 'left', borders: 'l' })
  expect(blocks[1].attrs).toMatchObject({ styleId: 'HTMLPreformatted' })
  const code = blocks[2].content!.find((node) => node.text === 'hi')!
  expect(code.marks).toContainEqual({
    type: 'docTextStyle',
    attrs: expect.objectContaining({ styleId: 'HTMLCode', font: 'Consolas' }),
  })
  // the saved Word package uses Word's own styles, defined by the blank template
  const parsed = imported.parsed
  expect(parsed.blocks[0].styleId).toBe('Quote')
  expect(parsed.blocks[1].styleId).toBe('HTMLPreformatted')
  expect(parsed.blocks[2].runs?.find((run) => run.text === 'hi')?.styleId).toBe('HTMLCode')
  for (const id of ['Quote', 'HTMLPreformatted', 'HTMLCode'])
    expect(parsed.styles.has(id)).toBe(true)
  // HTML opens through the same import
  const html = await importHtml(
    '<h3>Head</h3><blockquote><p>Q</p></blockquote><pre><code>x = 1</code></pre><p><code>c</code></p>',
  )
  if (!html.ok) throw new Error('HTML import failed')
  expect(html.parsed.blocks.slice(0, 4).map((block) => block.styleId)).toEqual([
    'Heading3',
    'Quote',
    'HTMLPreformatted',
    undefined,
  ])
  expect(html.parsed.blocks[3].runs?.[0].styleId).toBe('HTMLCode')
})

it('Markdown export maps Word styles to quotes, fences, inline code and emphasis', async () => {
  const p = (styleId: string | null, text: string, marks?: JSONContent['marks']) => ({
    type: 'docParagraph',
    attrs: { styleId },
    content: [{ type: 'text', text, ...(marks ? { marks } : {}) }],
  })
  const char = (styleId: string) => [{ type: 'docTextStyle', attrs: { styleId } }]
  const document: JSONContent = {
    type: 'doc',
    content: [
      p('Quote', 'First quoted'),
      p('IntenseQuote', 'Second quoted'),
      p(null, 'Between'),
      p('HTMLPreformatted', 'line 1'),
      p('HTMLPreformatted', 'line 2'),
      {
        type: 'docParagraph',
        content: [
          { type: 'text', text: 'code', marks: char('HTMLCode') },
          { type: 'text', text: ' ' },
          { type: 'text', text: 'em', marks: char('Emphasis') },
          { type: 'text', text: ' ' },
          { type: 'text', text: 'strong', marks: char('Strong') },
          { type: 'text', text: ' ' },
          { type: 'text', text: 'zitat', marks: char('Zitat') },
        ],
      },
      p('Zitat', 'Localized quote'),
      p('Src', 'if x:'),
      p('Src', '    y()'),
      // Markdown has six levels
      { ...p(null, 'Appendix A Tables'), type: 'docHeading', attrs: { level: 9 } },
      // a grey box is a remark
      {
        type: 'docParagraph',
        attrs: { shadingFill: 'F2F2F2', borders: 'tblr' },
        content: [
          { type: 'text', text: 'Read', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' it' },
        ],
      },
    ],
  }
  const styles = new Map([
    ['Zitat', { styleId: 'Zitat', name: 'Quote', type: 'paragraph' as const }],
    ['Src', { styleId: 'Src', name: 'Source Code', type: 'paragraph' as const }],
  ])
  const source = {
    id: 'save-as',
    frontmatter: '',
    encoding: 'utf-8' as const,
    bom: false,
    newline: '\n' as const,
    warnings: [],
  }
  const result = await exportMarkdownFile(document, source, { lossy: true, styles })
  if (!result.ok) throw new Error('Export failed')
  expect(result.markdown).toBe(
    '> First quoted\n>\n> Second quoted\n\nBetween\n\n```\nline 1\nline 2\n```\n\n' +
      '`code` *em* **strong** zitat\n\n> Localized quote\n\n```\nif x:\n    y()\n```\n\n' +
      '###### Appendix A Tables\n\n**Read** it\n',
  )
})

it('Save As Markdown leaves out hidden text and says so; a Markdown file with it is not saved over', async () => {
  const hidden = [{ type: 'docTextStyle', attrs: { vanish: true } }]
  const document = {
    type: 'doc',
    attrs: { markdownId: 'hidden' },
    content: [
      {
        type: 'docParagraph',
        attrs: { styleId: 'HTMLPreformatted' },
        content: [
          { type: 'text', text: 'code' },
          { type: 'text', text: ' SECRETCODE', marks: hidden },
        ],
      },
      {
        type: 'docParagraph',
        content: [
          { type: 'text', text: 'Shown' },
          { type: 'text', text: ' SECRET', marks: hidden },
        ],
      },
    ],
  }
  const source = {
    id: 'hidden',
    frontmatter: '',
    encoding: 'utf-8' as const,
    bom: false,
    newline: '\n' as const,
    warnings: [],
  }
  const result = await exportMarkdownFile(document, source, { lossy: true })
  if (!result.ok) throw new Error('Export failed')
  expect(result.markdown).toBe('```\ncode\n```\n\nShown\n')
  expect(result.diagnostics).toContainEqual({
    code: 'unsupported-mark',
    path: 'doc',
    severity: 'warning',
  })
  expect((await exportMarkdownFile(document, source)).ok).toBe(false)
})
