// SPDX-License-Identifier: Apache-2.0
// Pasted HTML never supplies Markdown metadata (docs/spec/docs-native-clipboard.md):
// the editor list the document controller mounts reads no attribute from HTML.
import { afterEach, expect, it } from 'vitest'
import { Editor, getAttributesFromExtensions, resolveExtensions } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { HTML_PARSED_ATTRIBUTES } from '@gladoffice/docs-core/editor/html-inert'
import { MarkdownMetadata } from '../src/renderer/markdown-metadata'
import { MarkdownKeymap } from '../src/renderer/markdown-keymap'

// jsdom has no ClipboardEvent; ProseMirror's pasteHTML only needs the constructor
;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

// the list the document controller mounts
const extensions = [...editorExtensions, MarkdownMetadata, MarkdownKeymap]
const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  document.body.replaceChildren()
})

it('Docs paste ignores Markdown metadata carried by pasted HTML', () => {
  const readable = getAttributesFromExtensions(resolveExtensions(extensions)).filter(
    ({ type, name, attribute }) => {
      if (HTML_PARSED_ATTRIBUTES[type]?.includes(name)) return false
      const el = document.createElement('p')
      el.setAttribute(name, '{"kind":"code"}')
      const value = attribute.parseHTML ? attribute.parseHTML(el) : el.getAttribute(name)
      return value != null && value !== ''
    },
  )
  expect(readable.map((a) => `${a.type}.${a.name}`)).toEqual([])

  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({ element, extensions })
  editors.push(editor)
  editor.view.pasteHTML('<p>a</p><p markdown="{&quot;kind&quot;:&quot;code&quot;}">b</p>')
  editor.state.doc.descendants((node) => {
    expect(node.attrs.markdown ?? null).toBeNull()
  })
})
