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

it('the Sketch tab makes a hachure fill, picks a style, and another tab removes it', async () => {
  const onSketch = vi.fn()
  const onChange = vi.fn()
  const view = render(ColorPicker, {
    props: { value: '#336699', onChange, allowGradient: true, onSketch, sketch: null },
  })
  flushSync()
  await fireEvent.click(document.querySelector('[data-fill-tab="sketch"]')!)
  expect(onSketch).toHaveBeenLastCalledWith({ style: 'hachure' })
  await view.rerender({ sketch: { style: 'hachure' } })
  flushSync()
  // the four styles, drawn in the fill colour, and the named sliders
  const styles = [...document.querySelectorAll('[data-sketch-style]')]
  expect(styles.map((b) => b.getAttribute('data-sketch-style'))).toEqual([
    'hachure',
    'cross-hatch',
    'zigzag',
    'dots',
  ])
  expect(styles[0]!.querySelector('g[fill="#336699"] path')).not.toBeNull()
  const names = [...document.querySelectorAll('[data-sketch-picker] input[type="range"]')].map(
    (s) => s.getAttribute('aria-label'),
  )
  expect(names).toEqual(['Angle', 'Gap', 'Line width', 'Roughness'])
  await fireEvent.click(styles[3]!)
  expect(onSketch).toHaveBeenLastCalledWith({ style: 'dots' }, false)
  // the colour is still picked below: the fill
  expect(document.querySelector('[data-command="picker.hex-alpha.Color"]')).not.toBeNull()
  await fireEvent.click(document.querySelector('[data-fill-tab="solid"]')!)
  expect(onSketch).toHaveBeenLastCalledWith(null)
})

it('the Sketch tab gives a gradient or colourless fill a solid colour, so it draws', async () => {
  const gradient = {
    type: 'linear' as const,
    angle: 0,
    stops: [
      { color: '#00aa55', offset: 0 },
      { color: '#000000', offset: 1 },
    ],
  }
  for (const [value, solid] of [
    [gradient, '#00aa55'],
    ['transparent', '#1f232d'],
  ] as const) {
    const onChange = vi.fn()
    render(ColorPicker, { props: { value, onChange, allowGradient: true, onSketch: vi.fn() } })
    flushSync()
    await fireEvent.click(document.querySelector('[data-fill-tab="sketch"]')!)
    expect(onChange).toHaveBeenLastCalledWith(solid)
    document.body.replaceChildren()
  }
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
