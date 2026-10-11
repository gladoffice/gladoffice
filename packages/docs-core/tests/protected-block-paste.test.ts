// SPDX-License-Identifier: Apache-2.0
// Pasted HTML never supplies a protected block's payload (docs/spec/docs-native-clipboard.md):
// only a copied picture rebuilds, from its image and size; XML, revisions and indexes never travel.
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'

// jsdom has no ClipboardEvent; ProseMirror's pasteHTML only needs the constructor
;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

function editor() {
  const element = document.body.appendChild(document.createElement('div'))
  const created = new Editor({ element, extensions: editorExtensions })
  editors.push(created)
  return created
}

function protectedAttrs(target: Editor) {
  const found: Record<string, unknown>[] = []
  target.state.doc.descendants((node) => {
    if (node.type.name === 'docProtected') found.push(node.attrs)
  })
  return found
}

const xml = '&lt;w:p&gt;&lt;w:r&gt;&lt;w:t&gt;injected&lt;/w:t&gt;&lt;/w:r&gt;&lt;/w:p&gt;'

it('Docs paste never takes a protected block payload from pasted HTML', () => {
  const target = editor()
  target.view.pasteHTML(
    `<div data-doc-protected="table" genxml="${xml}" docxindex="3" blocktype="table" label="x"></div>`,
  )
  for (const attrs of protectedAttrs(target)) {
    expect(attrs.genXml).toBeNull()
    expect(attrs.docxIndex).toBeNull()
  }
})
