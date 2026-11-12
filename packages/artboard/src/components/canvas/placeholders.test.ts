// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A picture file that cannot be read shows "Could not import {name}" on every path
// (docs/spec/svg-editor.md, Artwork in Design and Video, Placing): here Replace image and a
// placeholder's file picker.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ImageElement } from '../../types'
import { createDocument, createImage } from '../../utils/factory'
import { overlays } from '../overlays.svelte'

const picked = vi.hoisted(() => ({ file: null as File | null }))
vi.mock('../../export/images', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../export/images')>()),
  pickImageFile: async () => picked.file,
}))

const { pickAndFillImage, replaceImageFromFile } = await import('./placeholders')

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
const toastMessage = () => overlays.toast?.message

afterEach(() => {
  overlays.toast = null
  picked.file = null
})

describe('could not import on Replace image and a placeholder', () => {
  it('a picture that cannot be read shows the could-not-import toast on Replace image and a placeholder', async () => {
    load()
    expect(await replaceImageFromFile(['full'], broken())).toBe(false)
    expect(toastMessage()).toBe('Could not import broken.svg')
    expect(image('full').src).toBe('data:image/png;base64,AAAA')

    overlays.toast = null
    picked.file = broken()
    await pickAndFillImage('empty')
    expect(toastMessage()).toBe('Could not import broken.svg')
    expect(image('empty').src).toBe('')

    // a readable one goes in, on both paths, with no toast
    overlays.toast = null
    expect(await replaceImageFromFile(['full'], good())).toBe(true)
    expect(image('full').src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(image('full').naturalAspect).toBe(2)
    picked.file = good()
    await pickAndFillImage('empty')
    expect(image('empty').src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(toastMessage()).toBeUndefined()
  })
})
