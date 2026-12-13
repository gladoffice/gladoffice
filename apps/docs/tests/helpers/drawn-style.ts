// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'

type Spec = [string, { style?: string }, Spec?]

/** the first run picture's img style as its node draws it, by property: jsdom drops every
 *  margin of an element once one of them holds a var(), which the run pictures' X offsets do */
export function drawnStyle(editor: Editor): Record<string, string> {
  let spec: Spec | undefined
  editor.state.doc.descendants((node) => {
    if (!spec && node.type.name === 'docInlineImage') spec = node.type.spec.toDOM!(node) as Spec
    return !spec
  })
  // a band or an anchor holds the img
  while (spec && spec[0] !== 'img') spec = spec[2]
  return Object.fromEntries(
    String(spec?.[1].style ?? '')
      .split(';')
      .map((rule) => [rule.slice(0, rule.indexOf(':')), rule.slice(rule.indexOf(':') + 1)]),
  )
}
