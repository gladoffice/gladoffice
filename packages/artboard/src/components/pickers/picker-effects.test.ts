// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the fill picker's controls write (docs/spec/editors.md, Shades and procedural
// textures; Fill): the Texture tab's colours, sliders, Shuffle and Remove, the gradient's
// stops and Radial, the eyedropper, and the colour square, hue and opacity bars.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { loadTextures, textureSpec } from '../../textures'
import type { BackgroundImage, Fill, GradientFill } from '../../types'
import ColorPicker from './ColorPicker.svelte'
import HexAlphaPicker from './HexAlphaPicker.svelte'
import TexturePicker from './TexturePicker.svelte'

afterEach(() => {
  vi.restoreAllMocks()
  delete (window as { EyeDropper?: unknown }).EyeDropper
  document.body.replaceChildren()
})

/** a control by its coverage id (docs/testing/coverage.md); undefined when not shown */
const byText = (id: string) =>
  document.querySelector<HTMLButtonElement>(`[data-command="${id}"]`) ?? undefined
const control = (id: string) => {
  const found = byText(id)
  if (!found) throw new Error(`no control ${id}`)
  return found
}
const slider = (name: string) =>
  document.querySelector<HTMLInputElement>(`[data-command="picker.texture.${name}"]`)!

/** the Texture tab on a paper texture, each change fed back as the picker's host does */
async function texturePicker() {
  const gen = await loadTextures()
  const changes: { image: BackgroundImage | null; transient?: boolean }[] = []
  const view = render(TexturePicker, {
    props: {
      image: gen.textureFill(textureSpec('paper', '#3366cc')),
      base: '#3366cc',
      onChange: (image: BackgroundImage | null, transient?: boolean) => {
        changes.push({ image, transient })
        void view.rerender({ image })
      },
    },
  })
  flushSync()
  await vi.waitFor(() =>
    expect(document.querySelector('[data-texture="paper"]')).not.toHaveProperty('disabled', true),
  )
  const spec = () => changes.at(-1)!.image!.texture!
  return { changes, spec }
}

it('Two colors gives the texture an ink and a ground, Tint goes back to one colour', async () => {
  const { spec } = await texturePicker()
  expect(control('picker.texture.Tint').getAttribute('aria-pressed')).toBe('true')
  await fireEvent.click(control('picker.texture.Two colors'))
  await tick()
  expect(spec().colors).toHaveLength(2)
  expect(spec().colors![1]).toBe('#3366cc')
  expect(spec()).toMatchObject({ blend: 'normal', opacity: 1 })
  expect(document.querySelector('[data-texture-side="ink"]')).not.toBeNull()
  await fireEvent.click(control('picker.texture.Tint'))
  await tick()
  expect(spec().colors).toBeUndefined()
  expect(spec()).toMatchObject({ blend: 'multiply', opacity: 0.6 })
  expect(document.querySelector('[data-texture-side]')).toBeNull()
})

it('Scale, Contrast and Opacity set the texture, as one transient step each', async () => {
  const { changes, spec } = await texturePicker()
  for (const [name, value, key, expected] of [
    ['Scale', '200', 'scale', 2],
    ['Contrast', '40', 'contrast', 0.4],
    ['Opacity', '25', 'opacity', 0.25],
  ] as const) {
    await fireEvent.input(slider(name), { target: { value } })
    await fireEvent.change(slider(name))
    await tick()
    expect(spec()[key]).toBe(expected)
    expect(changes.at(-1)!.transient).toBe(true)
  }
  // each slider kept the others' values
  expect(spec()).toMatchObject({ kind: 'paper', scale: 2, contrast: 0.4, opacity: 0.25 })
  expect(changes.at(-1)!.image!.src).toMatch(/^data:image\//)
})

it('Shuffle draws the texture again from another seed', async () => {
  const { spec, changes } = await texturePicker()
  await fireEvent.input(slider('Contrast'), { target: { value: '70' } })
  await tick()
  const before = spec()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  await fireEvent.click(control('picker.texture.Shuffle'))
  await tick()
  expect(spec().seed).toBe((before.seed + 1 + Math.floor(0.5 * 9998)) % 10000)
  expect(spec().seed).not.toBe(before.seed)
  // only the seed changed, as a step of its own
  expect({ ...spec(), seed: 0 }).toEqual({ ...before, seed: 0 })
  expect(changes.at(-1)!.transient).toBeFalsy()
})

it('Remove texture takes the texture fill away', async () => {
  const { changes } = await texturePicker()
  await fireEvent.click(control('picker.texture.Remove texture'))
  expect(changes.at(-1)).toEqual({ image: null, transient: undefined })
})

/** the colour picker on a value, each change fed back */
function colorPicker(value: Fill) {
  const changes: Fill[] = []
  const view = render(ColorPicker, {
    props: {
      value,
      allowGradient: true,
      onChange: (fill: Fill) => {
        changes.push(fill)
        void view.rerender({ value: fill })
      },
    },
  })
  flushSync()
  return { changes, last: () => changes.at(-1) as GradientFill }
}

const twoStops: GradientFill = {
  type: 'linear',
  angle: 90,
  stops: [
    { color: '#ff0000', offset: 0 },
    { color: '#0000ff', offset: 1 },
  ],
}

it('Add stop adds a stop in the middle, up to four', async () => {
  const { last } = colorPicker(twoStops)
  await fireEvent.click(control('picker.color.Add stop'))
  await tick()
  expect(last().stops).toEqual([
    { color: '#ff0000', offset: 0 },
    { color: '#ff0000', offset: 0.5 },
    { color: '#0000ff', offset: 1 },
  ])
  await fireEvent.click(control('picker.color.Add stop'))
  await tick()
  expect(last().stops).toHaveLength(4)
  expect(byText('picker.color.Add stop')).toBeUndefined()
})

it('Position moves the chosen stop and Angle turns a linear gradient', async () => {
  const { last } = colorPicker(twoStops)
  const slide = (name: string, value: string) =>
    fireEvent.input(document.querySelector(`input[aria-label="${name}"]`)!, { target: { value } })
  await slide('Position', '25')
  expect(last().stops.map((stop) => stop.offset)).toEqual([0.25, 1])
  await slide('Angle', '135')
  expect(last().angle).toBe(135)
})

it('Remove stop removes the chosen stop, keeping at least two', async () => {
  const { last } = colorPicker({
    ...twoStops,
    stops: [
      { color: '#ff0000', offset: 0 },
      { color: '#00ff00', offset: 0.5 },
      { color: '#0000ff', offset: 1 },
    ],
  })
  // the first stop is the one chosen when the picker opens
  await fireEvent.click(control('picker.color.Remove stop'))
  await tick()
  expect(last().stops).toEqual([
    { color: '#00ff00', offset: 0.5 },
    { color: '#0000ff', offset: 1 },
  ])
  // two stops are the least a gradient has
  expect(byText('picker.color.Remove stop')).toBeUndefined()
})

it('Radial makes the gradient radial, and pressed again linear', async () => {
  const { last } = colorPicker(twoStops)
  await fireEvent.click(control('picker.color.Radial'))
  await tick()
  expect(last()).toEqual({ ...twoStops, type: 'radial' })
  expect(control('picker.color.Radial').classList.contains('on')).toBe(true)
  await fireEvent.click(control('picker.color.Radial'))
  await tick()
  expect(last()).toEqual(twoStops)
})

it('Pick color from screen sets the colour the eyedropper picked', async () => {
  ;(window as { EyeDropper?: unknown }).EyeDropper = class {
    open = async () => ({ sRGBHex: '#123456' })
  }
  const { changes } = colorPicker('#ffffff')
  await fireEvent.click(control('picker.color.Pick color from screen'))
  await vi.waitFor(() => expect(changes).toEqual(['#123456']))
})

it('the eyedropper is offered only where the browser has one', () => {
  colorPicker('#ffffff')
  expect(byText('picker.color.Pick color from screen')).toBeUndefined()
})

/** the square, hue and opacity bars on pure red */
function bars() {
  const onChange = vi.fn()
  render(HexAlphaPicker, { props: { color: '#ff0000', onChange, height: 120 } })
  flushSync()
  const bar = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="slider"]')].find(
      (el) => el.getAttribute('aria-label') === name,
    )!
  return { onChange, bar }
}

it('the colour square sets saturation and brightness, by keyboard and by pointer', async () => {
  const { onChange, bar } = bars()
  const square = bar('Color')
  await fireEvent.keyDown(square, { key: 'ArrowLeft' })
  // saturation 99 %: the other channels 1 % up
  expect(onChange).toHaveBeenLastCalledWith('#ff0303')
  // Shift takes ten steps
  await fireEvent.keyDown(square, { key: 'ArrowLeft', shiftKey: true })
  expect(onChange).toHaveBeenLastCalledWith('#ff1c1c')
  await fireEvent.keyDown(square, { key: 'ArrowDown' })
  expect(onChange).toHaveBeenLastCalledWith('#fc1c1c')
  // Home and End: no and full saturation
  await fireEvent.keyDown(square, { key: 'Home' })
  expect(onChange).toHaveBeenLastCalledWith('#fcfcfc')
  await fireEvent.keyDown(square, { key: 'End' })
  expect(onChange).toHaveBeenLastCalledWith('#fc0000')
  // a click at the middle of the square: half saturation, half brightness
  square.setPointerCapture = () => {}
  square.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect
  await fireEvent.pointerDown(square, { clientX: 100, clientY: 50, pointerId: 1 })
  expect(onChange).toHaveBeenLastCalledWith('#804040')
  expect(square.getAttribute('aria-valuetext')).toBe('Saturation 50%, brightness 50%')
  expect(square.getAttribute('aria-valuemin')).toBe('0')
  expect(square.getAttribute('aria-valuemax')).toBe('100')
})

it('the hue bar turns the hue, keeping saturation and brightness', async () => {
  const { onChange, bar } = bars()
  const hue = bar('Hue')
  await fireEvent.keyDown(hue, { key: 'ArrowRight' })
  // 1°
  expect(onChange).toHaveBeenLastCalledWith('#ff0400')
  // Page Up: 10° more
  await fireEvent.keyDown(hue, { key: 'PageUp' })
  expect(onChange).toHaveBeenLastCalledWith('#ff2f00')
  hue.setPointerCapture = () => {}
  hue.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 10 }) as DOMRect
  await fireEvent.pointerDown(hue, { clientX: 240, clientY: 5, pointerId: 1 })
  expect(onChange).toHaveBeenLastCalledWith('#0000ff')
  expect(hue.getAttribute('aria-valuenow')).toBe('240')
  // End: the end of the circle, red again
  await fireEvent.keyDown(hue, { key: 'End' })
  expect(onChange).toHaveBeenLastCalledWith('#ff0000')
  expect(hue.getAttribute('aria-valuenow')).toBe('360')
})

it('the opacity bar sets the alpha of the colour', async () => {
  const { onChange, bar } = bars()
  const alpha = bar('Opacity')
  await fireEvent.keyDown(alpha, { key: 'ArrowLeft' })
  expect(onChange).toHaveBeenLastCalledWith('#ff0000fc')
  await fireEvent.keyDown(alpha, { key: 'ArrowDown', shiftKey: true })
  expect(onChange).toHaveBeenLastCalledWith('#ff0000e3')
  expect(alpha.getAttribute('aria-valuetext')).toBe('89%')
  alpha.setPointerCapture = () => {}
  alpha.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 10 }) as DOMRect
  await fireEvent.pointerDown(alpha, { clientX: 50, clientY: 5, pointerId: 1 })
  expect(onChange).toHaveBeenLastCalledWith('#ff000080')
  // fully opaque again
  await fireEvent.pointerDown(alpha, { clientX: 100, clientY: 5, pointerId: 1 })
  expect(onChange).toHaveBeenLastCalledWith('#ff0000')
  await fireEvent.keyDown(alpha, { key: 'Home' })
  expect(onChange).toHaveBeenLastCalledWith('#ff000000')
})
