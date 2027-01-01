// SPDX-License-Identifier: Apache-2.0
// What the undo history may hold (docs/spec/editors/design.md, Steps and sessions).
import { MAX_HISTORY_BYTES } from '@gladoffice/platform/history-size'
import { beforeEach, expect, it } from 'vitest'
import { createDocument, createImage, createShape } from '../utils/factory'
import { editor } from './editorStore.svelte'

const MB = 1024 * 1024
const QUARTER = MAX_HISTORY_BYTES / MB / 4
const picture = (mb: number, letter: string) => `data:,${letter.repeat(mb * MB)}`
const srcOf = (id: string) => {
  const element = editor.page.elements.find((el) => el.id === id)
  return element?.type === 'image' ? element.src : undefined
}

beforeEach(() => {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.elements = [
    createImage({ id: 'photo', src: picture(5, 'z') }),
    createShape({ id: 'box' }),
  ]
  editor.loadDoc(doc)
})

it('a picture replaced again and again leaves the oldest steps behind, never the newest two', () => {
  const pictures = ['a', 'b', 'c', 'd', 'e', 'f'].map((letter) => picture(QUARTER, letter))
  for (const src of pictures) editor.updateElements(['photo'], { src })
  // four pictures of a quarter would be a little more than the limit, with what is around them
  expect(editor.past).toHaveLength(3)
  editor.undo()
  expect(srcOf('photo') === pictures.at(-2)).toBe(true)
  editor.redo()
  expect(srcOf('photo') === pictures.at(-1)).toBe(true)
  editor.updateElements(['photo'], { src: picture(4 * QUARTER + 1, 'g') })
  editor.updateElements(['photo'], { src: picture(1, 'h') })
  expect(editor.past).toHaveLength(2)
})

it('a large picture that is only moved, grouped or copied costs the history nothing', () => {
  // counted each time, 60 times 5 MB would be over the limit
  for (let x = 1; x <= 30; x++) {
    editor.updateElements(['photo'], { x })
    editor.select(['photo', 'box'])
    editor.groupSelection()
    editor.ungroupSelection()
  }
  editor.select(['photo'])
  editor.duplicateSelection()
  expect(editor.past).toHaveLength(91)
})

it('small steps end at 100', () => {
  for (let x = 1; x <= 120; x++) editor.updateElements(['box'], { x })
  expect(editor.past).toHaveLength(100)
})
