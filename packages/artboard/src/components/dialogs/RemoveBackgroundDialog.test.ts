// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Remove Background (docs/spec/editors.md, Remove Background): the artboard's side of the
// shared dialog.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'

const shared = vi.hoisted(() => ({ openRemoveBackground: vi.fn() }))
vi.mock('@gladoffice/cutout', () => shared)
const pictureEditor = vi.hoisted(() => ({ openPictureEditor: vi.fn() }))
vi.mock('@gladoffice/picture-editor', () => pictureEditor)

import { editor, findElement } from '../../store/editorStore.svelte'
import { createDocument, createImage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import { overlays } from '../overlays.svelte'
import { openCanvasMenu } from '../canvas/contextMenu'
import RemoveBackgroundDialog from './RemoveBackgroundDialog.svelte'

afterEach(() => {
  ui.dialog = null
  shared.openRemoveBackground.mockReset()
  pictureEditor.openPictureEditor.mockReset()
  overlays.menu = null
  document.body.replaceChildren()
})

function withPicture() {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = [createImage({ id: 'pic', src: 'data:image/png;base64,AA==' })]
  editor.loadDoc(doc)
  editor.select(['pic'])
}
const src = () => (findElement(editor.page, 'pic') as { src: string }).src

it('applies the cut-out picture as one undoable change', async () => {
  shared.openRemoveBackground.mockResolvedValue({ dataUrl: 'data:image/png;base64,CUT' })
  withPicture()
  render(RemoveBackgroundDialog)
  ui.dialog = 'remove-background'
  flushSync()
  expect(shared.openRemoveBackground).toHaveBeenCalledWith(
    expect.objectContaining({ src: 'data:image/png;base64,AA==' }),
  )
  await vi.waitFor(() => expect(src()).toBe('data:image/png;base64,CUT'))
  expect(ui.dialog).toBe(null)
  editor.undo()
  expect(src()).toBe('data:image/png;base64,AA==')
})

it('a cancelled dialog changes nothing, and one the editor closes is aborted', async () => {
  shared.openRemoveBackground.mockResolvedValue(null)
  withPicture()
  render(RemoveBackgroundDialog)
  ui.dialog = 'remove-background'
  flushSync()
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
  expect(src()).toBe('data:image/png;base64,AA==')

  shared.openRemoveBackground.mockReturnValue(new Promise(() => {}))
  ui.dialog = 'remove-background'
  flushSync()
  const { signal } = shared.openRemoveBackground.mock.calls[1]![0] as { signal: AbortSignal }
  ui.dialog = null
  flushSync()
  expect(signal.aborted).toBe(true)
})

it('artboard picture right-click edits the picture as one undoable change', async () => {
  const rightClick = (label: string) => {
    openCanvasMenu(10, 10, 'pic')
    const item = overlays.menu!.items.find(
      (entry) => typeof entry === 'object' && 'label' in entry && entry.label === label,
    ) as { onClick: () => void } | undefined
    expect(item).toBeDefined()
    item!.onClick()
    flushSync()
  }
  withPicture()
  render(RemoveBackgroundDialog)
  // Cancel changes nothing
  pictureEditor.openPictureEditor.mockResolvedValueOnce(null)
  rightClick('Edit picture')
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
  expect(src()).toBe('data:image/png;base64,AA==')
  // Apply replaces the picture
  pictureEditor.openPictureEditor.mockResolvedValueOnce({
    blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
    width: 1,
    height: 1,
  })
  rightClick('Edit picture')
  await vi.waitFor(() => expect(src()).toBe('data:image/png;base64,AQID'))
  expect(pictureEditor.openPictureEditor).toHaveBeenLastCalledWith(
    expect.objectContaining({ src: 'data:image/png;base64,AA==' }),
  )
  expect(ui.dialog).toBe(null)
  editor.undo()
  expect(src()).toBe('data:image/png;base64,AA==')
  // closing the editor aborts it
  pictureEditor.openPictureEditor.mockReturnValueOnce(new Promise(() => {}))
  rightClick('Edit picture')
  await vi.waitFor(() => expect(pictureEditor.openPictureEditor).toHaveBeenCalledTimes(3))
  const { signal } = pictureEditor.openPictureEditor.mock.calls[2]![0] as { signal: AbortSignal }
  ui.dialog = null
  flushSync()
  expect(signal.aborted).toBe(true)
})

it('Edit picture opens the picture in a linked tab from the menu and from the modal', async () => {
  const { linkHost } = await import('../../media/link-host')
  const menuItem = (label: string) => {
    openCanvasMenu(10, 10, 'pic')
    return overlays.menu!.items.find(
      (entry) => typeof entry === 'object' && 'label' in entry && entry.label === label,
    ) as { onClick: () => void } | undefined
  }
  withPicture()
  render(RemoveBackgroundDialog)
  // without linked tabs in the host: no entry, and the modal shows no button
  expect(menuItem('Edit picture in a new tab')).toBeUndefined()
  pictureEditor.openPictureEditor.mockResolvedValueOnce(null)
  menuItem('Edit picture')!.onClick()
  flushSync()
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
  expect(pictureEditor.openPictureEditor.mock.calls[0]![0]).not.toHaveProperty('openInTab')

  const openLinked = vi.fn()
  linkHost.openLinked = openLinked
  try {
    // the menu entry: the picture as it is in the design
    menuItem('Edit picture in a new tab')!.onClick()
    await vi.waitFor(() => expect(openLinked).toHaveBeenCalledTimes(1))
    expect(openLinked.mock.calls[0]![1]).toMatchObject({ label: 'Picture.png' })
    // the modal's Open in a new tab: its picture and changes, and the design is unchanged
    pictureEditor.openPictureEditor.mockResolvedValueOnce({
      blob: new Blob([new Uint8Array([7])], { type: 'image/png' }),
      width: 1,
      height: 1,
      newTab: true,
      unsaved: true,
    })
    menuItem('Edit picture')!.onClick()
    flushSync()
    await vi.waitFor(() => expect(openLinked).toHaveBeenCalledTimes(2))
    expect(pictureEditor.openPictureEditor).toHaveBeenLastCalledWith(
      expect.objectContaining({ openInTab: 'Open in a new tab' }),
    )
    expect([...(openLinked.mock.calls[1]![0] as { bytes: Uint8Array }).bytes]).toEqual([7])
    expect(openLinked.mock.calls[1]![1]).toMatchObject({ unsaved: true })
    await vi.waitFor(() => expect(ui.dialog).toBe(null))
    expect(src()).toBe('data:image/png;base64,AA==')
  } finally {
    linkHost.openLinked = undefined
  }
})
