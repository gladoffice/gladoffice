// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Remove Background (docs/spec/editors.md, Remove Background): the artboard's side of the
// shared dialog.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

const shared = vi.hoisted(() => ({ openRemoveBackground: vi.fn() }))
vi.mock('@gladoffice/cutout', () => shared)
const imageEditor = vi.hoisted(() => ({ openImageEditor: vi.fn(), upscalePicture: vi.fn() }))
vi.mock('@gladoffice/image-editor', () => imageEditor)

import { editor, findElement } from '../../store/editorStore.svelte'
import { createDocument, createImage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import { overlays } from '../overlays.svelte'
import { openCanvasMenu } from '../canvas/contextMenu'
import RemoveBackgroundDialog from './RemoveBackgroundDialog.svelte'
import { loadLazyParts } from '../lazy-parts'
import { clearToast, lastToast } from '../../../dev/src/toasts'

// the dialogs and panels load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts())

afterEach(() => {
  ui.dialog = null
  shared.openRemoveBackground.mockReset()
  imageEditor.openImageEditor.mockReset()
  imageEditor.upscalePicture.mockReset()
  overlays.menu = null
  clearToast()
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

it('Smart Upscale shows its progress and replaces the picture in one undo step', async () => {
  let done!: (result: { blob: Blob } | { failed: string }) => void
  const start = async () => {
    imageEditor.upscalePicture.mockReturnValueOnce(new Promise((resolve) => (done = resolve)))
    ui.dialog = 'upscale-picture'
    flushSync()
    await vi.waitFor(() => expect(imageEditor.upscalePicture).toHaveBeenCalled())
    const options = imageEditor.upscalePicture.mock.lastCall![0] as {
      signal: AbortSignal
      onProgress(text: string): void
    }
    // nothing over the model's own dialog
    expect(document.querySelector('[data-upscale-progress]')).toBeNull()
    options.onProgress('Upscaling… 3 of 12')
    flushSync()
    expect(document.querySelector('[data-upscale-progress]')!.textContent).toBe(
      'Upscaling… 3 of 12',
    )
    return options
  }
  withPicture()
  render(RemoveBackgroundDialog)
  await start()
  done({ blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }) })
  await vi.waitFor(() => expect(src()).toBe('data:image/png;base64,AQID'))
  expect(ui.dialog).toBe(null)
  editor.undo()
  expect(src()).toBe('data:image/png;base64,AA==')

  // Cancel stops the job, whose late answer changes nothing
  imageEditor.upscalePicture.mockReset()
  const { signal } = await start()
  document.querySelector<HTMLElement>('[data-upscale-cancel]')!.click()
  flushSync()
  expect(signal.aborted).toBe(true)
  expect(ui.dialog).toBe(null)
  done({ blob: new Blob([new Uint8Array([9])]) })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(src()).toBe('data:image/png;base64,AA==')

  // a model that cannot run says why
  imageEditor.upscalePicture.mockReset()
  await start()
  done({ failed: 'Upscale does not work on this device.' })
  await vi.waitFor(() => expect(lastToast()?.text).toBe('Upscale does not work on this device.'))
  expect(ui.dialog).toBe(null)
  expect(src()).toBe('data:image/png;base64,AA==')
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
  imageEditor.openImageEditor.mockResolvedValueOnce(null)
  rightClick('Edit image')
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
  expect(src()).toBe('data:image/png;base64,AA==')
  // Apply replaces the picture
  imageEditor.openImageEditor.mockResolvedValueOnce({
    blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
    width: 1,
    height: 1,
  })
  rightClick('Edit image')
  await vi.waitFor(() => expect(src()).toBe('data:image/png;base64,AQID'))
  expect(imageEditor.openImageEditor).toHaveBeenLastCalledWith(
    expect.objectContaining({ src: 'data:image/png;base64,AA==' }),
  )
  expect(ui.dialog).toBe(null)
  editor.undo()
  expect(src()).toBe('data:image/png;base64,AA==')
  // closing the editor aborts it
  imageEditor.openImageEditor.mockReturnValueOnce(new Promise(() => {}))
  rightClick('Edit image')
  await vi.waitFor(() => expect(imageEditor.openImageEditor).toHaveBeenCalledTimes(3))
  const { signal } = imageEditor.openImageEditor.mock.calls[2]![0] as { signal: AbortSignal }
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
  expect(menuItem('Edit image in a new tab')).toBeUndefined()
  imageEditor.openImageEditor.mockResolvedValueOnce(null)
  menuItem('Edit image')!.onClick()
  flushSync()
  await vi.waitFor(() => expect(ui.dialog).toBe(null))
  expect(imageEditor.openImageEditor.mock.calls[0]![0]).not.toHaveProperty('openInTab')

  const openLinked = vi.fn()
  linkHost.openLinked = openLinked
  try {
    // the menu entry: the picture as it is in the design
    menuItem('Edit image in a new tab')!.onClick()
    await vi.waitFor(() => expect(openLinked).toHaveBeenCalledTimes(1))
    expect(openLinked.mock.calls[0]![1]).toMatchObject({ label: 'Image.png' })
    // the modal's Open in a new tab: its picture and changes, and the design is unchanged
    imageEditor.openImageEditor.mockResolvedValueOnce({
      blob: new Blob([new Uint8Array([7])], { type: 'image/png' }),
      width: 1,
      height: 1,
      newTab: true,
      unsaved: true,
    })
    menuItem('Edit image')!.onClick()
    flushSync()
    await vi.waitFor(() => expect(openLinked).toHaveBeenCalledTimes(2))
    expect(imageEditor.openImageEditor).toHaveBeenLastCalledWith(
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

it('Remove background or Edit image whose code cannot load says so and gives the keys back', async () => {
  withPicture()
  render(RemoveBackgroundDialog)
  const offline = new TypeError('Failed to fetch dynamically imported module')
  shared.openRemoveBackground.mockRejectedValue(offline)
  imageEditor.openImageEditor.mockRejectedValue(offline)
  for (const kind of ['remove-background', 'edit-picture'] as const) {
    clearToast()
    ui.dialog = kind
    flushSync()
    await vi.waitFor(() =>
      expect(lastToast()?.text).toBe(
        'The image could not be edited. Check your connection and try again.',
      ),
    )
    // the shortcuts wait while a dialog is named
    expect(ui.dialog).toBe(null)
  }
  expect(src()).toBe('data:image/png;base64,AA==')
})
