// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { expect, it, vi } from 'vitest'

it('formatted text is pasted under the default policy, which refuses markup', () => {
  // as the browser's: a policy that returns null makes an empty TrustedHTML
  const createPolicy = (_name: string, rules: { createHTML(html: string): string | null }) => ({
    createHTML: (html: string) => rules.createHTML(html) ?? '',
  })
  const defaultPolicy = createPolicy('default', { createHTML: () => null })
  vi.stubGlobal('trustedTypes', { createPolicy, defaultPolicy })
  const editor = new Editor({
    extensions: [StarterKit],
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Old' }] }],
    },
    injectCSS: false,
  })
  editor.commands.selectAll()
  editor.view.pasteHTML('<p><strong>Example</strong></p>', new Event('paste') as ClipboardEvent)
  expect(editor.getHTML()).toBe('<p><strong>Example</strong></p>')
  editor.destroy()
})
