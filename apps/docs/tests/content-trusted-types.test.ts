// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { expect, it, vi } from 'vitest'

// Before the imports: tiptap makes its policy when it loads.
vi.hoisted(() => {
  class TrustedHtml {
    constructor(readonly html: string) {}
  }
  const createPolicy = (_name: string, rules: { createHTML(html: string): string }) => ({
    createHTML: (html: string) => new TrustedHtml(rules.createHTML(html)),
  })
  // as the browser under require-trusted-types-for 'script': plain text is refused
  class StrictParser extends DOMParser {
    override parseFromString(source: unknown, type: DOMParserSupportedType): Document {
      if (!(source instanceof TrustedHtml)) throw new TypeError('This requires a TrustedHTML value')
      return super.parseFromString(source.html, type)
    }
  }
  Object.assign(globalThis, { trustedTypes: { createPolicy }, DOMParser: StrictParser })
})

it('HTML content is read where the browser asks for trusted HTML', () => {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>Old</p>', injectCSS: false })
  expect(editor.getHTML()).toBe('<p>Old</p>')
  editor.commands.setContent('<p><strong>Example</strong></p>')
  expect(editor.getHTML()).toBe('<p><strong>Example</strong></p>')
  editor.destroy()
})
