// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Long actions in the Image editor (docs/spec/shell.md, Long actions; docs/spec/picture-editor.md):
// the message shows and paints before the heavy work, and stays until it is done.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { boxMask, mountEditor, stubBrowser } from './harness'

const seen: Record<string, string> = {}
let notice = () => ''

vi.mock('@gladoffice/cutout', () => ({
  openRemoveBackground: async () => {
    return { pixels: { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4) } }
  },
}))
// content-aware fill: three pyramid levels, the second one held until the test lets it go
let release = () => {}
vi.mock('../src/patch', () => ({
  fillSelection: async (_p: unknown, _mask: unknown, _fill: unknown, _margin: unknown, onProgress?: (n: number, total: number) => void) => {
    onProgress?.(1, 3)
    onProgress?.(2, 3)
    await new Promise<void>((resolve) => (release = resolve))
    onProgress?.(3, 3)
    return true
  },
}))
vi.mock('../src/cutout', () => ({
  applyAlpha: () => {
    seen.apply = notice()
  },
}))

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('long actions', () => {
  it('remove background says so before its dialog and after Apply', async () => {
    const { doc, $ } = mountEditor()
    notice = () => $('.pe-notice')?.textContent ?? ''
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (done: BlobCallback) {
      seen.encode = notice()
      done(new Blob([new Uint8Array([1])], { type: 'image/png' }))
    })
    await fireEvent.click($('[data-pe-image-menu]')!)
    // it opens a dialog, so its row ends in an ellipsis
    expect($('[data-pe-remove-background]')!.textContent).toContain('Remove background…')
    await fireEvent.click($('[data-pe-remove-background]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['removeBackground']))
    // before the layer is encoded for the dialog, and while the cut-out is applied
    expect(seen.encode).toBe('Removing the background…')
    expect(seen.apply).toBe('Removing the background…')
    await waitFor(() => expect(notice()).toBe(''))
  })

  it('the notice is a live region that is there before its first message', () => {
    const { $ } = mountEditor()
    const status = $('.pe-notice')!
    expect(status.getAttribute('role')).toBe('status')
    expect(status.hidden).toBe(true)
  })

  it('content-aware fill shows its step', async () => {
    const { doc, $ } = mountEditor()
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    await fireEvent.click($('[data-pe-select-menu]')!)
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 2 of 3'))
    expect($('.pe-notice')!.hidden).toBe(false)
    release()
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['contentAwareFill']))
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
  })

  it('Undo does nothing while a content-aware fill runs', async () => {
    const { doc, $ } = mountEditor()
    doc.edit('brush', (p) => p.data.fill(9, 0, 4))
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    await fireEvent.click($('[data-pe-select-menu]')!)
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 2 of 3'))
    // neither the keys nor the Edit menu undo the step before the fill
    await fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, bubbles: true })
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
    expect(doc.layer.pixels.data[0]).toBe(9)
    await fireEvent.click($('[data-pe-edit-menu]')!)
    expect(document.querySelector<HTMLButtonElement>('[data-pe-menu="edit"] [data-pe-undo]')!.disabled).toBe(true)
    release()
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['brush', 'contentAwareFill']))
    expect(doc.history.position).toBe(2)
  })
})
