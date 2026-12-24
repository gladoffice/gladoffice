// SPDX-License-Identifier: Apache-2.0
// What the Markdown worker does (markup-worker.ts), callable inline where there is no
// worker: the same function either way, so both give the same output.
import type { JSONContent } from '@tiptap/core'
import type { Token } from 'marked'
import type { SourceBlock } from './source-blocks'

/** The parts of @tiptap/markdown's MarkdownManager this file uses. */
interface TiptapMarkdown {
  parse(text: string): JSONContent
  parseHTMLToken(token: { text?: string; raw?: string }): unknown
  isUnrecognizedHtml(html: string): boolean
}

/** The document, and the text of its blocks in the file. */
export type MarkdownRead = JSONContent & { source?: SourceBlock }

export type MarkupRequest =
  /** Tiptap's Markdown parse, as the Docs import uses it */
  | { op: 'tiptap'; markdown: string }
  /** `marked`'s tokens, for a page that renders them with its own renderers */
  | { op: 'lex'; markdown: string; math?: boolean; gfm?: boolean; breaks?: boolean }

/**
 * Null for Markdown with no block at all (blank, or only link definitions): Tiptap then
 * reads the text as HTML, which needs a DOM, so the page does that part (off-thread.ts).
 */
export async function runMarkupJob(request: MarkupRequest): Promise<MarkdownRead | Token[] | null> {
  if (request.op === 'tiptap') {
    // What `parseMarkdown` does, in two steps: its editor's Markdown extension parses the
    // text when it is created, and keeps the result only when it has blocks.
    const { sourceOf, withEditor } = await import('./editor')
    const blank: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }
    const parsed = await withEditor(blank, 'html', (editor) => {
      const manager = (editor as unknown as { markdown: TiptapMarkdown }).markdown
      // Raw HTML that the schema knows is parsed with a DOM, which a worker has not: say
      // so rather than return what the page would not (the Docs import refuses raw HTML)
      const parseHtml = manager.parseHTMLToken.bind(manager)
      manager.parseHTMLToken = (token) => {
        const html = token.text || token.raw || ''
        if (typeof window === 'undefined' && html.trim() && !manager.isUnrecognizedHtml(html))
          throw Object.assign(new Error('The Markdown holds raw HTML.'), {
            name: 'MarkupHtmlError',
          })
        return parseHtml(token)
      }
      return manager.parse(request.markdown)
    })
    if (!parsed.content?.length) return null
    const source = sourceOf(parsed)
    return withEditor(parsed, 'html', (editor) => ({ ...editor.getJSON(), source }))
  }
  // A fresh instance: Tiptap registers its tokenizers on the shared `marked`.
  const [{ Marked }, { mathTokenizers }] = await Promise.all([
    import('marked'),
    import('./math-tokens'),
  ])
  const parser = new Marked()
  if (request.math) parser.use({ extensions: mathTokenizers })
  // what `parse` does: the call's options over the instance's own (with its extensions)
  const options = {
    ...parser.defaults,
    ...(request.gfm === undefined ? {} : { gfm: request.gfm }),
    ...(request.breaks === undefined ? {} : { breaks: request.breaks }),
  }
  // the array's own `links` property does not survive the copy to the page, and the
  // renderers never read it
  return [...parser.lexer(request.markdown, options)]
}
