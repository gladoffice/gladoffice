// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from index.ts, so the Markdown parse worker
// (markup-worker.ts) loads the editor without the Word exporter.
import type { Editor as TiptapEditor, JSONContent } from '@tiptap/core'
import {
  blockMathStart,
  containsMathSyntax,
  matchBlockMath,
  matchInlineMath,
  strictInlineMathStart,
} from './math-syntax'

/**
 * Markdown ↔ HTML ↔ Word through a headless Tiptap editor: StarterKit, GFM tables and
 * task lists, inline images and `$…$` / `$$…$$` math, with @tiptap/markdown as the
 * parser and serializer. Needs a DOM: a browser, or jsdom set up by the caller; parsing
 * Markdown into JSON needs none, so it also runs in a worker.
 */
async function modules() {
  const [core, starter, table, list, image, math, markdown] = await Promise.all([
    import('@tiptap/core'),
    import('@tiptap/starter-kit'),
    import('@tiptap/extension-table'),
    import('@tiptap/extension-list'),
    import('@tiptap/extension-image'),
    import('@tiptap/extension-mathematics'),
    import('@tiptap/markdown'),
  ])
  const extensions = [
    starter.StarterKit.configure({ link: { openOnClick: false }, underline: false }),
    table.TableKit.configure({ table: false }),
    table.Table.extend({
      renderMarkdown: (node, helpers) =>
        table.renderTableToMarkdown(withTableMath(node), {
          ...helpers,
          renderChildren: (nodes, separator) =>
            escapePipes(helpers.renderChildren(nodes, separator)),
        }),
    }),
    list.TaskList,
    list.TaskItem.configure({ nested: true }),
    image.Image.configure({ inline: true, allowBase64: true }),
    math.BlockMath.extend({
      markdownTokenizer: {
        name: 'blockMath',
        level: 'block',
        start: blockMathStart,
        tokenize: (src: string) => mathToken('blockMath', matchBlockMath(src)),
      },
    }),
    // upstream's `$…$` rule takes "$5 and $10" as a formula and drops the dollars
    math.InlineMath.extend({
      markdownTokenizer: {
        name: 'inlineMath',
        level: 'inline',
        start: strictInlineMathStart,
        tokenize: (src: string) => mathToken('inlineMath', matchInlineMath(src)),
      },
    }),
    markdown.Markdown.extend({
      onBeforeCreate(event) {
        this.parent?.(event)
        // text is escaped inside the manager, before any node handler sees it
        const manager = this.editor.markdown as unknown as {
          escapeMarkdownSyntax(text: string): string
          renderNodesWithMarkBoundaries(nodes: JSONContent[], ...rest: unknown[]): string
        }
        const escape = manager.escapeMarkdownSyntax.bind(manager)
        const render = manager.renderNodesWithMarkBoundaries.bind(manager)
        // a formula split by marks ($**a**$) shows only in the text of the nodes together;
        // another inline node stands in as a letter ($![…](…)$ reads as a formula too), and
        // a hard break as a newline, which no formula crosses
        let escapeAll = false
        const textOf = (node: JSONContent) =>
          node.type === 'text' ? escape(node.text ?? '') : node.type === 'hardBreak' ? '\n' : 'x'
        manager.renderNodesWithMarkBoundaries = (nodes, ...rest) => {
          const outer = escapeAll
          escapeAll = containsMathSyntax(nodes.map(textOf).join(''))
          try {
            return render(nodes, ...rest)
          } finally {
            escapeAll = outer
          }
        }
        manager.escapeMarkdownSyntax = (text) => {
          const escaped = escape(text)
          return escapeAll || containsMathSyntax(escaped)
            ? escaped.replace(/\$/g, () => '\\$')
            : escaped
        }
      },
    }),
  ]
  return { Editor: core.Editor, extensions }
}

/** a cell's Markdown with each bare `|` escaped, in formulas and code too: any other ends the cell */
const escapePipes = (markdown: string) =>
  markdown.replace(/(\\*)\|/g, (pipe, slashes: string) =>
    slashes.length % 2 ? pipe : `${slashes}\\|`,
  )

/** a table with the formulas' `\|` written `\Vert`: the row's reader takes `\|` for a plain `|` */
function withTableMath(node: JSONContent): JSONContent {
  if (node.type === 'inlineMath') {
    const latex = String(node.attrs?.latex ?? '').replace(
      /(\\*)\|(?=([A-Za-z])?)/g,
      (pipe, slashes: string, letter?: string) =>
        slashes.length % 2 ? `${slashes.slice(1)}\\Vert${letter ? ' ' : ''}` : pipe,
    )
    return { ...node, attrs: { ...node.attrs, latex } }
  }
  return node.content ? { ...node, content: node.content.map(withTableMath) } : node
}

function mathToken(type: string, match: { raw: string; latex: string } | undefined) {
  return match && { type, raw: match.raw, latex: match.latex }
}

export async function withEditor<T>(
  content: string | JSONContent,
  contentType: 'markdown' | 'html',
  fn: (editor: TiptapEditor) => Promise<T> | T,
): Promise<T> {
  const mods = await modules()
  // Parsing and serialization need the schema and state, never an image-loading view.
  const editor = new mods.Editor({
    // tiptap's stylesheet ships as apps/docs/src/renderer/tiptap.css (Trusted Types)
    injectCSS: false,
    element: null,
    extensions: mods.extensions,
    content,
    contentType,
  })
  try {
    return await fn(editor)
  } finally {
    editor.destroy()
  }
}

/** Shared Markdown syntax tree for browser editors that preserve format metadata. */
export function parseMarkdown(markdown: string): Promise<JSONContent> {
  return withEditor(markdown, 'markdown', (editor) => editor.getJSON())
}
