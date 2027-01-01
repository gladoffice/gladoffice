// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Edit image (docs/spec/image-editor.md, Edit picture) and a dialog opened inside it, such as
// Smart Upscale & Enhance's: Escape closes that dialog only, never the whole modal.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ImageModal from '../src/ImageModal.svelte'
import { solid, stubBrowser } from './harness'

vi.mock('../src/codec', async (original) => ({
  ...(await original<typeof import('../src/codec')>()),
  decode: async () => ({ pixels: solid(4, 3, [255, 0, 0, 255]), type: 'image/png' }),
}))

beforeEach(() => stubBrowser())
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('Escape in a dialog opened inside Edit image closes that dialog, not the modal', async () => {
  const onDone = vi.fn()
  const { container } = render(ImageModal, {
    props: { src: new Blob([]), lang: () => 'en', onDone },
  })
  const root = await waitFor(() => {
    const found = container.querySelector<HTMLElement>('[data-image-editor]')
    expect(found).not.toBeNull()
    return found!
  })
  // the inner dialog, as Smart Upscale & Enhance's: modal, with its own Escape on the window
  const inner = document.createElement('div')
  inner.setAttribute('role', 'dialog')
  inner.setAttribute('aria-modal', 'true')
  inner.innerHTML = '<button type="button">2×</button>'
  root.append(inner)
  const closed = vi.fn()
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closed()
  }
  window.addEventListener('keydown', onKey, true)
  try {
    inner.querySelector('button')!.focus()
    await fireEvent.keyDown(inner.querySelector('button')!, { key: 'Escape' })
    expect(closed).toHaveBeenCalledOnce()
    expect(onDone).not.toHaveBeenCalled()
    // once it is gone, Escape is the modal's again
    inner.remove()
    // but for one that cancels an input method's conversion
    await fireEvent.keyDown(root, { key: 'Escape', isComposing: true })
    expect(onDone).not.toHaveBeenCalled()
    await fireEvent.keyDown(root, { key: 'Escape' })
    expect(onDone).toHaveBeenCalledWith(null)
  } finally {
    window.removeEventListener('keydown', onKey, true)
  }
})
