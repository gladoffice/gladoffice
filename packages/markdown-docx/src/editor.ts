// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from index.ts, so the Markdown parse worker
// (markup-worker.ts) loads the editor without the Word exporter.
import type { Editor as TiptapEditor, JSONContent, MarkdownToken } from '@tiptap/core'
import type { marked } from 'marked'
import { holdsEscapedPipe, matchHtmlCode, writtenHtmlCode } from './html-code'
import { writeAddresses } from './markdown-address'
import {
  decodeAttr,
  decodeReferences,
  escapeLineStarts,
  writtenAddress,
  writtenAlt,
  writtenTitle,
} from './markdown-escape'
import {
  blockMathStart,
  containsMathSyntax,
  matchBlockMath,
  matchInlineMath,
  strictInlineMathStart,
} from './math-syntax'

type MarkWriter = (type: string, mark?: { attrs?: JSONContent['attrs'] }, mode?: string) => string

/**
 * Markdown ↔ HTML ↔ Word through a headless Tiptap editor: StarterKit, GFM tables and
 * task lists, inline images and `$…$` / `$$…$$` math, with @tiptap/markdown as the
 * parser and serializer. Needs a DOM: a browser, or jsdom set up by the caller; parsing
 * Markdown into JSON needs none, so it also runs in a worker.
 */
async function modules() {
  const [core, starter, table, list, image, math, markdown, { Lexer, Marked }] = await Promise.all([
    import('@tiptap/core'),
    import('@tiptap/starter-kit'),
    import('@tiptap/extension-table'),
    import('@tiptap/extension-list'),
    import('@tiptap/extension-image'),
    import('@tiptap/extension-mathematics'),
    import('@tiptap/markdown'),
    import('marked'),
  ])
  const extensions = [
    starter.StarterKit.configure({ underline: false, orderedList: false }),
    // lists as marked reads them: upstream's readers split a wrapped task and indent code more
    list.OrderedList.extend({ markdownTokenizer: null as never }),
    table.TableKit.configure({ table: false }),
    table.Table.extend({
      renderMarkdown: (node, helpers) =>
        table.renderTableToMarkdown(forTableRows(node), {
          ...helpers,
          renderChildren: (nodes, separator) =>
            escapePipes(helpers.renderChildren(nodes, separator)),
        }),
    }),
    list.TaskList.extend({ markdownTokenizer: null as never }),
    list.TaskItem.configure({ nested: true }),
    image.Image.extend({
      parseMarkdown: (token, helpers) =>
        helpers.createNode('image', {
          src: decodeAttr(token.href),
          title: decodeAttr(token.title),
          alt: decodeAttr(token.text),
        }),
      renderMarkdown: ({ attrs }) => {
        const picture = `![${writtenAlt(attrs?.alt ?? '')}]${target(attrs?.src, attrs?.title)}`
        return attrs?.link ? `[${picture}]${target(attrs.link.href, attrs.link.title)}` : picture
      },
    }).configure({ inline: true, allowBase64: true }),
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
    core.Extension.create({
      name: 'htmlCode',
      markdownTokenizer: {
        name: 'htmlCode',
        level: 'inline',
        start: '<code>',
        tokenize: (src: string) => {
          const match = matchHtmlCode(src)
          return match && { type: 'codespan', raw: match.raw, text: decodeReferences(match.code) }
        },
      },
    }),
    markdown.Markdown.extend({
      onBeforeCreate(event) {
        // upstream reads the first content in here, before the manager is patched below
        const { options } = this.editor
        const { content, contentType } = options
        options.contentType = undefined
        this.parent?.(event)
        options.contentType = contentType
        // text is escaped inside the manager, before any node handler sees it
        const manager = this.editor.markdown as unknown as {
          escapeMarkdownSyntax(text: string): string
          encodeTextForMarkdown(text: string, node: JSONContent, parent?: JSONContent): string
          renderNodesWithMarkBoundaries(nodes: JSONContent[], ...rest: unknown[]): string
          parseInlineTokens(tokens: MarkdownToken[]): JSONContent[]
          applyMarkToContent(type: string, content: JSONContent[], attrs?: object): JSONContent[]
          renderNodeToMarkdown(node: JSONContent, parent?: JSONContent, ...rest: unknown[]): string
          parseToken(token: MarkdownToken, ...rest: unknown[]): JSONContent
          parseListToken(token: MarkdownToken): JSONContent[]
          parseTokenWithHandlers(token: MarkdownToken): JSONContent
          getMarkOpening: MarkWriter
          getMarkClosing: MarkWriter
        }
        // the manager decodes four references and only in 'text' tokens; as 'escape' ones,
        // which it takes as they are, the text is decoded once
        const parseInline = manager.parseInlineTokens.bind(manager)
        manager.parseInlineTokens = (tokens) =>
          parseInline(
            tokens.map((token) =>
              token.type === 'text' || token.type === 'checkbox'
                ? { ...token, type: 'escape', text: decodeReferences(token.text ?? token.raw!) }
                : token.type === 'link'
                  ? { ...token, href: decodeAttr(token.href), title: decodeAttr(token.title) }
                  : token,
            ),
          )
        // upstream marks text only: a picture would lose the link around it
        const applyMark = manager.applyMarkToContent.bind(manager)
        manager.applyMarkToContent = (type, content, attrs) =>
          applyMark(type, content, attrs).map((node) =>
            type === 'link' && node.type === 'image' ? { ...node, marks: [{ type, attrs }] } : node,
          )
        // upstream drops a fence with a space before it
        const parseToken = manager.parseToken.bind(manager)
        manager.parseToken = (token, ...rest) =>
          parseToken(token.type === 'code' ? { ...token, raw: '```' } : token, ...rest)
        // tasks go into lists of their own, by the box before their text: marked knows no empty one
        manager.parseListToken = ({ ordered, start, ...token }) => {
          for (const { tokens = [] } of token.items ?? [])
            if (tokens[0]?.type === 'checkbox') tokens[1]?.tokens?.unshift(tokens.shift()!)
          // upstream's numbered list leaves the marks of a tight item's text as they are written
          const list = manager.parseTokenWithHandlers(token)
          if (ordered) return [{ ...list, type: 'orderedList', attrs: { start } }]
          const lists: JSONContent[] = []
          for (const item of list.content ?? []) {
            const [first, ...rest] = item.content?.[0]?.content ?? []
            const box = /^\[([ x])\](?: |$)/i.exec(first?.text ?? '')
            const type = box ? 'taskList' : 'bulletList'
            if (lists.at(-1)?.type !== type) lists.push({ type, content: [] })
            if (box) {
              const text = first!.text!.slice(box[0].length)
              item.content![0]!.content = text ? [{ ...first, text }, ...rest] : rest
              Object.assign(item, { type: 'taskItem', attrs: { checked: box[1] !== ' ' } })
            }
            lists.at(-1)!.content!.push(item)
          }
          return lists
        }
        // a link is written in two halves, each from the mark
        for (const half of ['getMarkOpening', 'getMarkClosing'] as const) {
          const write = manager[half].bind(manager)
          manager[half] = (type, mark, mode) => {
            const { href, title, open, close } = mark?.attrs ?? {}
            if (type === 'code' && open) return half === 'getMarkOpening' ? open : close
            if (type !== 'link' || !href) return write(type, mark, mode)
            const attrs = { href: writtenAddress(href), title: title && writtenTitle(title) }
            return write(type, { ...mark, attrs }, mode)
          }
        }
        const renderNode = manager.renderNodeToMarkdown.bind(manager)
        manager.renderNodeToMarkdown = (node, parent, ...rest) => {
          const written = renderNode(node, parent, ...rest)
          const first = node.content?.[0]
          if (/^(?:list|task)Item$/.test(node.type ?? '') && first?.type === 'paragraph')
            return indentLines(written, manager.renderNodeToMarkdown(first, node))
          // a table cell holds no blocks
          return node.type === 'paragraph' && !/^table/.test(parent?.type ?? '')
            ? escapeLineStarts(written)
            : written
        }
        const escape = manager.escapeMarkdownSyntax.bind(manager)
        const render = manager.renderNodesWithMarkBoundaries.bind(manager)
        // a formula split by marks ($**a**$) shows only in the text of the nodes together;
        // another inline node stands in as a letter ($![…](…)$ reads as a formula too), and
        // a hard break as a newline, which no formula crosses
        let escapeAll = false
        const textOf = (node: JSONContent) =>
          node.type === 'text' ? escape(node.text ?? '') : node.type === 'hardBreak' ? '\n' : 'x'
        // the nodes with more text right after them, not their closing marks or white space
        const followed = new WeakSet<JSONContent>()
        const encode = manager.encodeTextForMarkdown.bind(manager)
        const reader = new Lexer().options.tokenizer!
        manager.encodeTextForMarkdown = (text, node, parent) => {
          const marks = node.marks ?? []
          return parent?.type === 'codeBlock' || marks.some((m) => /^(?:code|link)$/.test(m.type))
            ? encode(text, node, parent)
            : writeAddresses(text, reader, (part) => encode(part, node, parent), {
                marked: marks.length > 0,
                followed: followed.has(node),
              })
        }
        manager.renderNodesWithMarkBoundaries = (content, ...rest) => {
          const nodes = content.flatMap((node, i) => {
            // a closing $ right before another $ or a digit closes nothing
            const after = content[i + 1]
            const apart =
              node.type === 'inlineMath' &&
              (after?.type === 'inlineMath' || /^\d/.test(after?.text ?? ''))
            return apart ? [node, { type: 'text', text: ' ' }] : [withCodeFence(withOwnLink(node))]
          })
          nodes.forEach((node, i) => {
            const after = nodes[i + 1]
            if (!after || after.type === 'hardBreak' || /^\s/.test(after.text ?? '')) return
            if (after.type !== 'text' || (after.marks?.length ?? 0) > (node.marks?.length ?? 0))
              followed.add(node)
          })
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
        if (contentType === 'markdown' && typeof content === 'string') {
          const read = this.editor.markdown!.parse(content)
          if (read.content?.length) options.content = read
        }
      },
      // its own marked: the shared one would keep the tokenizers of every editor made
    }).configure({ marked: new Marked() as unknown as typeof marked }),
  ]
  return { Editor: core.Editor, extensions }
}

/** a cell's Markdown with each bare `|` escaped, in formulas and code too: any other ends the cell */
const escapePipes = (markdown: string) =>
  markdown.replace(/(\\*)\|/g, (pipe, slashes: string) =>
    slashes.length % 2 ? pipe : `${slashes}\\|`,
  )

/** an item with the later lines of its first paragraph under its text: upstream indents only the blocks after it */
const indentLines = (item: string, paragraph: string) =>
  item.replace(paragraph, () => paragraph.split('\n').join('\n'.padEnd(item.indexOf(' ') + 2)))

/** the address and title after a link's or picture's brackets */
const target = (address?: string, title?: string) =>
  `(${writtenAddress(address ?? '')}${title ? ` "${writtenTitle(title)}"` : ''})`

/** a linked picture with its link among its attributes: upstream writes the marks of text only */
function withOwnLink(node: JSONContent): JSONContent {
  const link = node.type === 'image' && node.marks?.find((mark) => mark.type === 'link')
  return link ? { ...node, marks: [], attrs: { ...node.attrs, link: link.attrs } } : node
}

const isCode = (mark: { type: string }) => mark.type === 'code'

/** the node with its code between `open` and `close` instead of single backquotes */
const codeBetween = (node: JSONContent, open: string, close: string): JSONContent => ({
  ...node,
  marks: node.marks?.map((mark) => (isCode(mark) ? { ...mark, attrs: { open, close } } : mark)),
})

/** code that holds backquotes between a longer run of them than any inside */
function withCodeFence(node: JSONContent): JSONContent {
  const runs = node.marks?.some(isCode) ? (node.text?.match(/`+/g) ?? []) : []
  if (!runs.length) return node
  const fence = '`'.repeat(Math.max(...runs.map((run) => run.length)) + 1)
  // a reader takes the space at both ends off again
  const space = /^`|`$/.test(node.text!) ? ' ' : ''
  return codeBetween(node, fence + space, space + fence)
}

/**
 * A table without the `\|` its row's reader takes for a plain `|`: a formula's is written
 * `\Vert`, and code with one as `<code>` HTML (html-code.ts).
 */
function forTableRows(node: JSONContent): JSONContent {
  if (node.type === 'text' && node.marks?.some(isCode) && holdsEscapedPipe(node.text ?? ''))
    return codeBetween({ ...node, text: writtenHtmlCode(node.text!) }, '<code>', '</code>')
  if (node.type === 'inlineMath') {
    const latex = String(node.attrs?.latex ?? '').replace(
      /(\\*)\|(?=([A-Za-z])?)/g,
      (pipe, slashes: string, letter?: string) =>
        slashes.length % 2 ? `${slashes.slice(1)}\\Vert${letter ? ' ' : ''}` : pipe,
    )
    return { ...node, attrs: { ...node.attrs, latex } }
  }
  return node.content ? { ...node, content: node.content.map(forTableRows) } : node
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
