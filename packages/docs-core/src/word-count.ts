// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

/** A document's text for Word's figures, which `@gladoffice/tools-core/word-count` counts. */
export function documentTextForWordCount(doc: ProseMirrorNode): string {
  // ProseMirror textContent skips Tiptap renderText serializers on atomic leaves.
  return doc.textBetween(0, doc.content.size, ' ', (leaf) => {
    if (leaf.type.name === 'docInlineMath') return String(leaf.attrs.text ?? '')
    if (leaf.type.name === 'docRuby' || leaf.type.name === 'docEqLayout')
      return String(leaf.attrs.base ?? '')
    return leaf.type.spec.leafText?.(leaf) ?? ''
  })
}
