// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shape toolbar's Image or texture fill (docs/spec/editors.md, Picture and texture
// fill): insert a picture, fill, stretch or tile it, its transparency, and remove it, each undoable.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ShapeElement } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import PictureFillPopover from './PictureFillPopover.svelte'

const PICTURE = 'data:image/png;base64,iVBORw0KGgo='
vi.mock('../picture', async (original) => ({
  ...(await original<object>()),
  readPicture: async (file: File | undefined) => (file ? PICTURE : null),
  // the picture's own size, as the browser would read it
  naturalTile: async () => ({ width: 20, height: 10 }),
}))

afterEach(() => document.body.replaceChildren())

const shape = () => editor.doc.pages[0]!.elements[0] as ShapeElement

async function openFill() {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [createShape({ id: 's', fill: '#336699' })]
  editor.loadDoc(doc)
  editor.select(['s'])
  const view = render(PictureFillPopover, { props: { els: [shape()], ids: ['s'] } })
  flushSync()
  /** the toolbar passes the selection again after each change */
  const refresh = async () => {
    await view.rerender({ els: [shape()], ids: ['s'] })
    await tick()
  }
  await fireEvent.click(
    document.querySelector('[data-command="toolbar.picture-fill.Image or texture fill"]')!,
  )
  await tick()
  const panel = () => document.querySelector<HTMLElement>('[data-picture-fill]')!
  /** a control by its coverage id, `toolbar.picture-fill.<name>` (docs/testing/coverage.md) */
  const button = (name: string) =>
    panel().querySelector<HTMLButtonElement>(
      `button[data-command="toolbar.picture-fill.${name}"]`,
    ) ?? undefined
  const fileInput = () =>
    panel().querySelector<HTMLInputElement>(
      'input[data-command="toolbar.picture-fill.Insert image"]',
    )!
  const insert = async () => {
    const input = fileInput()
    const file = new File(['png'], 'photo.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await fireEvent.change(input)
    await vi.waitFor(() => expect(shape().fillImage).toBeDefined())
    await refresh()
  }
  return { panel, button, refresh, insert, fileInput, view }
}

it('Image or texture fill opens the picture fill, with Insert image and nothing to remove yet', async () => {
  const { panel, button } = await openFill()
  expect(panel()).not.toBeNull()
  expect(button('Insert image')).toBeDefined()
  expect(button('Remove image')).toBeUndefined()
  expect(button('Stretch')).toBeUndefined()
})

it('Insert image fills the shape with the picked picture (Fill), in one undo step', async () => {
  const { insert, button, fileInput } = await openFill()
  // the button opens the file picker
  const input = fileInput()
  const picker = vi.spyOn(input, 'click').mockImplementation(() => {})
  await fireEvent.click(button('Insert image')!)
  expect(picker).toHaveBeenCalled()
  await insert()
  expect(shape().fillImage).toEqual({ src: PICTURE, mode: 'fill' })
  // the fill colour stays under the picture
  expect(shape().fill).toBe('#336699')
  editor.undo()
  expect(shape().fillImage).toBeUndefined()
})

it('Tile repeats the picture at its own size, Stretch fits it again', async () => {
  const { insert, button, refresh } = await openFill()
  await insert()
  await fireEvent.click(button('Tile')!)
  await vi.waitFor(() => expect(shape().fillImage?.mode).toBe('tile'))
  expect(shape().fillImage).toEqual({ src: PICTURE, mode: 'tile', tile: { width: 20, height: 10 } })
  await refresh()
  expect(button('Tile')!.getAttribute('aria-pressed')).toBe('true')
  await fireEvent.click(button('Stretch')!)
  await vi.waitFor(() => expect(shape().fillImage?.mode).toBe('stretch'))
  expect(shape().fillImage).toEqual({ src: PICTURE, mode: 'stretch' })
  editor.undo()
  expect(shape().fillImage?.mode).toBe('tile')
})

it('a shape picture offers Fill, Stretch and Tile in that order', async () => {
  const { insert, button, panel, refresh } = await openFill()
  await insert()
  const ids = [...panel().querySelectorAll('button[data-command]')]
    .map((b) => b.getAttribute('data-command')!.replace('toolbar.picture-fill.', ''))
    .filter((id) => ['Fill|picture covers the page', 'Stretch', 'Tile'].includes(id))
  expect(ids).toEqual(['Fill|picture covers the page', 'Stretch', 'Tile'])
  expect(button('Fill|picture covers the page')!.textContent?.trim()).toBe('Fill')
  expect(button('Fill|picture covers the page')!.getAttribute('aria-pressed')).toBe('true')
  await fireEvent.click(button('Stretch')!)
  await vi.waitFor(() => expect(shape().fillImage?.mode).toBe('stretch'))
  await refresh()
  await fireEvent.click(button('Fill|picture covers the page')!)
  await vi.waitFor(() => expect(shape().fillImage).toEqual({ src: PICTURE, mode: 'fill' }))
})

it('a shape saved as stretch keeps stretch when its picture is replaced', async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [
    createShape({
      id: 's',
      fill: '#336699',
      fillImage: { src: 'data:image/png;base64,AA==', mode: 'stretch' },
    }),
  ]
  editor.loadDoc(doc)
  editor.select(['s'])
  render(PictureFillPopover, { props: { els: [shape()], ids: ['s'] } })
  flushSync()
  await fireEvent.click(
    document.querySelector('[data-command="toolbar.picture-fill.Image or texture fill"]')!,
  )
  await tick()
  const input = document.querySelector<HTMLInputElement>('[data-picture-fill-file]')!
  const file = new File(['png'], 'photo.png', { type: 'image/png' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await fireEvent.change(input)
  await vi.waitFor(() => expect(shape().fillImage).toEqual({ src: PICTURE, mode: 'stretch' }))
})

it('Transparency sets how much of the picture shows through, one undo step a drag', async () => {
  const { insert, panel } = await openFill()
  await insert()
  const range = panel().querySelector<HTMLInputElement>(
    '[data-command="toolbar.picture-fill.Transparency"]',
  )!
  await fireEvent.pointerDown(range)
  for (const value of ['20', '40', '60']) await fireEvent.input(range, { target: { value } })
  await fireEvent.pointerUp(range)
  await fireEvent.change(range)
  expect(shape().fillImage?.transparency).toBe(0.6)
  editor.undo()
  expect(shape().fillImage).toEqual({ src: PICTURE, mode: 'fill' })
})

it('Remove image takes the picture off and leaves the fill colour', async () => {
  const { insert, button } = await openFill()
  await insert()
  await fireEvent.click(button('Remove image')!)
  expect(shape().fillImage).toBeUndefined()
  expect(shape().fill).toBe('#336699')
  editor.undo()
  expect(shape().fillImage?.src).toBe(PICTURE)
})

it('a picture that is read after another shape was selected fills the shape it was picked for', async () => {
  const { fileInput, view } = await openFill()
  const other = createShape({ id: 'other', fill: '#336699' })
  editor.addElements([other])
  const input = fileInput()
  const file = new File(['png'], 'photo.png', { type: 'image/png' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  void view.rerender({ els: [other], ids: ['other'] })
  flushSync()
  await vi.waitFor(() =>
    expect(editor.page.elements.map((el) => !!(el as ShapeElement).fillImage)).toContain(true),
  )
  expect(editor.page.elements.map((el) => !!(el as ShapeElement).fillImage)).toEqual([true, false])
})
