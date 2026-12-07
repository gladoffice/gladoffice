// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { expect, it } from 'vitest'
import ContextToolbar from '../components/toolbar/ContextToolbar.svelte'
import { editor } from '../store/editorStore.svelte'
import { luminance } from '../utils/color'
import { createDocument } from '../utils/factory'
import type { LightFieldElement } from '../types-lightfield'
import { createLightField } from './insert'
import { colorsOf, FIELD_PRESETS, presetOf } from './presets'

async function open(background?: string) {
  const doc = createDocument({ width: 1280, height: 720 })
  const el = createLightField(doc)
  if (background) doc.pages[0]!.background = background
  doc.pages[0]!.elements = [el]
  editor.loadDoc(doc)
  editor.select([el.id])
  const bar = render(ContextToolbar)
  await fireEvent.click(
    await bar.findByRole('button', { name: 'Light field' }, { timeout: 15_000 }),
  )
  return bar
}

const field = () => (editor.page.elements[0] as LightFieldElement).field

it('a preset, a colour, speed and brightness are each one undo step', async () => {
  const bar = await open()
  const original = field()
  await fireEvent.click(bar.getByRole('button', { name: 'Vortex' }))
  expect(presetOf(field())).toBe('vortex')
  const vortex = field()
  const first = bar.getByLabelText('First color')
  await fireEvent.input(first, { target: { value: '#ff0000' } })
  expect(field()).toEqual(vortex)
  await fireEvent.change(first)
  expect(colorsOf(field())).toEqual(['#ff0000', '#6c9cff'])
  const red = field()
  async function drag(label: string, middle: number, end: number) {
    const slider = bar.getByRole('slider', { name: label })
    await fireEvent.pointerDown(slider)
    await fireEvent.input(slider, { target: { value: String(middle) } })
    await fireEvent.input(slider, { target: { value: String(end) } })
    await fireEvent.pointerUp(slider)
    await fireEvent.change(slider)
  }
  await drag('Speed', 130, 200)
  const fast = field()
  expect(fast.speed).toBe(2)
  await drag('Brightness', 125, 150)
  expect(field().exposure).toBe(1.5)
  expect(editor.past).toHaveLength(4)
  for (const previous of [fast, red, vortex, original]) {
    editor.undo()
    expect(field()).toEqual(previous)
  }
  await drag('Speed', 200, 100)
  await drag('Brightness', 150, 100)
  expect(field()).not.toHaveProperty('speed')
  expect(field()).not.toHaveProperty('exposure')
  await fireEvent.change(bar.getByLabelText('Second color'), { target: { value: '#225588' } })
  expect(colorsOf(field())).toEqual(['#f0a868', '#225588'])
  bar.unmount()
})

it("the button of the field's preset is pressed", async () => {
  const bar = await open()
  expect(bar.getByRole('button', { pressed: true }).textContent?.trim()).toBe('Ribbons')
  for (const { id, label } of FIELD_PRESETS) {
    await fireEvent.click(bar.getByRole('button', { name: label }))
    expect(presetOf(field())).toBe(id)
    expect(bar.getByRole('button', { pressed: true }).textContent?.trim()).toBe(label)
  }
  bar.unmount()
})

it('Dust on a light page is inked and darker, and one on a dark page is as before', async () => {
  for (const [background, inked] of [
    ['#ffffff', true],
    ['#101828', false],
  ] as const) {
    const bar = await open(background)
    await fireEvent.click(bar.getByRole('button', { name: 'Dust' }))
    expect(presetOf(field())).toBe('dust')
    if (inked) {
      expect(field().blend).toBe('ink')
      const [first, second] = colorsOf(field())
      expect(luminance(first)).toBeLessThan(luminance('#f0a868'))
      expect(luminance(second)).toBeLessThan(luminance('#6c9cff'))
    } else {
      expect(field()).not.toHaveProperty('blend')
      expect(colorsOf(field())).toEqual(['#f0a868', '#6c9cff'])
    }
    editor.undo()
    expect(presetOf(field())).toBe('ribbons')
    expect(field()).not.toHaveProperty('blend')
    bar.unmount()
  }
})
