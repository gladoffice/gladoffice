// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A picture file that cannot be read shows "Could not import {name}" on every path
// (docs/spec/svg-editor.md, Artwork in Design and Video, Placing): here Replace image and a
// placeholder's file picker.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ImageElement } from '../../types'
import { createDocument, createImage } from '../../utils/factory'
import { createMedia } from '../../media/media'
import { clearToast, lastToast } from '../../../dev/src/toasts'

const picked = vi.hoisted(() => ({ file: null as File | null }))
vi.mock('../../export/images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../export/images')>()),
  pickFile: async () => picked.file,
}))

vi.mock('../../media/import', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../media/import')>()),
  mediaFromFile: async (file: File) =>
    file.name === 'broken.mp4'
      ? null
      : {
          ...createMedia({
            kind: 'video',
            src: 'data:video/mp4;base64,AAAA',
            mimeType: 'video/mp4',
          }),
          poster: 'data:image/jpeg;base64,BB',
          duration: 5000,
        },
}))

const { fillImageFromFile, isImagePlaceholder, pickAndFillImage, replaceImageFromFile } =
  await import('./placeholders')

const broken = () => new File(['<svg><g></svg>'], 'broken.svg', { type: 'image/svg+xml' })
const good = () =>
  new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>'], 'good.svg', {
    type: 'image/svg+xml',
  })

/** a page with an empty placeholder and a picture */
function load() {
  const doc = createDocument({ width: 800, height: 600 })
  const placeholder = createImage({ id: 'empty', src: '' })
  const picture = createImage({ id: 'full', src: 'data:image/png;base64,AAAA', naturalAspect: 1 })
  doc.pages[0]!.elements.push(placeholder, picture)
  editor.loadDoc(doc)
}
const image = (id: string) =>
  editor.doc.pages[0]!.elements.find((el): el is ImageElement => el.id === id)!

/** read through a call: an assignment above must not narrow it */
const toastMessage = () => lastToast()?.text

afterEach(() => {
  clearToast()
  picked.file = null
})

describe('could not import on Replace image and a placeholder', () => {
  it('a picture that cannot be read shows the could-not-import toast on Replace image and a placeholder', async () => {
    load()
    expect(await replaceImageFromFile(['full'], broken())).toBe(false)
    expect(toastMessage()).toBe('Could not import broken.svg')
    expect(image('full').src).toBe('data:image/png;base64,AAAA')

    clearToast()
    picked.file = broken()
    await pickAndFillImage('empty')
    expect(toastMessage()).toBe('Could not import broken.svg')
    expect(image('empty').src).toBe('')

    // a readable one goes in, on both paths, with no toast
    clearToast()
    expect(await replaceImageFromFile(['full'], good())).toBe(true)
    expect(image('full').src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(image('full').naturalAspect).toBe(2)
    picked.file = good()
    await pickAndFillImage('empty')
    expect(image('empty').src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(toastMessage()).toBeUndefined()
  })
})

// docs/spec/video.md, 11, Slots
describe('a slot filled with a video', () => {
  it('a video dropped on a slot becomes a video element in place in one undo step', async () => {
    const doc = createDocument({ width: 800, height: 600 })
    const slot = createImage({
      id: 'slot',
      src: '',
      slot: 'video',
      x: 40,
      y: 50,
      width: 320,
      height: 180,
      time: { start: 200, end: 1800 },
    })
    doc.pages[0]!.elements.push(createImage({ id: 'before' }), slot)
    editor.loadDoc(doc)
    const before = editor.doc
    await fillImageFromFile('slot', new File(['x'], 'clip.mp4', { type: 'video/mp4' }))
    const els = editor.doc.pages[0]!.elements
    expect(els.map((e) => e.id)).toEqual(['before', 'slot'])
    expect(els[1]).toMatchObject({
      type: 'media',
      kind: 'video',
      x: 40,
      y: 50,
      width: 320,
      height: 180,
      time: { start: 200, end: 1800 },
      poster: 'data:image/jpeg;base64,BB',
      duration: 5000,
      fit: 'cover',
    })
    editor.undo()
    expect(editor.doc).toBe(before)
    await expect(
      fillImageFromFile('slot', new File(['x'], 'broken.mp4', { type: 'video/mp4' })),
    ).rejects.toThrow()
    expect(editor.doc).toBe(before)
  })

  it('a video whose frame is gone, or filled, before it is read is a new video of that page', async () => {
    const photo = 'data:image/png;base64,AA'
    for (const change of [
      () => editor.deleteElements(['slot']),
      () => editor.setImageSource(['slot'], photo, 1),
    ])
      for (const at of [undefined, { x: 300, y: 200 }]) {
        const doc = createDocument({ width: 800, height: 600 })
        doc.pages[0]!.elements.push(createImage({ id: 'slot', src: '', slot: 'video' }))
        editor.loadDoc(doc)
        const clip = new File(['x'], 'clip.mp4', { type: 'video/mp4' })
        const reading = fillImageFromFile('slot', clip, at)
        change()
        const left = editor.doc.pages[0]!.elements
        editor.addPage()
        await reading
        const els = editor.doc.pages[0]!.elements
        expect(els.slice(0, -1)).toEqual(left)
        const added = els.at(-1)!
        expect(added).toMatchObject({ type: 'media', kind: 'video', duration: 5000 })
        if (at) expect([added.x + added.width / 2, added.y + added.height / 2]).toEqual([300, 200])
        expect(editor.page.elements).toEqual([])
      }
  })

  it('a sample slot is replaced in place', async () => {
    const doc = createDocument({ width: 800, height: 600 })
    const sample = { src: 'data:image/png;base64,AA', slot: 'video' as const, picture: 'x.webp' }
    doc.pages[0]!.elements.push(
      createImage({ id: 'a', ...sample }),
      createImage({ id: 'b', ...sample, time: { start: 0, end: 900 } }),
    )
    editor.loadDoc(doc)
    expect(isImagePlaceholder(image('a'))).toBe(true)
    await fillImageFromFile('a', good())
    expect(image('a').src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(image('a')).toMatchObject({ slot: undefined })
    expect(image('a').picture).toBeUndefined()
    await fillImageFromFile('b', new File(['x'], 'clip.mp4', { type: 'video/mp4' }))
    expect(editor.doc.pages[0]!.elements[1]).toMatchObject({
      id: 'b',
      type: 'media',
      fit: 'cover',
      time: { start: 0, end: 900 },
    })
  })
})
