// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-source-roundtrip.md, What was deleted is gone: the document stays open while
// it is saved, so what a save took out of the file must come back with Undo.
import { readFileSync } from 'node:fs'
import { closeHistory } from '@tiptap/pm/history'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { closeDocument, openDocument, saveDocument } from '../src/formats/docx'

const FIXTURE = new URL('../../../fixtures/docs/13-comments.docx', import.meta.url)
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]!)
const commentIds = (bytes: Uint8Array) =>
  [...part(bytes, 'word/comments.xml').matchAll(/<w:comment w:id="(\d+)"/g)].map((m) => m[1])

it.each([
  ['delete, save, undo, save', ['delete', 'undo']],
  ['delete, save, undo, redo, save', ['delete', 'undo+redo']],
] as const)('a comment follows its paragraph through save and undo: %s', async (_name, steps) => {
  const opened = new Uint8Array(readFileSync(FIXTURE))
  const doc = await openDocument(opened)
  const { editor } = doc
  // an edit is an Undo step of its own, not one with the opening of the document
  editor.view.dispatch(closeHistory(editor.state.tr))
  const act = {
    delete() {
      let from = -1
      editor.state.doc.forEach((node, offset) => {
        if (from < 0 && node.textContent.startsWith('Customer complaints')) from = offset
      })
      const to = from + editor.state.doc.nodeAt(from)!.nodeSize
      editor.view.dispatch(editor.state.tr.delete(from, to))
    },
    undo: () => void editor.commands.undo(),
    'undo+redo'() {
      editor.commands.undo()
      editor.commands.redo()
    },
  }
  const saves: Array<string | undefined>[] = []
  for (const step of steps) {
    act[step]()
    saves.push(commentIds(await saveDocument(doc)))
  }
  closeDocument(doc)
  const all = commentIds(opened)
  // comment 1 answers comment 0
  const left = all.filter((id) => id !== '0' && id !== '1')
  expect(saves).toEqual([left, steps[1] === 'undo' ? all : left])
})
