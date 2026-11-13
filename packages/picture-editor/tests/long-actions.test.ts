// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Long actions in the Image editor (docs/spec/shell.md, Long actions; docs/spec/picture-editor.md):
// the message shows and paints before the heavy work, and stays until it is done.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { boxMask, mountEditor, press, stubBrowser } from './harness'

const seen: Record<string, string> = {}
let notice = () => ''

vi.mock('@gladoffice/cutout', () => ({
  openRemoveBackground: async () => {
    return { pixels: { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4) } }
  },
}))
// content-aware fill: 40 % done, then held until the test lets it go or it is cancelled;
// only a fill that finishes writes the layer
let release = () => {}
let fills = 0
vi.mock('../src/patch', () => ({
  fillSelection: async (
    p: { data: Uint8ClampedArray },
    _mask: unknown,
    _fill: unknown,
    _margin: unknown,
    onProgress?: (share: number) => void,
    signal?: AbortSignal,
  ) => {
    fills++
    onProgress?.(0.4)
    await new Promise<void>((resolve, reject) => {
      release = resolve
      signal?.addEventListener('abort', () => reject(signal.reason))
    })
    onProgress?.(1)
    p.data[0] = 77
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

  it('content-aware fill shows its share done', async () => {
    const { doc, $ } = mountEditor()
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    await fireEvent.click($('[data-pe-select-menu]')!)
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    expect($('.pe-notice')!.hidden).toBe(false)
    release()
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['contentAwareFill']))
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
  })

  it('Cancel stops a content-aware fill and leaves the layer and history unchanged', async () => {
    const { doc, $ } = mountEditor()
    doc.edit('brush', (p) => p.data.fill(9, 0, 4))
    const before = new Uint8ClampedArray(doc.layer.pixels.data)
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    await fireEvent.click($('[data-pe-select-menu]')!)
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    const cancel = $('[data-pe-long-cancel]')!
    expect(cancel.textContent?.trim()).toBe('Cancel')
    await fireEvent.click(cancel)
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect($('[data-pe-long-cancel]')).toBeNull()
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
    expect(doc.history.position).toBe(1)
    expect(doc.layer.pixels.data).toEqual(before)
    // the next Undo undoes the step before, as if no fill had run
    await fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, bubbles: true })
    expect(doc.history.position).toBe(0)
  })

  it('Escape stops a content-aware fill and records no step', async () => {
    const { doc, $ } = mountEditor()
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    await fireEvent.click($('[data-pe-select-menu]')!)
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    await fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true })
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect(doc.history.steps).toEqual([])
    // the selection stays: Escape stopped the fill only
    expect(doc.selection).not.toBeNull()
  })

  it('Undo does nothing while a content-aware fill runs', async () => {
    const { doc, $ } = mountEditor()
    doc.edit('brush', (p) => p.data.fill(9, 0, 4))
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    await fireEvent.click($('[data-pe-select-menu]')!)
    await fireEvent.click($('[data-pe-menu-fill]')!)
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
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

  it('Enter while a content-aware fill runs starts no second fill', async () => {
    const { doc, $ } = mountEditor({ packs: [] })
    doc.edit('brush', (p) => p.data.fill(9, 0, 4))
    await press('J', { shiftKey: true })
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    fills = 0
    await press('Enter')
    await waitFor(() => expect($('.pe-notice')!.textContent).toBe('Filling… 40%'))
    await press('Enter')
    await new Promise((r) => setTimeout(r, 20))
    expect(fills).toBe(1)
    expect($('[data-pe-long-cancel]')).not.toBeNull()
    await press('Escape')
    await waitFor(() => expect($('.pe-notice')!.hidden).toBe(true))
    expect($('[data-pe-long-cancel]')).toBeNull()
    expect(doc.history.steps.map((s) => s.label)).toEqual(['brush'])
    expect(doc.layer.pixels.data[0]).toBe(9)
  })
})
