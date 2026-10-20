// SPDX-License-Identifier: Apache-2.0
// Pictures follow the style (docs/spec/editors.md, Pictures for a style › Changing the
// style), with the stand-in engine and a stand-in picture library.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import type { PictureLibrary, PictureSlot } from '../components/config'
import type { ArtboardDocument, ImageElement } from '../types'
import { createDocument, createImage, createText } from '../utils/factory'
import { fakeStyleService, fontWidthMeasurer } from './test-engine'

const img = (id: string) => {
  for (const page of editor.doc.pages) {
    const hit = findElement(page, id)
    if (hit) return hit as ImageElement
  }
  throw new Error(`no element ${id}`)
}

/** a library whose choice depends only on the slot's origin and the style */
function library(): PictureLibrary & { asked: { slots: PictureSlot[]; exclude?: string[] }[] } {
  const asked: { slots: PictureSlot[]; exclude?: string[] }[] = []
  return {
    asked,
    async choose(slots, style, options) {
      asked.push({ slots, ...(options.exclude ? { exclude: options.exclude } : {}) })
      return slots.map((slot) => ({
        name: `${style}-${slot.picture}`,
        aspect: 1.5,
        textSide: 'none',
        thumb: false,
      }))
    },
    candidates: async () => [],
    url: (name) => `https://img.example/${name}`,
  }
}

const inlinePicture = vi.fn(async (url: string) => `data:image/webp;base64,${btoa(url)}`)

function sample(): ArtboardDocument {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.stylePictures = { seed: 'template-a', styles: ['woodcut'] }
  doc.pages[0]!.elements = [
    createImage({
      id: 'hero',
      role: 'picture',
      src: 'data:image/webp;base64,AAAA',
      picture: 'hero.webp',
      pictureOrigin: 'hero.webp',
      width: 600,
      height: 400,
    }),
    createImage({
      id: 'side',
      role: 'picture',
      src: 'data:image/webp;base64,AAAA',
      picture: 'side.webp',
      width: 200,
      height: 200,
    }),
    // the user's own upload and a picture they chose by hand
    createImage({ id: 'upload', role: 'picture', src: 'data:image/png;base64,BBBB' }),
    createImage({
      id: 'chosen',
      role: 'picture',
      src: 'data:image/webp;base64,CCCC',
      picture: 'chosen.webp',
      pictureOrigin: 'old.webp',
      custom: ['picture'],
    }),
    createText({ id: 't', text: 'Title', fontFamily: 'Orig' }),
  ]
  return doc
}

let pictures: ReturnType<typeof library>

beforeEach(() => {
  inlinePicture.mockClear()
  pictures = library()
  editor.loadDoc(sample())
  editor.setStyleService(fakeStyleService(), {
    loadFonts: async () => {},
    measurer: async () => fontWidthMeasurer,
    inlinePicture,
  })
  editor.setStylePicker(null)
  editor.setPictureLibrary(pictures)
})

describe('pictures follow the style', () => {
  it("a restyle changes template pictures in the same undo step and keeps the user's own", async () => {
    const before = editor.doc
    const steps = editor.past.length
    expect(await editor.applyStyle('wide')).toBe(true)
    expect(editor.past.length).toBe(steps + 1)
    expect(img('hero')).toMatchObject({
      picture: 'wide-hero.webp',
      pictureOrigin: 'hero.webp',
      naturalAspect: 1.5,
      src: `data:image/webp;base64,${btoa('https://img.example/wide-hero.webp')}`,
    })
    // a document from before origins were kept takes its picture as the origin
    expect(img('side')).toMatchObject({ picture: 'wide-side.webp', pictureOrigin: 'side.webp' })
    expect(img('upload').src).toBe('data:image/png;base64,BBBB')
    expect(img('chosen').picture).toBe('chosen.webp')
    // the seed and the slots are the template's; pictures chosen by hand are excluded
    expect(pictures.asked[0]!.slots.map((s) => s.picture)).toEqual(['hero.webp', 'side.webp'])
    expect(pictures.asked[0]!.slots[0]).toMatchObject({ styles: ['woodcut'] })
    expect(pictures.asked[0]!.exclude).toEqual(['chosen.webp'])
    editor.undo()
    expect(editor.doc).toBe(before)
  })

  it('A then B then A brings back A’s pictures', async () => {
    await editor.applyStyle('wide')
    const a = img('hero').src
    await editor.applyStyle('narrow')
    expect(img('hero').picture).toBe('narrow-hero.webp')
    await editor.applyStyle('wide')
    expect(img('hero').picture).toBe('wide-hero.webp')
    expect(img('hero').src).toBe(a)
  })

  it('with Also change pictures off a restyle keeps the pictures', async () => {
    const steps = editor.past.length
    editor.setStylePicturesOn(false)
    expect(editor.doc.stylePictures).toEqual({ seed: 'template-a', styles: ['woodcut'], off: true })
    expect(editor.past.length).toBe(steps + 1)
    await editor.applyStyle('wide')
    expect(img('hero').picture).toBe('hero.webp')
    expect(pictures.asked).toEqual([])
    editor.setStylePicturesOn(true)
    expect(editor.doc.stylePictures).toEqual({ seed: 'template-a', styles: ['woodcut'] })
  })

  it('a restyle of some pages or Reset to style keeps the pictures', async () => {
    await editor.applyStyle('wide', undefined, { pages: [0] })
    expect(img('hero').picture).toBe('hero.webp')
    await editor.applyStyle('narrow')
    editor.select(['hero', 'chosen'])
    await editor.resetToStyle()
    expect(img('hero').picture).toBe('narrow-hero.webp')
    // a picture chosen by hand stays chosen by hand
    expect(img('chosen').custom).toEqual(['picture'])
    expect(pictures.asked).toHaveLength(1)
  })

  it('a library that cannot load leaves the pictures and still applies the style', async () => {
    editor.setPictureLibrary({ ...pictures, choose: () => Promise.reject(new Error('offline')) })
    expect(await editor.applyStyle('wide')).toBe(true)
    expect(img('hero').picture).toBe('hero.webp')
    expect(editor.doc.style?.id).toBe('wide')
  })
})
