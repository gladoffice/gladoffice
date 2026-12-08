// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The colour picker core (docs/spec/architecture.md, Colour picker core).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HexField from '../src/svelte/HexField.svelte'
import HsvPicker from '../src/svelte/HsvPicker.svelte'
import MoreColorsPanel from '../src/svelte/MoreColorsPanel.svelte'

const labels = {
  area: 'Color',
  areaText: (s: number, v: number) => `S ${s}, V ${v}`,
  hue: 'Hue',
  alpha: 'Opacity',
}
let app: ReturnType<typeof mount> | null = null

afterEach(() => {
  if (app) void unmount(app)
  app = null
  document.body.innerHTML = ''
})

function picker(color: string, extra: Record<string, unknown> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const onChange = vi.fn()
  const onStart = vi.fn()
  app = mount(HsvPicker, {
    target,
    props: { color, height: 120, labels, onChange, onStart, ...extra },
  })
  flushSync()
  const slider = (name: string) =>
    [...target.querySelectorAll<HTMLElement>('[role="slider"]')].find(
      (el) => el.getAttribute('aria-label') === name,
    )!
  const key = (name: string, key: string, shiftKey = false) => {
    slider(name).dispatchEvent(
      new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
    )
    flushSync()
  }
  const point = (name: string, x: number, y: number) => {
    const el = slider(name)
    el.setPointerCapture = () => {}
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
    el.dispatchEvent(
      Object.assign(new MouseEvent('pointerdown', { clientX: x, clientY: y, bubbles: true }), {
        pointerId: 1,
      }),
    )
    flushSync()
  }
  return { onChange, onStart, slider, key, point }
}

describe('HsvPicker', () => {
  it('names each control as a slider with its range and value', () => {
    const { slider } = picker('#ff0000')
    expect(slider('Color').getAttribute('aria-valuetext')).toBe('S 100, V 100')
    expect(slider('Hue').getAttribute('aria-valuemax')).toBe('360')
    expect(slider('Opacity').getAttribute('aria-valuenow')).toBe('100')
    expect(slider('Opacity').getAttribute('aria-valuetext')).toBe('100%')
    for (const name of ['Color', 'Hue', 'Opacity']) {
      expect(slider(name).tabIndex).toBe(0)
      expect(slider(name).getAttribute('aria-valuemin')).toBe('0')
    }
  })

  it('without an opacity label it has no opacity bar', () => {
    picker('#ff0000', { labels: { ...labels, alpha: undefined } })
    const names = [...document.querySelectorAll('[role="slider"]')].map((s) =>
      s.getAttribute('aria-label'),
    )
    expect(names).toEqual(['Color', 'Hue'])
  })

  it('reads any CSS colour, and black for anything else', () => {
    expect(picker('rgb(0 0 255 / 50%)').slider('Hue').getAttribute('aria-valuenow')).toBe('240')
    void unmount(app!)
    expect(picker('hsl(120, 100%, 50%)').slider('Hue').getAttribute('aria-valuenow')).toBe('120')
    void unmount(app!)
    const { slider } = picker('not a colour')
    expect(slider('Color').getAttribute('aria-valuetext')).toBe('S 0, V 0')
  })

  it('emits rounded channels and keeps the alpha it was given', () => {
    const { onChange, key } = picker('rgba(255, 0, 0, 0.333)')
    key('Hue', 'ArrowRight')
    expect(onChange).toHaveBeenLastCalledWith({ r: 255, g: 4, b: 0, a: 0.333 })
    key('Color', 'ArrowDown', true)
    expect(onChange).toHaveBeenLastCalledWith({ r: 230, g: 4, b: 0, a: 0.333 })
  })

  it('the opacity bar steps in hundredths: arrows one, Shift and Page keys ten, Home and End the ends', () => {
    const { onChange, key } = picker('#ff0000')
    key('Opacity', 'ArrowLeft')
    expect(onChange).toHaveBeenLastCalledWith({ r: 255, g: 0, b: 0, a: 0.99 })
    key('Opacity', 'PageDown')
    expect(onChange).toHaveBeenLastCalledWith({ r: 255, g: 0, b: 0, a: 0.89 })
    key('Opacity', 'ArrowUp', true)
    expect(onChange).toHaveBeenLastCalledWith({ r: 255, g: 0, b: 0, a: 0.99 })
    key('Opacity', 'Home')
    expect(onChange).toHaveBeenLastCalledWith({ r: 255, g: 0, b: 0, a: 0 })
    key('Opacity', 'End')
    expect(onChange).toHaveBeenLastCalledWith({ r: 255, g: 0, b: 0, a: 1 })
  })

  it('other keys are left to the page', () => {
    const { onChange, slider } = picker('#ff0000')
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    slider('Hue').dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps its hue through black and grey', () => {
    const { onChange, point } = picker('#0000ff')
    // the bottom of the square is black ...
    point('Color', 50, 100)
    expect(onChange).toHaveBeenLastCalledWith({ r: 0, g: 0, b: 0, a: 1 })
    // ... and back at the top right the hue is still blue
    point('Color', 100, 0)
    expect(onChange).toHaveBeenLastCalledWith({ r: 0, g: 0, b: 255, a: 1 })
  })

  it('a pointer press or a focus starts an edit; an unchanged colour emits nothing', () => {
    const { onChange, onStart, slider, point } = picker('#ff0000')
    // the first press focuses the bar, which starts the edit once
    point('Hue', 0, 50)
    expect(onStart).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(slider('Hue'))
    // a second press on the focused bar is a new edit
    point('Hue', 0, 50)
    expect(onStart).toHaveBeenCalledTimes(2)
    // hue 0 on red is red: nothing new
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('HexField', () => {
  function field(color: string) {
    const target = document.body.appendChild(document.createElement('div'))
    const onChange = vi.fn()
    const onStart = vi.fn()
    app = mount(HexField, { target, props: { color, label: 'Hex', onChange, onStart } })
    flushSync()
    const input = target.querySelector('input')!
    const type = (text: string) => {
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
      flushSync()
    }
    return { input, onChange, onStart, type }
  }

  it('shows the colour as hex and has an accessible name', () => {
    expect(field('rgb(255, 0, 0)').input.value).toBe('#ff0000')
    void unmount(app!)
    expect(field('#4f8cff80').input.value).toBe('#4f8cff80')
    expect(document.querySelector('input')!.getAttribute('aria-label')).toBe('Hex')
  })

  it('applies #rgb, #rgba, #rrggbb and #rrggbbaa as typed and drops other characters', () => {
    const { input, onChange, type } = field('#000000')
    for (const hex of ['#abc', '#abcd', '#aabbcc', '#aabbccdd']) {
      type(hex)
      expect(onChange).toHaveBeenLastCalledWith(hex)
    }
    onChange.mockClear()
    type('#12xz')
    expect(input.value).toBe('#12')
    type('#12345')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('typed one key at a time, a shorthand fed back as the colour is not expanded under the caret', () => {
    const target = document.body.appendChild(document.createElement('div'))
    const onChange = vi.fn()
    // More Colors feeds each typed colour back to its hex field
    app = mount(MoreColorsPanel, {
      target,
      props: { color: '#000000', disabled: false, apply: undefined, onInput: onChange },
    })
    flushSync()
    const input = target.querySelector<HTMLInputElement>('.gcp-hex')!
    input.value = '#'
    for (const key of '123456') {
      input.value += key
      input.dispatchEvent(new Event('input', { bubbles: true }))
      flushSync()
    }
    expect(input.value).toBe('#123456')
    expect(onChange).toHaveBeenLastCalledWith('#123456')
    input.dispatchEvent(new FocusEvent('blur'))
    flushSync()
    expect(input.value).toBe('#123456')
  })

  it('a half-typed value goes back to the colour on blur; focus starts an edit', () => {
    const { input, onStart, type } = field('#ff0000')
    input.dispatchEvent(new FocusEvent('focus'))
    expect(onStart).toHaveBeenCalled()
    type('#12')
    input.dispatchEvent(new FocusEvent('blur'))
    flushSync()
    expect(input.value).toBe('#ff0000')
  })
})
