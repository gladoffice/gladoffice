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
    table.TableKit,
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
        }
        const escape = manager.escapeMarkdownSyntax.bind(manager)
        manager.escapeMarkdownSyntax = (text) => {
          const escaped = escape(text)
          return containsMathSyntax(escaped) ? escaped.replace(/\$/g, () => '\\$') : escaped
        }
      },
    }),
  ]
  return { Editor: core.Editor, extensions }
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
