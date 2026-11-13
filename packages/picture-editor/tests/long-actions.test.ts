// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Long actions in the Image editor (docs/spec/shell.md, Long actions; docs/spec/picture-editor.md):
// the message shows and paints before the heavy work, and stays until it is done.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountEditor, stubBrowser } from './harness'

const seen: Record<string, string> = {}
let notice = () => ''

vi.mock('@gladoffice/cutout', () => ({
  openRemoveBackground: async () => {
    return { pixels: { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4) } }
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
    await fireEvent.click($('[data-pe-remove-background]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['removeBackground']))
    // before the layer is encoded for the dialog, and while the cut-out is applied
    expect(seen.encode).toBe('Removing the background…')
    expect(seen.apply).toBe('Removing the background…')
    await waitFor(() => expect(notice()).toBe(''))
  })
})
