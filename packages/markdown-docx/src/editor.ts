// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from index.ts, so the Markdown parse worker
// (markup-worker.ts) loads the editor without the Word exporter.
import type { Editor as TiptapEditor, Extensions, JSONContent, MarkdownToken } from '@tiptap/core'
import type { marked } from 'marked'
import { footnoteReader, NOTE_MARK } from './footnotes'
import { holdsEscapedPipe, matchHtmlCode, writtenHtmlCode } from './html-code'
import { escapeLineStarts, writtenAddress } from './line-starts'
import { writeAddresses } from './markdown-address'
import { keepSource, withSource, writeBlocks, writeProven, type SourceBlock } from './source-blocks'
import { decodeAttr, decodeReferences, writtenAlt, writtenTitle } from './markdown-escape'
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
 * Markdown into JSON needs none, so it also runs in a worker. Footnotes are read for Word only:
 * elsewhere they stay the text they are.
 */
export async function modules(footnotes: boolean) {
  const [core, starter, code, table, list, image, math, markdown, { Lexer, Marked, Tokenizer }] =
    await Promise.all([
      import('@tiptap/core'),
      import('@tiptap/starter-kit'),
      import('@tiptap/extension-code-block'),
      import('@tiptap/extension-table'),
      import('@tiptap/extension-list'),
      import('@tiptap/extension-image'),
      import('@tiptap/extension-mathematics'),
      import('@tiptap/markdown'),
      import('marked'),
    ])
  const tableReader = table.Table.config.markdownTokenizer!
  const tableStart = tableReader.start as (src: string) => number
  // marked asks at each paragraph, and the search goes through all the rest of the file
  let formulas = false
  // marked gives no token for a definition whose label is taken: it gets one no link can have
  let repeated = 0
  const reader = new Marked({
    tokenizer: {
      def(src) {
        const token = Tokenizer.prototype.def.call(this, src)
        if (token && this.lexer.tokens.links[token.tag]) token.tag += `\n${repeated++}`
        return token
      },
      // a note's mark right after a bare address is no part of it
      url(src) {
        return Tokenizer.prototype.url.call(this, footnotes ? src.split('[^', 1)[0]! : src)
      },
    },
    extensions: footnotes ? [footnoteReader] : [],
  })
  const extensions = [
    starter.StarterKit.extend({
      addExtensions() {
        // HTML parsing would otherwise discard the link or emphasis around code.
        return this.parent!().map((extension) =>
          extension.name === 'code' && extension instanceof core.Mark
            ? extension.extend({ excludes: 'code' })
            : extension,
        )
      },
    }).configure({ underline: false, orderedList: false, codeBlock: false }),
    // lists as marked reads them: upstream's readers split a wrapped task and indent code more
    list.OrderedList.extend({ markdownTokenizer: null as never }),
    code.CodeBlock.extend({ content: '(text | noteRef)*' }),
    // a note of Markdown, until ./footnotes makes it one of Word
    core.Node.create({
      name: 'footnote',
      group: 'block',
      content: 'block+',
      addAttributes: () => ({ label: {} }),
      parseMarkdown: ({ label, tokens = [] }, helpers) =>
        helpers.createNode('footnote', { label }, helpers.parseChildren(tokens)),
    }),
    // a Word document's note mark (docs-export-lifecycle.md)
    core.Node.create({
      name: 'noteRef',
      group: 'inline',
      inline: true,
      atom: true,
      addAttributes: () => ({
        label: { parseHTML: (el) => el.getAttribute('data-note') },
      }),
      parseHTML: () => [{ tag: 'sup[data-note]' }],
      renderHTML: ({ node }) => ['sup', { 'data-note': node.attrs.label }],
      renderMarkdown: ({ attrs }) => `[^${attrs?.label}]`,
      parseMarkdown: ({ label }, helpers) => helpers.createNode('noteRef', { label }),
      markdownTokenizer: {
        name: 'noteRef',
        level: 'inline',
        start: '[^',
        tokenize: (src: string) => {
          const [raw, label] = (footnotes && NOTE_MARK.exec(src)) || []
          return raw ? { type: 'noteRef', raw, label } : undefined
        },
      },
    }),
    // a Word document's raised or lowered text on its way to HTML; Markdown has no form for it
    core.Mark.create({
      name: 'raised',
      addAttributes: () => ({ tag: {} }),
      renderHTML: ({ mark }) => [mark.attrs.tag, 0],
    }),
    core.Extension.create({
      name: 'blockDirection',
      addGlobalAttributes: () => [
        {
          types: [
            'paragraph',
            'heading',
            'orderedList',
            'bulletList',
            'listItem',
            'table',
            'tableCell',
            'tableHeader',
          ],
          attributes: { dir: { default: null } },
        },
      ],
    }),
    table.TableKit.configure({ table: false }),
    table.Table.extend({
      markdownTokenizer: {
        ...tableReader,
        // asked at each paragraph: upstream splits all the rest of the file for two lines
        start: (src: string) => tableStart(src.split('\n', 2).join('\n')),
      },
      parseMarkdown: (token, helpers) => {
        if (token.header?.every((cell: { text: string }) => !cell.text)) delete token.header
        return table.Table.config.parseMarkdown!(token, helpers)
      },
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
        start: (src: string) => (formulas ? blockMathStart(src) : -1),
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
          parse(markdown: string): JSONContent
          parseTokens(tokens: MarkdownToken[], ...rest: unknown[]): JSONContent[]
          parseInlineTokens(tokens: MarkdownToken[]): JSONContent[]
          applyMarkToContent(type: string, content: JSONContent[], attrs?: object): JSONContent[]
          renderNodeToMarkdown(node: JSONContent, parent?: JSONContent, ...rest: unknown[]): string
          parseToken(token: MarkdownToken, ...rest: unknown[]): JSONContent | JSONContent[] | null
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
        manager.parseToken = (token, ...rest) => {
          const made = parseToken(token.type === 'code' ? { ...token, raw: '```' } : token, ...rest)
          read.push([made ?? []].flat())
          return made
        }
        // the nodes of each token in the running parseTokens, and the text of its first call
        let read: JSONContent[][] = []
        let whole: string | undefined
        const parse = manager.parse.bind(manager)
        let definitions: string[] = []
        manager.parse = (markdown) => {
          definitions = []
          formulas = markdown.includes('$$')
          const document = parse((whole = markdown))
          return { ...document, reads: document.content, definitions }
        }
        const parseTokens = manager.parseTokens.bind(manager)
        manager.parseTokens = (tokens, ...rest) => {
          const [outer, text] = [read, whole ?? tokens.map((token) => token.raw).join('')]
          read = []
          whole = undefined
          const nodes = parseTokens(tokens, ...rest)
          keepSource(nodes, read, tokens, text)
          for (const { type, raw } of tokens) if (type === 'def') definitions.push(raw!.trim())
          read = outer
          return nodes
        }
        // tasks go into lists of their own, by the box marked found: it knows no empty one
        manager.parseListToken = ({ ordered, start, ...token }) => {
          const items = token.items ?? []
          const boxes = items.map((item) => takeBox(item, ordered))
          // upstream's numbered list leaves the marks of a tight item's text as they are written
          const list = manager.parseTokenWithHandlers(token)
          if (ordered) return [{ ...list, type: 'orderedList', attrs: { start } }]
          const lists: SourceBlock[] = []
          list.content?.forEach((item: SourceBlock, i) => {
            const checked = boxes[i]
            const type = checked === undefined ? 'bulletList' : 'taskList'
            if (lists.at(-1)?.type !== type) lists.push({ type, raw: '', content: [] })
            if (checked !== undefined) Object.assign(item, { type: 'taskItem', attrs: { checked } })
            lists.at(-1)!.content!.push(item)
            lists.at(-1)!.raw += `${item.raw}${item.gap}`
          })
          return lists
        }
        // a link is written in two halves, each from the mark
        for (const half of ['getMarkOpening', 'getMarkClosing'] as const) {
          const write = manager[half].bind(manager)
          manager[half] = (type, mark, mode) => {
            const { href, title } = mark?.attrs ?? {}
            if (type !== 'link' || !href) return write(type, mark, mode)
            const attrs = { href: writtenAddress(href), title: title && writtenTitle(title) }
            return write(type, { ...mark, attrs }, mode)
          }
        }
        const renderNode = manager.renderNodeToMarkdown.bind(manager)
        manager.renderNodeToMarkdown = (node, parent, ...rest) => {
          const written = renderNode(node, parent, ...rest)
          // a heading is one line
          if (node.type === 'heading') return written.replace(/ *\n */g, ' ')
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
        // upstream lets a run of code go on through the bold or the link that ends beside it, and
        // all signs in code are text: the code is written with its fence, inside its other marks
        const fences = new WeakMap<JSONContent, string[]>()
        const withoutCode = (node: JSONContent): JSONContent => {
          const code = node.type === 'text' && node.marks?.find(isCode)
          if (!code) return node
          const bare = { ...node, marks: node.marks!.filter((mark) => mark !== code) }
          fences.set(bare, code.attrs?.open ? [code.attrs.open, code.attrs.close] : ['`', '`'])
          return bare
        }
        manager.encodeTextForMarkdown = (text, node, parent) => {
          const fence = fences.get(node)
          // the space at an end stays outside, as with every mark
          if (fence) return text.replace(/\S(?:[^]*\S)?/, (code) => fence.join(code))
          const marks = node.marks ?? []
          return parent?.type === 'codeBlock' || marks.some((m) => /^(?:code|link)$/.test(m.type))
            ? encode(text, node, parent)
            : writeAddresses(text, reader, (part) => encode(part, node, parent), {
                marked: marks.length > 0,
                followed: followed.has(node),
              })
        }
        manager.renderNodesWithMarkBoundaries = (nodeList, ...rest) => {
          const content = joinCode(nodeList)
          const whole = content.flatMap((node, i) => {
            // a closing $ right before another $ or a digit closes nothing
            const after = content[i + 1]
            const apart =
              node.type === 'inlineMath' &&
              (after?.type === 'inlineMath' || /^\d/.test(after?.text ?? ''))
            return apart ? [node, { type: 'text', text: ' ' }] : [withCodeFence(withOwnLink(node))]
          })
          const nodes = whole.map(withoutCode)
          whole.forEach((node, i) => {
            const after = whole[i + 1]
            if (!after || after.type === 'hardBreak' || /^\s/.test(after.text ?? '')) return
            if (after.type !== 'text' || (after.marks?.length ?? 0) > (node.marks?.length ?? 0))
              followed.add(nodes[i]!)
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
    }).configure({ marked: reader as unknown as typeof marked }),
  ]
  return { Editor: core.Editor, extensions }
}

/** a cell's Markdown with each bare `|` escaped, in formulas and code too: any other ends the cell */
const escapePipes = (markdown: string) =>
  markdown.replace(/(\\*)\|/g, (pipe, slashes: string) =>
    slashes.length % 2 ? pipe : `${slashes}\\|`,
  )

/** Takes the box off a list item's text: whether it is checked, or undefined without one. */
function takeBox(item: MarkdownToken, ordered?: boolean): boolean | undefined {
  const tokens = item.tokens!
  const tight = tokens[0]?.type === 'checkbox' && tokens.shift()
  const first = tokens[0]
  // so upstream reads the blocks of the item together; it would take a lone picture out of its paragraph
  const lone = (token: MarkdownToken) =>
    !ordered && /^image$/.test(token.tokens?.map((t) => t.type).join() ?? '')
  for (const token of tokens) if (token.type === 'text' && !lone(token)) token.type = 'paragraph'
  const box = tight || (first?.tokens?.[0]?.type === 'checkbox' && first.tokens.shift())
  if (box && ordered) {
    // a numbered item is no task: its box is text
    first!.tokens!.unshift(box)
    if (tight) first!.raw = box.raw! + first!.raw
  } else if (box) {
    if (!tight) first!.raw = first!.raw!.slice(box.raw!.length)
    return !!item.checked
  }
  const empty = !ordered && /^\s*[-*+]\s+\[([ xX])\][ \t]*(?:\n|$)/.exec(item.raw!)
  const text = first?.tokens?.[0]
  if (!empty || text?.type !== 'text') return
  text.text = text.text!.replace(/^...\s*/, '')
  if (!text.text) first!.tokens!.shift()
  first!.raw = first!.raw!.replace(/^...\s*/, '')
  return empty[1] !== ' '
}

/** the address and title after a link's or picture's brackets */
const target = (address?: string, title?: string) =>
  `(${writtenAddress(address ?? '')}${title ? ` "${writtenTitle(title)}"` : ''})`

/** a linked picture with its link among its attributes: upstream writes the marks of text only */
function withOwnLink(node: JSONContent): JSONContent {
  const link = node.type === 'image' && node.marks?.find((mark) => mark.type === 'link')
  return link ? { ...node, marks: [], attrs: { ...node.attrs, link: link.attrs } } : node
}

const isCode = (mark: { type: string }) => mark.type === 'code'

/** neighbouring code with the same marks as one: their fences would read as text between them */
const joinCode = (nodes: JSONContent[]) =>
  nodes.reduce<JSONContent[]>((made, node) => {
    const last = made.at(-1)
    if (node.marks?.some(isCode) && JSON.stringify(last?.marks) === JSON.stringify(node.marks))
      made.splice(-1, 1, { ...last, text: `${last!.text}${node.text}` })
    else made.push(node)
    return made
  }, [])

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
  if (node.type === 'table') {
    const until: number[] = []
    const content = node.content!.map((row, r) => {
      const cells: JSONContent[] = []
      const empty = { type: 'tableCell' }
      for (const cell of row.content ?? []) {
        while (until[cells.length] > r) cells.push(empty)
        const { colspan = 1, rowspan = 1 } = cell.attrs ?? {}
        for (let i = 0; i < colspan; i++) {
          until[cells.length] = r + rowspan
          cells.push(i ? empty : forTableRows(cell))
        }
      }
      return { ...row, content: cells }
    })
    return { ...node, content }
  }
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
  footnotes = false,
  /** more of the schema, for what Markdown has no form for */
  more?: (core: typeof import('@tiptap/core')) => Extensions,
): Promise<T> {
  const mods = await modules(footnotes)
  // Parsing and serialization need the schema and state, never an image-loading view.
  const editor = new mods.Editor({
    // tiptap's stylesheet ships as apps/docs/src/renderer/tiptap.css (Trusted Types)
    injectCSS: false,
    element: null,
    extensions: more
      ? [...mods.extensions, ...more(await import('@tiptap/core'))]
      : mods.extensions,
    content,
    contentType,
  })
  try {
    return await fn(editor)
  } finally {
    editor.destroy()
  }
}

/** The editor's document as Markdown, with the source of what is still as it was read in `was`. */
export const writtenMarkdown = (editor: TiptapEditor, was?: SourceBlock): string => {
  const manager = editor.markdown!
  const leaf = (node: JSONContent) => manager.renderNodeToMarkdown(node)
  if (!was) return writeBlocks(editor.getJSON(), undefined, leaf)
  // cut into nodes as the editor cuts the document
  const read = withSource(editor.schema.nodeFromJSON(was).toJSON(), was)
  return writeProven(editor.getJSON(), read, leaf, (text) => manager.parse(text))
}

/** Shared Markdown syntax tree for browser editors that preserve format metadata. */
export function parseMarkdown(markdown: string): Promise<JSONContent> {
  return withEditor(markdown, 'markdown', (editor) => editor.getJSON())
}
