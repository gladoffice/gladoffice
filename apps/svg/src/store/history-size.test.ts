// SPDX-License-Identifier: Apache-2.0
// What the undo history may hold (docs/spec/svg-editor.md, Undo history).
import { MAX_HISTORY_BYTES, trimmed } from '@gladoffice/platform/history-size'
import { expect, it } from 'vitest'
import { createBlankProject, createImage, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { ReplaceProjectCommand } from '../utils/file-operations'
import { forAll, SetNodePropsCommand } from './commands'
import { Editor } from './editor.svelte'
import { heldBytes } from './history-size'
import { AddNodeCommand, RemoveNodesCommand } from './structure-commands'

const MB = 1024 * 1024
const picture = (mb: number, letter = 'a') =>
  createImage({ href: `data:,${letter.repeat(mb * MB)}`, width: 9, height: 9 })

function editorWith(...nodes: ReturnType<typeof createImage | typeof createRect>[]) {
  const editor = new Editor()
  editor.document.replaceProject(createBlankProject(), true)
  for (const node of nodes) editor.document.execute(AddNodeCommand(node))
  return editor.document
}
const move = (id: string, x: number) => SetNodePropsCommand([id], forAll({ transform: { x } }))
const steps = (document: Editor['document']) => {
  let count = 0
  while (document.canUndo()) {
    document.undo()
    count += 1
  }
  return count
}

it('a step counts what it alone keeps: a removed picture, not one that only moved', () => {
  const image = picture(3)
  const document = editorWith(image, createRect())
  const before = document.project
  document.execute(move(image.id, 5))
  expect(heldBytes(before, document.project)).toBeLessThan(10_000)
  document.execute(RemoveNodesCommand([image.id]))
  const bytes = heldBytes(before, document.project)
  expect(bytes).toBeGreaterThan(3 * MB)
  expect(bytes).toBeLessThan(3.1 * MB)
})

it('a drawing read anew, as Apply in Code mode does, shares nothing with the one before', () => {
  const document = editorWith(picture(2), createRect())
  const before = document.project
  const again = JSON.parse(JSON.stringify(before)) as Project
  document.execute(ReplaceProjectCommand(again))
  expect(heldBytes(before, document.project)).toBeGreaterThan(2 * MB)
})

it('the oldest steps go once the history holds more than its limit, never the newest two', () => {
  const step = (bytes: number) => ({ bytes })
  expect(trimmed([step(60), step(30), step(20)], 100)).toEqual([step(30), step(20)])
  expect(trimmed([step(30), step(20)], 100)).toHaveLength(2)
  expect(trimmed([step(1), step(500), step(1)], 100)).toEqual([step(500), step(1)])
})

it('heavy steps leave the history, the step just made can be undone and the drawing stays unsaved', () => {
  const pictures = ['a', 'b', 'c', 'd', 'e', 'f'].map((letter) =>
    picture(Math.ceil(MAX_HISTORY_BYTES / MB / 4), letter),
  )
  const document = editorWith(...pictures)
  document.markSaved()
  for (const { id } of pictures) document.execute(RemoveNodesCommand([id]))
  const last = document.project
  document.undo()
  expect(Object.keys(document.project.nodes)).toEqual([pictures.at(-1)!.id])
  document.redo()
  expect(document.project).toBe(last)
  expect(steps(document)).toBe(3)
  expect(document.isDirty()).toBe(true)
})

it('thousands of small steps all stay', () => {
  const rect = createRect()
  const document = editorWith(rect)
  for (let x = 1; x <= 3000; x += 1) document.execute(move(rect.id, x))
  expect(steps(document)).toBe(3001)
})
