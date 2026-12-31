// SPDX-License-Identifier: Apache-2.0
// A document in the editor and every export of it as text, for the tests of what an export writes.
import { afterEach, vi } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { Editor, type JSONContent } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import { blocksToHtml } from '@gladoffice/docs-core/ai/protocol'
import type { PmNode } from '@gladoffice/docs-core/editor/convert'
import { equationsOf, formulaLatex, inlineMathLatex } from '@gladoffice/docs-core/editor/equation'
import { editorExtensions, TABLE_TRAILING_SKIP } from '@gladoffice/docs-core/editor/extensions'
import { exportContent, notesInHtml } from '@gladoffice/docs-core/export-content'
import { exportFile, type FileActionContext } from '../src/renderer/file-actions'
import { encodeDocsAs } from '../src/web/save-encode'

export interface Notes {
  footnotes: { id: string; text: string }[]
  endnotes: { id: string; text: string }[]
}

// jsdom computes no style of a MathML element
const computed = window.getComputedStyle.bind(window)
window.getComputedStyle = (el, pseudo) => computed('style' in el ? el : document.body, pseudo)

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
  document.head.querySelectorAll('style').forEach((style) => style.remove())
})

export async function opened(content: JSONContent, notes?: Notes, parsed?: object) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  editors.push(editor)
  editor.chain().setMeta(TABLE_TRAILING_SKIP, true).setContent(content).run()
  const { footnotes = [], endnotes = [] } = notes ?? {}
  const ctx = {
    editor,
    doc: {
      parsed: parsed ?? (await parseDocx(await buildBlankDocx())),
      filePath: null,
      fileName: 'a.docx',
      hash: '',
    },
    footnotes,
    endnotes,
    host: { exportFile: vi.fn(async () => true) },
    setStatus: vi.fn(),
  } as unknown as FileActionContext
  return { editor, ctx, notes: { footnote: footnotes, endnote: endnotes } }
}

const bodyOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body

/** File > Export > HTML, and its body as an EPUB's chapters. */
export async function exported(ctx: FileActionContext) {
  const page = bodyOf(new TextDecoder().decode((await exportFile(ctx, 'html'))!.bytes))
  const zip = unzipSync((await exportFile(ctx, 'epub'))!.bytes)
  const chapters = Object.keys(zip).filter((name) => /chapter-\d+\.xhtml$/.test(name))
  chapters.sort((a, b) => parseInt(a.split('-')[1]!) - parseInt(b.split('-')[1]!))
  const book = document.createElement('div')
  for (const name of chapters) book.append(...bodyOf(strFromU8(zip[name]!)).childNodes)
  return { page, book }
}

export const letters = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, '')

/** a letter no document has, for an equation the look draws as MathML */
export const EQUATION = '\u{A4D0}'

/** the words of an exported page: a drawing's and a phonetic guide's are the look's */
export function lettersOf(root: Element): string {
  root.querySelectorAll('math').forEach((el) => el.replaceWith(EQUATION))
  root.querySelectorAll('svg, rt, script, style').forEach((el) => el.remove())
  return letters(root.textContent!)
}

/** the words the walk chose; an equation is its LaTeX, or its parts */
export function walkWords(node: JSONContent): string {
  const { type, text, attrs = {}, content = [] } = node
  if (type === 'docInlineMath') return inlineMathLatex(attrs) ?? String(attrs.text)
  if (attrs.formulaDisplay)
    return equationsOf(attrs.formulaDisplay)
      .map((each) => formulaLatex(each) ?? each.tokens!.join(''))
      .join('')
  return (
    String(text ?? (type === 'docNoteRef' ? attrs.label : '')) + content.map(walkWords).join('')
  )
}

/** the walk with each equation the page draws as MathML in one letter */
const drawnEquations = (node: JSONContent): JSONContent => {
  const { type, attrs, content } = node
  const equations = attrs?.formulaDisplay ? equationsOf(attrs.formulaDisplay).length : 1
  if ((type === 'docInlineMath' && attrs!.omml) || attrs?.formulaDisplay?.mathml)
    return { type: 'text', text: EQUATION.repeat(equations) }
  return content ? { ...node, content: content.map(drawnEquations) } : node
}

/** The letters of every export, beside those of the walk (`expected`). */
export async function everyExport(
  { editor, ctx, notes }: Awaited<ReturnType<typeof opened>>,
  blocks?: Parameters<typeof exportContent>[2],
) {
  const source = editor.getJSON()
  const walk = exportContent(source, notes, blocks)
  const listed = walk.notes.map((note) => note.label + note.text).join('')
  const plain = letters(walkWords(walk.document) + listed)
  const look = letters(walkWords(drawnEquations(walk.document)) + listed)

  const { page, book } = await exported(ctx)
  const saved = async (target: 'txt' | 'html' | 'md') => {
    const input = { title: 'T', document: () => source, notes: () => notes }
    return new TextDecoder().decode((await encodeDocsAs(target, input as never)).bytes)
  }
  const none = { inlineImage: () => '', block: (node: PmNode) => walkWords(node) }
  const cli = notesInHtml(blocksToHtml(walk.document.content as PmNode[], none), walk.notes)
  const web = bodyOf(await saved('html'))
  web.querySelectorAll('annotation').forEach((el) => el.remove())
  return {
    walk,
    page,
    exports: {
      'File > Export > HTML': [lettersOf(page), look],
      'File > Export > EPUB': [lettersOf(book), look],
      'Plain text': [letters(await saved('txt')), plain],
      'Web Page': [lettersOf(web), look],
      CLI: [lettersOf(bodyOf(cli)), plain],
    } as Record<string, [written: string, expected: string]>,
    markdown: await saved('md'),
  }
}
