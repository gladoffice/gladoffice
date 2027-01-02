// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part G: only the text that the library gave goes with
// its picture; every other text is the user's.
import { beforeEach, expect, it } from 'vitest'
import { applyDesignOps } from '../agent/design-ops'
import { keepContent } from '../keep/apply'
import { becomeVideo } from '../media/slot'
import { resetDesignDocument } from '../restyle/restyle'
import { editor, findElement } from '../store/editorStore.svelte'
import { setLibraryAlt } from '../template-rules/library-alt.mjs'
import type { ArtboardDocument, ImageElement } from '../types'
import { createDocument, createImage } from './factory'

const SRC = 'data:image/png;base64,AAAA'
const SIZE = { width: 1000, height: 800 }
const photoOf = (doc: Pick<ArtboardDocument, 'pages'>) =>
  findElement(doc.pages[0]!, 'photo') as ImageElement
const photo = () => photoOf(editor.doc)
const kite = (): ImageElement => {
  const el = { ...createImage({ src: SRC, picture: 'kite.webp', role: 'picture' }), id: 'photo' }
  setLibraryAlt(el, 'A red kite')
  return el
}
const replace = (alt?: string) =>
  editor.setImageSource(['photo'], `${SRC}${alt}`, 1, 'boat.webp', undefined, alt)
const apply = (doc: ArtboardDocument, set: object) => {
  const result = applyDesignOps(doc, [{ op: 'updateElement', id: 'photo', set }])
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}

beforeEach(() => {
  editor.loadDoc(createDocument(SIZE))
  editor.addElements([kite()])
})

it("another picture takes the library's text away, and Undo brings it back", () => {
  editor.setImageSource(['photo'], `${SRC}BB`, 1)
  expect(photo().alt).toBeUndefined()
  expect(photo().extensions).toBeUndefined()
  editor.undo()
  expect(photo().alt).toBe('A red kite')
})

it('a library picture brings its own text, which goes with it too', () => {
  replace('A boat')
  expect(photo().alt).toBe('A boat')
  replace()
  expect(photo().alt).toBeUndefined()
})

it('a library picture that is decoration is marked so until another takes its place', () => {
  replace('')
  expect(photo().alt).toBe('')
  replace('A boat')
  expect(photo().alt).toBe('A boat')
  replace('')
  replace()
  expect(photo()).not.toHaveProperty('alt')
  expect(photo().extensions).toBeUndefined()
})

it('a text written by hand and decoration stay', () => {
  editor.updateElements(['photo'], { alt: 'Our kite' })
  expect(photo().custom ?? []).not.toContain('alt')
  replace('A boat')
  replace('A cup')
  expect(photo().alt).toBe('Our kite')
  editor.updateElements(['photo'], { alt: '' })
  replace('A boat')
  expect(photo().alt).toBe('')
})

it('a text given together with the picture stays at every later replacement', () => {
  editor.loadDoc(apply(editor.doc, { src: `${SRC}BB`, alt: 'Our founder' }))
  replace('A boat')
  replace('A cup')
  expect(photo().alt).toBe('Our founder')
  // the library's very words, said by the user
  editor.loadDoc(createDocument(SIZE))
  editor.addElements([kite()])
  editor.loadDoc(apply(editor.doc, { src: `${SRC}BB`, alt: 'A red kite' }))
  replace('A boat')
  expect(photo().alt).toBe('A red kite')
  expect(photoOf(apply({ ...editor.doc }, { src: `${SRC}CC` })).alt).toBe('A red kite')
})

it("an assistant's new source alone takes the library's text away", () => {
  expect(photoOf(apply(editor.doc, { src: `${SRC}BB` })).alt).toBeUndefined()
})

it('a text written by hand stays after Reset design', async () => {
  editor.updateElements(['photo'], { alt: 'Our kite' })
  const doc = { ...editor.doc, design: { items: { colour: 'from-style:swiss' }, version: 1 } }
  const reset = await resetDesignDocument(doc as ArtboardDocument, 0, ['photo'], {
    apply: async (same: ArtboardDocument) => ({ doc: same, refit: [], reicon: [] }),
  } as never)
  editor.loadDoc(reset!.doc)
  replace('A boat')
  expect(photo().alt).toBe('Our kite')
})

it('a text written by hand stays after another template keeps the content', () => {
  editor.updateElements(['photo'], { alt: 'Our kite' })
  const frame = { ...kite(), id: 'photo', picture: 'cup.webp' }
  const template = { ...SIZE, pages: [{ id: 't', background: '#ffffff', elements: [frame] }] }
  const kept = keepContent(editor.doc, template)
  const images = kept.pages.flatMap((p) => p.elements).filter((el) => el.type === 'image')
  expect(images.map((el) => el.alt)).toEqual(['Our kite'])
  editor.loadDoc({ ...editor.doc, pages: kept.pages })
  editor.setImageSource([images[0]!.id], `${SRC}BB`, 1, 'boat.webp', undefined, 'A boat')
  expect((findElement(editor.doc.pages[0]!, images[0]!.id) as ImageElement).alt).toBe('Our kite')
})

it("what the library gave is still the library's after another template keeps the content", () => {
  replace('')
  const frame = { ...kite(), picture: 'cup.webp' }
  const template = { ...SIZE, pages: [{ id: 't', background: '#ffffff', elements: [frame] }] }
  editor.loadDoc({ ...editor.doc, pages: keepContent(editor.doc, template).pages })
  const { id, alt } = editor.doc.pages[0]!.elements[0] as ImageElement
  expect(alt).toBe('')
  editor.setImageSource([id], `${SRC}BB`, 1)
  expect(findElement(editor.doc.pages[0]!, id)).not.toHaveProperty('alt')
})

it("a video in the picture's place loses the library's text, not the user's", () => {
  const video = { src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }
  expect(becomeVideo(kite(), video)).not.toHaveProperty('alt')
  expect(becomeVideo({ ...kite(), alt: 'Our film' }, video)).toHaveProperty('alt', 'Our film')
})
