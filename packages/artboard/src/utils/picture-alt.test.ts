// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part G: a library picture's text goes with the picture.
import { beforeEach, expect, it } from 'vitest'
import { applyDesignOps } from '../agent/design-ops'
import { editor, findElement } from '../store/editorStore.svelte'
import type { ImageElement } from '../types'
import { createDocument, createImage } from './factory'

const SRC = 'data:image/png;base64,AAAA'
const photo = () => findElement(editor.doc.pages[0]!, 'photo') as ImageElement

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  editor.addElements([
    { ...createImage({ src: SRC, picture: 'kite.webp', alt: 'A red kite' }), id: 'photo' },
  ])
})

it("another picture takes the library picture's text away, and Undo brings it back", () => {
  editor.setImageSource(['photo'], `${SRC}BB`, 1)
  expect(photo().alt).toBeUndefined()
  editor.undo()
  expect(photo().alt).toBe('A red kite')
})

it('a library picture brings its own text, which goes with it too', () => {
  editor.setImageSource(['photo'], `${SRC}BB`, 1, 'boat.webp', undefined, 'A boat')
  expect(photo().alt).toBe('A boat')
  editor.setImageSource(['photo'], `${SRC}CC`, 1, 'cup.webp')
  expect(photo().alt).toBeUndefined()
})

it('a text written by hand and decoration stay', () => {
  editor.updateElements(['photo'], { alt: 'Our kite' })
  expect(photo().custom).toEqual(['alt'])
  editor.setImageSource(['photo'], `${SRC}BB`, 1, 'boat.webp', undefined, 'A boat')
  expect(photo().alt).toBe('Our kite')
  editor.updateElements(['photo'], { alt: '' })
  editor.setImageSource(['photo'], `${SRC}CC`, 1, 'boat.webp', undefined, 'A boat')
  expect(photo().alt).toBe('')
})

it("an assistant's new source takes the text away, unless the op brings one", () => {
  const set = (fields: object) => {
    const result = applyDesignOps(editor.doc, [{ op: 'updateElement', id: 'photo', set: fields }])
    if ('failure' in result) throw new Error(result.failure.error)
    return findElement(result.doc.pages[0]!, 'photo') as ImageElement
  }
  expect(set({ src: `${SRC}BB` }).alt).toBeUndefined()
  expect(set({ src: `${SRC}BB`, alt: 'A cup' }).alt).toBe('A cup')
  expect(set({ alt: 'Our kite' }).custom).toEqual(['alt'])
})
