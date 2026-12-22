// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Zoom on open and the status bar (docs/spec/image-editor.md, Document › Zoom and pan;
// owner decision 2026-11-14, #17; owner request 2026-11-20): a small picture opens zoomed
// in, Fit width fills the width, the zoom group and the selection's size show.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import ImageEditor from '../src/ImageEditor.svelte'
import { fit } from '../src/view'
import { mountEditor, press, solid, stubBrowser } from './harness'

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

  it("the canvas takes its size from the size observer's entry", async () => {
    // a layout read in the callback answers 400 × 300; the entry says 800 × 600
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private callback: (entries: unknown[]) => void) {}
        observe(target: Element) {
          this.callback([{ target, contentRect: { width: 800, height: 600 } }])
        }
        disconnect() {}
      },
    )
    const { $ } = mountEditor()
    const canvas = $<HTMLCanvasElement>('.pe-viewport canvas')!
    await waitFor(() => expect([canvas.width, canvas.height]).toEqual([800, 600]))
  })

  it('a picture that fits at 100 % but not at 200 % opens at 100 %', () => {
    expect(fit(600, 400, 1191, 718, 24, 8).zoom).toBe(1)
    expect(fit(1000, 500, 548, 548, 24, 8).zoom).toBe(0.5)
    // without a higher limit, the fit never goes above 100 %
    expect(fit(16, 16, 1191, 718).zoom).toBe(1)
  })

  it('fit width fills the width and starts a tall picture at its top', () => {
    // 400 × 2000 in 1000 × 600: the width fits at 2.38 times, so 200 %, from the top
    const v = fit(400, 2000, 1000, 600, 24, 8, true)
    expect(v.zoom).toBe(2)
    expect([v.x, v.y]).toEqual([100, 24])
    // a large picture: below 100 %, by its width alone
    const large = fit(4000, 1000, 1000, 600, 24, 8, true)
    expect(large.zoom).toBeCloseTo(952 / 4000)
    // it is no taller than the viewport now: centred, as a fitted page
    expect(large.y).toBeCloseTo((600 - 1000 * large.zoom) / 2)
    // Fit width & height of the tall one shows all of it
    expect(fit(400, 2000, 1000, 600, 24, 8).zoom).toBeCloseTo(552 / 2000)
  })
})

function open() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const result = render(ImageEditor, { props: { doc, lang: () => 'en', packs: [] } })
  const root = result.container.querySelector<HTMLElement>('[data-image-editor]')!
  return { root }
}

describe('status bar', () => {
  it("the status bar's zoom group reads keyboard shortcuts, Hand, Zoom, −, slider, +, percentage, Fit width and Fit width & height", async () => {
    const { root } = open()
    await vi.waitFor(() =>
      expect(root.querySelector('.pe-status [data-zoom-group]')).not.toBeNull(),
    )
    const controls = [
      ...root.querySelectorAll<HTMLElement>('.pe-status button, .pe-status [role="slider"]'),
    ].filter((c) => !c.hasAttribute('data-pe-layers-toggle'))
    expect(controls.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Keyboard shortcuts',
      'Hand',
      'Zoom tool',
      'Zoom out',
      'Zoom',
      'Zoom in',
      expect.stringMatching(/^Zoom level \d+%$/),
      'Fit width',
      'Fit width & height',
    ])
    // 10 % at the left end, 3200 % at the right, 100 % at the centre tick
    expect(controls[4]!.getAttribute('aria-valuemin')).toBe('10')
    expect(controls[4]!.getAttribute('aria-valuemax')).toBe('3200')
    expect(controls[7]!.title).toBe('Fit width (Ctrl+Alt+0)')
    expect(controls[8]!.title).toBe('Fit width & height (Ctrl+0)')
    // Hand and Zoom name their keys
    expect(controls[1]!.title).toBe('Hand (H)')
    expect(controls[2]!.title).toBe('Zoom tool (Z)')
  })

  it('the percentage takes a typed zoom within 10–3200 %', async () => {
    const { root } = open()
    await vi.waitFor(() => expect(root.querySelector('[data-zoom-percent]')).not.toBeNull())
    const percent = () => root.querySelector('[data-zoom-percent]')!.textContent!.trim()
    // the editor's own open: 40 × 30 in 400 × 300 zooms in to 800 %
    expect(percent()).toBe('800%')
    const type = async (value: string) => {
      await fireEvent.click(root.querySelector('[data-zoom-percent]')!)
      const field = await vi.waitFor(() =>
        root.querySelector<HTMLInputElement>('[data-zoom-percent-field]')!,
      )
      await fireEvent.input(field, { target: { value } })
      await fireEvent.keyDown(field, { key: 'Enter' })
    }
    await type('100')
    expect(percent()).toBe('100%')
    await type('5000')
    expect(percent()).toBe('3200%')
    await type('1')
    expect(percent()).toBe('10%')
  })

  it("the status bar shows the selection's size while there is one", async () => {
    const { root } = open()
    const readout = () => root.querySelector('[data-pe-selection-size]')?.textContent ?? null
    expect(readout()).toBeNull()
    await fireEvent.click(root.querySelector('[data-pe-tool="selectRect"]')!)
    const canvas = root.querySelector('[data-pe-canvas]')!
    const pointer = { pointerId: 1, button: 0, buttons: 1 }
    await fireEvent.pointerDown(canvas, { ...pointer, clientX: 56, clientY: 54 })
    await fireEvent.pointerMove(canvas, { ...pointer, clientX: 152, clientY: 118 })
    await fireEvent.pointerUp(canvas, { ...pointer, buttons: 0, clientX: 152, clientY: 118 })
    await vi.waitFor(() => expect(readout()).toBe('Selection 12 × 8 px'))
    await press('d', { ctrlKey: true }, root)
    await vi.waitFor(() => expect(readout()).toBeNull())
  })
})
