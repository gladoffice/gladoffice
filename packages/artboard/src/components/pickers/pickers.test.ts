// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fill picker's Texture tab and the shared sliders (docs/spec/editors.md, Shades and
// procedural textures).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createShape } from '../../utils/factory'
import * as textures from '../../textures'

/** when set, the texture chunk loads only when the test releases it */
let hold: Promise<void> | null = null
vi.mock('../../textures', async (original) => {
  const real = await original<typeof import('../../textures')>()
  return {
    ...real,
    loadTextures: async () => {
      if (hold) await hold
      return real.loadTextures()
    },
  }
})
import ColorPicker from './ColorPicker.svelte'
import TexturePicker from './TexturePicker.svelte'
import SliderRow from '../toolbar/SliderRow.svelte'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

it('a texture that loads after the user went back to Solid is not applied', async () => {
  let release!: () => void
  hold = new Promise((done) => (release = done))
  const onTexture = vi.fn()
  render(ColorPicker, {
    props: { value: '#336699', onChange: () => {}, allowGradient: true, onTexture },
  })
  flushSync()
  await fireEvent.click(document.querySelector('[data-fill-tab="texture"]')!)
  await fireEvent.click(document.querySelector('[data-fill-tab="solid"]')!)
  release()
  hold = null
  await textures.loadTextures()
  await new Promise((r) => setTimeout(r, 0))
  expect(onTexture.mock.calls.filter(([image]) => image)).toEqual([])
})

it('the texture sliders are named', async () => {
  const gen = await textures.loadTextures()
  render(TexturePicker, {
    props: {
      image: gen.textureFill(textures.textureSpec('paper', '#ffffff')),
      base: '#ffffff',
      onChange: () => {},
    },
  })
  flushSync()
  const names = [...document.querySelectorAll('input[type="range"]')].map((s) =>
    s.getAttribute('aria-label'),
  )
  expect(names).toEqual(['Scale', 'Contrast', 'Opacity'])
})

it('a slider moved with the keyboard makes an undo step', async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [createShape({ id: 's', opacity: 0.6 })]
  editor.loadDoc(doc)
  render(SliderRow, {
    props: {
      label: 'Opacity',
      display: '60%',
      value: 60,
      min: 0,
      max: 100,
      onChange: (v: number) =>
        editor.updateElements(['s'], (el) => (el.opacity = v / 100), { transient: true }),
    },
  })
  flushSync()
  const slider = document.querySelector<HTMLInputElement>('input[type="range"]')!
  // a browser's arrow key: input, then change, with no pointer
  slider.value = '61'
  await fireEvent.input(slider)
  await fireEvent.change(slider)
  expect(editor.page.elements[0]!.opacity).toBe(0.61)
  editor.undo()
  expect(editor.page.elements[0]!.opacity).toBe(0.6)
})
