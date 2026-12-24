// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Layers on a phone, layer rename and the brush size field (docs/spec/image-editor.md,
// Layer model › Rename and Look › On a phone; owner decision 2026-11-14, #24).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import * as model from '../src/layers/model'
import layers from '../src/editor/LayersColumn.svelte?raw'
import status from '../src/editor/StatusBar.svelte?raw'
import { mountEditor, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const nameButton = (root: HTMLElement, i: number) =>
  root.querySelector<HTMLButtonElement>(`[data-pe-layer="${i}"] .pe-layer-name`)!

describe('layers', () => {
  it("the layer's eye hides it from the picture in one undo step, in the simple and the full Layers panel", async () => {
    for (const full of [false, true]) {
      const doc = new PictureDoc(40, 30, solid(40, 30, [0, 0, 255, 255]))
      if (full) {
        model.install(doc)
        model.addMask(doc)
      }
      doc.addLayer(solid(40, 30, [255, 0, 0, 255]), 'Red')
      const { edit, root, unmount } = mountEditor({ doc })
      const eye = () =>
        root.querySelector<HTMLButtonElement>(
          `[data-pe-layer="1"] [aria-label="Hide layer"], [data-pe-layer="1"] [aria-label="Show layer"]`,
        )!
      await waitFor(() => expect(eye(), `full ${full}`).not.toBeNull(), { timeout: 10_000 })
      const steps = doc.history.steps.length
      expect(doc.flatten().data.subarray(0, 4)).toEqual(new Uint8ClampedArray([255, 0, 0, 255]))
      await fireEvent.click(eye())
      expect(doc.layers[1]!.visible).toBe(false)
      expect(doc.flatten().data.subarray(0, 4)).toEqual(new Uint8ClampedArray([0, 0, 255, 255]))
      expect(doc.history.steps).toHaveLength(steps + 1)
      expect(doc.history.steps.at(-1)!.label).toBe('stepLayerVisibility')
      await waitFor(() => expect(eye().getAttribute('aria-label')).toBe('Show layer'))
      await edit(() => doc.undo())
      expect(doc.layers[1]!.visible).toBe(true)
      await waitFor(() => expect(eye().getAttribute('aria-label')).toBe('Hide layer'))
      await edit(() => doc.redo())
      expect(doc.flatten().data.subarray(0, 4)).toEqual(new Uint8ClampedArray([0, 0, 255, 255]))
      unmount()
      document.body.innerHTML = ''
    }
  })

  it('the Merge down button merges the active layer into the one below, keeping the look, in one undo step', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [0, 0, 255, 255]))
    const top = doc.addLayer(solid(40, 30, [255, 0, 0, 255]), 'Red')
    top.opacity = 0.5
    const look = [...doc.flatten().data]
    const { edit, root } = mountEditor({ doc })
    const merge = root.querySelector<HTMLButtonElement>('button[aria-label="Merge down"]')!
    expect(merge.disabled).toBe(false)
    await fireEvent.click(merge)
    expect(doc.layers).toHaveLength(1)
    expect([...doc.flatten().data]).toEqual(look)
    expect(doc.history.steps.at(-1)!.label).toBe('mergeDown')
    await waitFor(() => expect(root.querySelectorAll('[data-pe-layer]')).toHaveLength(1))
    await edit(() => doc.undo())
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Red'])
    await waitFor(() => expect(root.querySelectorAll('[data-pe-layer]')).toHaveLength(2))
  })

  it("a double-click on a layer's name renames it in one undo step and Escape keeps the name", async () => {
    const { edit, doc, root, $ } = mountEditor()
    await edit(() => doc.addLayer(solid(40, 30, [0, 0, 0, 0]), 'Layer 2'))
    await waitFor(() => expect(nameButton(root, 1)).not.toBeNull())
    const steps = doc.history.steps.length
    await fireEvent.dblClick(nameButton(root, 1))
    const field = $<HTMLInputElement>('[data-pe-layer-rename]')!
    expect(field.value).toBe('Layer 2')
    expect(document.activeElement).toBe(field)
    // Escape keeps the old name; an input method's own Escape is not that
    field.value = 'Sky'
    await fireEvent.keyDown(field, { key: 'Escape', isComposing: true })
    expect($('[data-pe-layer-rename]')).toBe(field)
    await fireEvent.keyDown(field, { key: 'Escape' })
    expect($('[data-pe-layer-rename]')).toBeNull()
    expect(doc.layers[1]!.name).toBe('Layer 2')
    expect(doc.history.steps.length).toBe(steps)
    // Enter renames, one step named Rename layer
    await fireEvent.dblClick(nameButton(root, 1))
    const again = $<HTMLInputElement>('[data-pe-layer-rename]')!
    again.value = 'Sky'
    await fireEvent.keyDown(again, { key: 'Enter' })
    expect(doc.layers[1]!.name).toBe('Sky')
    expect(doc.history.steps.length).toBe(steps + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('stepRename')
    expect(nameButton(root, 1).textContent).toBe('Sky')
    // an empty name changes nothing
    await fireEvent.dblClick(nameButton(root, 1))
    const empty = $<HTMLInputElement>('[data-pe-layer-rename]')!
    empty.value = '  '
    await fireEvent.blur(empty)
    expect(doc.layers[1]!.name).toBe('Sky')
    await edit(() => doc.undo())
    expect(doc.layers[1]!.name).toBe('Layer 2')
  })

  it('the full Layers panel renames a layer on a double-click', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    model.install(doc)
    model.addMask(doc)
    const { root, $ } = mountEditor({ doc })
    await waitFor(() => expect($('[data-pe-full-layers]')).not.toBeNull(), { timeout: 10_000 })
    await fireEvent.dblClick(nameButton(root, 0))
    const field = $<HTMLInputElement>('[data-pe-layer-rename]')!
    expect(field.value).toBe('Background')
    field.value = 'Photo'
    await fireEvent.blur(field)
    expect(doc.layers[0]!.name).toBe('Photo')
    expect(doc.history.steps.at(-1)!.label).toBe('stepRename')
  })

  it("the status bar's Layers button opens the layers and history as a sheet and closes it", async () => {
    const { $ } = mountEditor()
    const toggle = $<HTMLButtonElement>('[data-pe-layers-toggle]')!
    const column = $('.pe-layers')!
    expect(toggle.textContent).toBe('Layers')
    expect(toggle.getAttribute('aria-controls')).toBe(column.id)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(column.classList.contains('pe-sheet-open')).toBe(false)
    await fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(column.classList.contains('pe-sheet-open')).toBe(true)
    await fireEvent.click(toggle)
    expect(column.classList.contains('pe-sheet-open')).toBe(false)
    // under 640 px the column hides and the open sheet lies over the canvas; the button shows only there
    const phone = (source: string) =>
      /@media \(max-width: 640px\) \{([\s\S]*?)\n {2}\}/.exec(source)![1]!
    expect(phone(layers)).toMatch(/\.pe-layers \{\s*display: none;/)
    expect(phone(layers)).toMatch(/\.pe-layers\.pe-sheet-open \{[^}]*position: absolute;/)
    expect(phone(status)).toMatch(/\.pe-status \.pe-layers-toggle \{\s*display: inline-flex;/)
    expect(status).toMatch(/\n {2}\.pe-status \.pe-layers-toggle \{\s*display: none;/)
  })

  it('the brush size field takes a typed size and its arrow opens the slider', async () => {
    const { $, root } = mountEditor()
    const field = $<HTMLInputElement>('[data-pe-size-field]')!
    expect(field).toBe($('[data-pe-size]'))
    // a text field that takes a size with its unit (`2cm`), the unit inside it
    expect(field.type).toBe('text')
    expect(field.inputMode).toBe('decimal')
    await fireEvent.input(field, { target: { value: '120' } })
    expect(field.value).toBe('120')
    // too large is held at 300 when committed; empty changes nothing
    await fireEvent.input(field, { target: { value: '900' } })
    await fireEvent.change(field)
    expect(field.value).toBe('300')
    await fireEvent.input(field, { target: { value: '' } })
    await fireEvent.change(field)
    expect(field.value).toBe('300')
    // the arrow opens the slider under the field
    await fireEvent.click(
      field.closest('.gladoffice-slider-field')!.querySelector('.gladoffice-slider-arrow')!,
    )
    const slider = root.querySelector<HTMLInputElement>('[data-pe-size-slider]')!
    expect(slider.value).toBe('300')
    await fireEvent.input(slider, { target: { value: '40' } })
    expect(field.value).toBe('40')
  })
})
