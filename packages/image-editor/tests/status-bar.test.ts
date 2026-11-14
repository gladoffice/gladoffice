// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Zoom on open and the status bar (docs/spec/image-editor.md, Document › Zoom and pan;
// owner decision 2026-11-14, #17): a small picture opens zoomed in, the percentage sets
// 100 % and the selection's size shows while there is one.
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import ImageEditor from '../src/ImageEditor.svelte'
import { fit } from '../src/view'
import { boxMask, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('zoom on open', () => {
  it('a small picture fits at a whole zoom up to 800 %', () => {
    // a 16 × 16 icon in a 1191 × 718 area: 41 times would fit, 8 is the most
    expect(fit(16, 16, 1191, 718, 24, 8).zoom).toBe(8)
    // 100 × 100 in 400 × 300: 2.52 times fits, so 200 %, centred
    const v = fit(100, 100, 400, 300, 24, 8)
    expect(v.zoom).toBe(2)
    expect([v.x, v.y]).toEqual([100, 50])
  })

  it('a picture that fits at 100 % but not at 200 % opens at 100 %', () => {
    expect(fit(600, 400, 1191, 718, 24, 8).zoom).toBe(1)
    expect(fit(1000, 500, 548, 548, 24, 8).zoom).toBe(0.5)
    // without a higher limit, the fit never goes above 100 %
    expect(fit(16, 16, 1191, 718).zoom).toBe(1)
  })
})

function open(selection?: Uint8Array) {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  if (selection) doc.selection = selection
  const result = render(ImageEditor, { props: { doc, lang: () => 'en', packs: [] } })
  const root = result.container.querySelector<HTMLElement>('[data-image-editor]')!
  return { doc, root }
}

describe('status bar', () => {
  it('the percentage sets 100 %', async () => {
    const { root } = open()
    const zoom = root.querySelector<HTMLButtonElement>('[data-pe-zoom]')!
    // the editor's own open: 40 × 30 in 400 × 300 zooms in to 800 %
    expect(zoom.tagName).toBe('BUTTON')
    expect(zoom.textContent).toBe('800%')
    await fireEvent.click(zoom)
    expect(zoom.textContent).toBe('100%')
  })

  it("the status bar shows the selection's size while there is one", async () => {
    const { root, doc } = open()
    const readout = () => root.querySelector('[data-pe-selection-size]')?.textContent ?? null
    expect(readout()).toBeNull()
    doc.selection = boxMask(40, 30, [2, 3, 14, 11])
    doc.onChange?.()
    await vi.waitFor(() => expect(readout()).toBe('Selection 12 × 8 px'))
    doc.selection = null
    doc.onChange?.()
    await vi.waitFor(() => expect(readout()).toBeNull())
  })
})
