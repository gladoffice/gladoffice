// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The start card of a new image (docs/spec/image-editor.md, Start card and canvas size;
// owner decision 2026-11-14, #15): Open image, Paste and the new picture's size with
// Start drawing; it goes at the first edit.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { mountEditor as mountTab } from '../src/shell.svelte'
import startCard from '../src/StartCard.svelte?raw'
import { at, mountEditor, stubBrowser } from './harness'

beforeEach(() => {
  stubBrowser()
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('start card', () => {
  it('a new image shows the start card and a file does not', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const request = vi.fn()
    const context = { platform: {} as Platform, lang: 'en', onDirty() {}, onTitle() {}, request } as unknown as EditorContext
    const handle = await mountTab(container, context)
    const card = await vi.waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-pe-start]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(card.textContent).toContain('New image')
    expect(card.querySelector('[data-pe-start-open]')!.textContent).toBe('Open image…')
    expect(card.querySelector('[data-pe-start-paste]')!.textContent).toBe('Paste')
    expect(card.querySelector('[data-pe-start-draw]')!.textContent).toBe('Start drawing')
    // Open image is the shared File › Open
    await fireEvent.click(card.querySelector('[data-pe-start-open]')!)
    expect(request).toHaveBeenCalledWith('open')
    handle.dispose()

    // the editor on a picture without `start` (a file, the Edit image modal): no card
    const { $ } = mountEditor()
    expect($('[data-pe-start]')).toBeNull()
  })

  it('Start drawing makes the picture the chosen size and background without an undo step', async () => {
    const { doc, $ } = mountEditor({ start: { open() {} } })
    await waitFor(() => expect($('[data-pe-start]')).not.toBeNull())
    // a preset fills the fields
    const preset = $<HTMLSelectElement>('[data-pe-start-preset]')!
    await fireEvent.change(preset, { target: { value: '1080x1080' } })
    expect($<HTMLInputElement>('[data-pe-start-width]')!.value).toBe('1080')
    expect($<HTMLInputElement>('[data-pe-start-height]')!.value).toBe('1080')
    // the fields are the size; Transparent is the background
    await fireEvent.input($('[data-pe-start-width]')!, { target: { value: '30' } })
    await fireEvent.input($('[data-pe-start-height]')!, { target: { value: '20' } })
    await fireEvent.change($('[data-pe-start-background]')!, { target: { value: 'transparent' } })
    await fireEvent.click($('[data-pe-start-draw]')!)
    expect([doc.width, doc.height]).toEqual([30, 20])
    expect(doc.layers).toHaveLength(1)
    expect([doc.layers[0]!.pixels.width, doc.layers[0]!.pixels.height]).toEqual([30, 20])
    expect(at(doc.layers[0]!.pixels, 5, 5)[3]).toBe(0)
    expect(doc.history.steps).toHaveLength(0)
    expect(doc.dirty).toBe(false)
    expect($('[data-pe-start]')).toBeNull()

    // White fills it
    const white = mountEditor({ start: { open() {} } })
    await waitFor(() => expect(white.$('[data-pe-start-width]')).not.toBeNull())
    await fireEvent.input(white.$('[data-pe-start-width]')!, { target: { value: '8' } })
    await fireEvent.click(white.$('[data-pe-start-draw]')!)
    expect([white.doc.width, white.doc.height]).toEqual([8, 800])
    expect(at(white.doc.layers[0]!.pixels, 7, 799)).toEqual([255, 255, 255, 255])
  })

  it('the start card goes at the first edit', async () => {
    const { edit, doc, $ } = mountEditor({ start: { open() {} } })
    await waitFor(() => expect($('[data-pe-start]')).not.toBeNull())
    await edit(() => doc.edit('stepFill', (p) => p.data.fill(0)))
    await waitFor(() => expect($('[data-pe-start]')).toBeNull())
    // undoing the edit does not bring it back
    await edit(() => doc.undo())
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect($('[data-pe-start]')).toBeNull()
    // a press on the canvas starts the picture as it is
    const other = mountEditor({ start: { open() {} } })
    await waitFor(() => expect(other.$('[data-pe-start]')).not.toBeNull())
    await fireEvent.pointerDown(other.$('[data-pe-canvas]')!, { clientX: 10, clientY: 10, button: 0, buttons: 1, pointerId: 1 })
    await waitFor(() => expect(other.$('[data-pe-start]')).toBeNull())
    expect([other.doc.width, other.doc.height]).toEqual([40, 30])
  })

  it('a press on the start card does nothing; a press outside it starts the picture', async () => {
    const { doc, $ } = mountEditor({ start: { open() {} } })
    await waitFor(() => expect($('[data-pe-start]')).not.toBeNull())
    // the card's whole surface takes the pointer (jsdom lays nothing out, so the rule is read
    // from the styles): no `pointer-events: none` lets a press through to the canvas below
    expect(startCard).not.toMatch(/pointer-events:\s*none/)
    const canvasPress = vi.fn()
    const press = { clientX: 10, clientY: 10, button: 0, buttons: 1, pointerId: 1 }
    $('[data-pe-canvas]')!.addEventListener('pointerdown', canvasPress)
    // presses on its blank parts: the surface and the heading
    for (const blank of [$('[data-pe-start]')!, $('[data-pe-start] h2')!]) {
      await fireEvent.pointerDown(blank, press)
      await fireEvent.pointerUp(blank, press)
      await fireEvent.click(blank)
    }
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(canvasPress).not.toHaveBeenCalled()
    expect($('[data-pe-start]')).not.toBeNull()
    expect(doc.history.steps).toHaveLength(0)
    // a press on the canvas outside the card still reaches the tool and hides the card
    await fireEvent.pointerDown($('[data-pe-canvas]')!, press)
    expect(canvasPress).toHaveBeenCalledOnce()
    await waitFor(() => expect($('[data-pe-start]')).toBeNull())
  })

  it("the start card's Open image and Paste run File › Open and Edit › Paste", async () => {
    const read = vi.fn(async () => {
      throw new DOMException('denied', 'NotAllowedError')
    })
    vi.stubGlobal('navigator', { ...navigator, clipboard: { read } })
    const open = vi.fn()
    const { root, $ } = mountEditor({ start: { open } })
    await waitFor(() => expect($('[data-pe-start-open]')).not.toBeNull())
    await fireEvent.click($('[data-pe-start-open]')!)
    expect(open).toHaveBeenCalledOnce()
    expect($('[data-pe-start]')).toBeNull()
    const again = mountEditor({ start: { open } })
    await waitFor(() => expect(again.$('[data-pe-start-paste]')).not.toBeNull())
    await fireEvent.click(again.$('[data-pe-start-paste]')!)
    expect(read).toHaveBeenCalled()
    // Edit › Paste's own message when the browser refuses
    await waitFor(() => expect(again.root.querySelector('.pe-notice')?.textContent).toContain('Ctrl+V'))
    expect(again.$('[data-pe-start]')).toBeNull()
    expect(root).toBeTruthy()
  })
})
