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
import ContextToolbar from '../toolbar/ContextToolbar.svelte'
import ShapeBody from '../canvas/ShapeBody.svelte'
import type { ShapeElement } from '../../types'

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

/** the shapes on the page, by id */
const shapes = () =>
  Object.fromEntries(editor.page.elements.map((e) => [e.id, e as ShapeElement])) as Record<
    string,
    ShapeElement
  >

/** the control once the popover shows it (its picker may load on first open) */
const shown = (selector: string) =>
  vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(selector)
    if (!found) throw new Error(`no ${selector}`)
    return found
  })

it('the Sketch tab makes a hachure fill, picks a style, and another tab removes it', async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [createShape({ id: 's', fill: '#336699' })]
  editor.loadDoc(doc)
  editor.select(['s'])
  render(ContextToolbar)
  flushSync()
  await fireEvent.click(document.querySelector('[data-command="picker.color.Fill color"]')!)
  flushSync()
  await fireEvent.click(await shown('[data-fill-tab="sketch"]'))
  flushSync()
  expect(shapes().s!.fillSketch).toEqual({ style: 'hachure' })
  // the canvas draws it in the fill colour
  const canvas = render(ShapeBody, { props: { el: shapes().s! } })
  expect(canvas.container.querySelector('[data-sketch-fill="hachure"] g[fill="#336699"]')).not.toBe(
    null,
  )
  canvas.unmount()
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
  flushSync()
  expect(shapes().s!.fillSketch).toEqual({ style: 'dots' })
  // the colour is still picked below: the fill
  expect(document.querySelector('[data-command="picker.hex-alpha.Color"]')).not.toBeNull()
  await fireEvent.click(document.querySelector('[data-fill-tab="solid"]')!)
  flushSync()
  expect(shapes().s!.fillSketch).toBeUndefined()
  expect(shapes().s!.fill).toBe('#336699')
})

it('the Sketch tab gives each selected shape a solid colour of its own, so it draws', async () => {
  const gradient = {
    type: 'linear' as const,
    angle: 0,
    stops: [
      { color: '#00aa55', offset: 0 },
      { color: '#000000', offset: 1 },
    ],
  }
  const doc = createDocument({ width: 800, height: 600 })
  // the gradient shape first: the picker shows its colour
  doc.pages[0]!.elements = [
    createShape({ id: 'g', fill: gradient }),
    createShape({ id: 'b', fill: '#2244cc' }),
    createShape({ id: 'n', fill: 'transparent' }),
  ]
  editor.loadDoc(doc)
  editor.select(['g', 'b', 'n'])
  render(ContextToolbar)
  flushSync()
  await fireEvent.click(document.querySelector('[data-command="picker.color.Fill color"]')!)
  flushSync()
  await fireEvent.click(await shown('[data-fill-tab="sketch"]'))
  flushSync()
  const after = shapes()
  expect([after.g!.fill, after.b!.fill, after.n!.fill]).toEqual(['#00aa55', '#2244cc', '#1f232d'])
  for (const id of ['g', 'b', 'n']) expect(after[id]!.fillSketch).toEqual({ style: 'hachure' })
})

it('the Sketch tab gives the shapes without a hand-drawn fill one, when the first has one', async () => {
  const gradient = {
    type: 'linear' as const,
    angle: 0,
    stops: [
      { color: '#00aa55', offset: 0 },
      { color: '#000000', offset: 1 },
    ],
  }
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [
    createShape({ id: 'd', fill: '#2244cc', fillSketch: { style: 'dots' } }),
    createShape({ id: 'g', fill: gradient }),
    createShape({ id: 'z', fill: '#cc4422', fillSketch: { style: 'zigzag' } }),
  ]
  editor.loadDoc(doc)
  editor.select(['d', 'g', 'z'])
  render(ContextToolbar)
  flushSync()
  await fireEvent.click(document.querySelector('[data-command="picker.color.Fill color"]')!)
  flushSync()
  await fireEvent.click(await shown('[data-fill-tab="sketch"]'))
  flushSync()
  const after = shapes()
  expect(after.g!.fill).toBe('#00aa55')
  expect(after.g!.fillSketch).toEqual({ style: 'dots' })
  // the shapes that had one keep their own
  expect(after.d!.fillSketch).toEqual({ style: 'dots' })
  expect(after.z!.fillSketch).toEqual({ style: 'zigzag' })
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
