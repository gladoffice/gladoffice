// SPDX-License-Identifier: Apache-2.0
// A line break typed with Shift+Enter is part of the text around it (docs/spec/editors.md).
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { inlineToRuns } from '../src/editor/convert'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

function editor(html: string) {
  const element = document.body.appendChild(document.createElement('div'))
  const created = new Editor({ element, extensions: editorExtensions, content: html })
  editors.push(created)
  return created
}

function breakAfter(target: Editor, text: string) {
  let at = -1
  target.state.doc.descendants((node, pos) => {
    if (node.isText && node.text?.includes(text) && at < 0)
      at = pos + node.text.indexOf(text) + text.length
  })
  target.commands.setTextSelection(at)
  target.commands.keyboardShortcut('Shift-Enter')
}

it('a line break typed in bold or linked text keeps that formatting', () => {
  const bold = editor('<p><strong>Bold text</strong></p>')
  breakAfter(bold, 'Bold')
  const runs = inlineToRuns(bold.getJSON().content![0]!.content as never)
  expect(runs.map((r) => r.text).join('')).toBe('Bold\n text')
  expect(runs.every((r) => r.bold)).toBe(true)

  const linked = editor('<p><a href="https://example.com">Linked text</a> after</p>')
  breakAfter(linked, 'Linked')
  const linkRuns = inlineToRuns(linked.getJSON().content![0]!.content as never)
  const inLink = linkRuns.filter((r) => r.link)
  expect(inLink.map((r) => r.text).join('')).toBe('Linked\n text')
  expect(new Set(inLink.map((r) => JSON.stringify(r.link))).size).toBe(1)
})
