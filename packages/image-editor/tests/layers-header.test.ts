// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Layers header row and rows (docs/spec/image-editor.md, Look › Layers): the blend select
// and the opacity slider field above the list, a thumbnail in each row.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { mountEditor, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function twoLayers(): PictureDoc {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  doc.addLayer(solid(40, 30, [255, 0, 0, 255]), 'Top')
  return doc
}

/** the slider field loads right after the first paint (Budgets): wait for it */
const fieldIn = (root: Element) =>
  waitFor(() => expect(root.querySelector('[data-pe-opacity-field]')).not.toBeNull())

it('the layers header row has the blend select without a label and the opacity field', async () => {
  const { $, root } = mountEditor({ doc: twoLayers() })
  await fieldIn(root)
  const head = $('[data-pe-layers-head]')!
  const list = root.querySelector('.pe-layers ul')!
  // above the list, under the title
  expect(head.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(head.previousElementSibling?.tagName).toBe('H3')
  const blend = head.querySelector<HTMLElement>('[role="combobox"][data-pe-blend]')!
  expect(blend.closest('label')).toBeNull()
  expect(blend.getAttribute('aria-label')).toBe('Blend mode')
  const field = head.querySelector<HTMLInputElement>('[data-pe-opacity-field]')!
  // a text field that takes a value with its unit, the % inside it
  expect(field.type).toBe('text')
  expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toBe('%')
  expect(field.value).toBe('100')
  expect(head.querySelector(`label[for="${field.id}"]`)?.textContent).toBe('Opacity')
  expect(head.querySelector('.gladoffice-slider-arrow')).not.toBeNull()
  // no slider sits under the list any more
  expect(root.querySelector('.pe-layers input[type="range"]')).toBeNull()
})

it('a drag of the opacity slider is one undo step', async () => {
  const doc = twoLayers()
  const { $, root } = mountEditor({ doc })
  await fieldIn(root)
  const steps = doc.history.steps.length
  await fireEvent.click($('[data-pe-layers-head] .gladoffice-slider-arrow')!)
  const slider = document.querySelector<HTMLInputElement>('[data-pe-opacity-slider]')!
  for (const value of ['90', '70', '50']) await fireEvent.input(slider, { target: { value } })
  await fireEvent.change(slider)
  expect(doc.layers[1]!.opacity).toBe(0.5)
  expect(doc.history.steps.length).toBe(steps + 1)
  expect(doc.history.steps.at(-1)!.label).toBe('stepLayerOpacity')
  // a locked layer's opacity cannot change: the field is disabled
  await fireEvent.click($('[data-pe-layer="1"] [data-pe-lock]')!)
  expect($<HTMLInputElement>('[data-pe-opacity-field]')!.disabled).toBe(true)
})

it('the light layer list shows a thumbnail of each layer', () => {
  const { root } = mountEditor({ doc: twoLayers() })
  const rows = root.querySelectorAll('.pe-layers ul > li')
  expect(rows).toHaveLength(2)
  for (const row of rows) {
    expect(row.querySelector('[data-pe-layer-thumb] canvas')).not.toBeNull()
    // the eye, the lock, the thumbnail, the name
    expect(
      [...row.querySelector('[role="gridcell"]')!.children].map((c) => c.className.split(' ')[0]),
    ).toEqual(['pe-eye', 'pe-lock', 'pe-thumb', 'pe-layer-name'])
  }
})
