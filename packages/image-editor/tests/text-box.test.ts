// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Text tool's box (docs/spec/image-editor.md, Tools › Text): it stays open while its
// options change, and the drawn text sits where the box showed it.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cssBaseline } from '../src/text/commit'
import { mountEditor, press, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** the editor with the Text tool and an open box holding `value`, its "ll" selected */
async function openBox(value = 'Hello') {
  const view = mountEditor()
  const { $ } = view
  await press('t')
  await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
  await fireEvent.pointerDown($('[data-pe-canvas]')!, { clientX: 190, clientY: 140, button: 0, buttons: 1, pointerId: 1 })
  const area = await waitFor(() => {
    const found = $<HTMLTextAreaElement>('[data-pe-text]')
    expect(found).not.toBeNull()
    return found!
  })
  area.value = value
  await fireEvent.input(area)
  area.setSelectionRange(2, 4)
  return { ...view, area }
}

describe('the text box', () => {
  it('a press on an options-bar control keeps the text box open with its selection', async () => {
    const { $, doc, area } = await openBox()
    const bold = $<HTMLInputElement>('[data-pe-options] input[type="checkbox"]')!
    await fireEvent.blur(area, { relatedTarget: bold })
    expect($('[data-pe-text]')).not.toBeNull()
    await fireEvent.click(bold)
    await waitFor(() => expect(document.activeElement).toBe(area))
    expect([area.selectionStart, area.selectionEnd]).toEqual([2, 4])
    expect(doc.layers).toHaveLength(1)
  })

  it('the text is committed when the focus leaves the box and the options bar', async () => {
    const { $, doc, area } = await openBox()
    const size = $<HTMLInputElement>('[data-pe-options] input[type="number"]')!
    await fireEvent.blur(area, { relatedTarget: size })
    expect($('[data-pe-text]')).not.toBeNull()
    await fireEvent.focusOut(size, { relatedTarget: $('[data-pe-canvas]') })
    await waitFor(() => expect(doc.layers).toHaveLength(2))
    expect($('[data-pe-text]')).toBeNull()
  })

  it('a font or size change applies to the open box', async () => {
    const { $, area } = await openBox()
    const size = $<HTMLInputElement>('[data-pe-options] input[type="number"]')!
    await fireEvent.blur(area, { relatedTarget: size })
    size.value = '64'
    await fireEvent.input(size)
    await waitFor(() => expect($('[data-pe-text]')!.getAttribute('style')).toContain('64px'))
  })

  it('the drawn baseline is the CSS baseline: half the leading plus the ascent', () => {
    const c = { measureText: () => ({ fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) } as unknown as CanvasRenderingContext2D
    // a 10 px font in a 12.5 px line: 1.25 px of half-leading above the 8 px ascent
    expect(cssBaseline(c, 10)).toBeCloseTo(9.25)
  })

  it('the text options show no hint', async () => {
    const { $ } = mountEditor()
    await press('t')
    await waitFor(() => expect($('[data-pe-font]')).not.toBeNull(), { timeout: 5000 })
    expect($('[data-pe-options] .pe-hint')).toBeNull()
  })
})
