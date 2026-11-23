// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import SliderField from '../src/svelte/SliderField.svelte'

// docs/spec/shell.md, Editor families › Slider field
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

function render(props: Record<string, unknown> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const oninput = vi.fn()
  const onchange = vi.fn()
  const component = mount(SliderField, {
    target,
    props: { value: 50, min: 0, max: 100, label: 'Opacity', oninput, onchange, ...props },
  })
  dispose.push(() => void unmount(component))
  flushSync()
  const field = target.querySelector<HTMLInputElement>('input[type="number"]')!
  const arrow = target.querySelector<HTMLButtonElement>('.gladoffice-slider-arrow')!
  const slider = () => document.querySelector<HTMLInputElement>('input[type="range"]')
  return { target, field, arrow, slider, oninput, onchange }
}

function type(field: HTMLInputElement, text: string) {
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function commit(field: HTMLInputElement) {
  field.dispatchEvent(new Event('change', { bubbles: true }))
  flushSync()
}
function key(target: Element, key: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
  flushSync()
}

it('the slider field takes a typed value and ignores a half-typed one', () => {
  const { field, oninput, target } = render({ fieldAttrs: { 'data-pe-opacity-field': '' }, unit: '%' })
  expect(field.value).toBe('50')
  expect(field.hasAttribute('data-pe-opacity-field')).toBe(true)
  expect(field.getAttribute('aria-label')).toBe('Opacity')
  expect(target.querySelector('label')?.textContent).toContain('Opacity')
  expect(target.textContent).toContain('%')
  type(field, '70')
  expect(oninput).toHaveBeenLastCalledWith(70)
  oninput.mockClear()
  // empty, or out of the range while typing: nothing changes
  type(field, '')
  type(field, '700')
  type(field, '-')
  expect(oninput).not.toHaveBeenCalled()
})

it('the slider field clamps on Enter and steps with the arrow keys', () => {
  const { field, onchange } = render()
  type(field, '700')
  commit(field)
  expect(onchange).toHaveBeenLastCalledWith(100)
  expect(field.value).toBe('100')
  // a field left empty shows the value again and changes nothing
  onchange.mockClear()
  type(field, '')
  commit(field)
  expect(onchange).not.toHaveBeenCalled()
  expect(field.value).toBe('100')
  // the number field steps natively (min and max on it), by its step
  const stepped = render({ value: 2, step: 0.5 }).field
  expect(stepped.step).toBe('0.5')
  expect(stepped.min).toBe('0')
  expect(stepped.max).toBe('100')
})

it('the arrow opens the slider, Escape closes it and refocuses the field', () => {
  const outer = vi.fn()
  document.addEventListener('keydown', outer)
  try {
    const { field, arrow, slider } = render({ sliderAttrs: { 'data-pe-slider': 'opacity' } })
    expect(slider()).toBeNull()
    expect(arrow.getAttribute('aria-expanded')).toBe('false')
    arrow.click()
    flushSync()
    expect(arrow.getAttribute('aria-expanded')).toBe('true')
    expect(slider()).not.toBeNull()
    expect(slider()!.hasAttribute('data-pe-slider')).toBe(true)
    expect(document.activeElement).toBe(slider())
    key(slider()!, 'Escape')
    expect(slider()).toBeNull()
    expect(document.activeElement).toBe(field)
    // Escape stays inside: a dialog around the field stays open
    expect(outer).not.toHaveBeenCalled()
    // Alt+ArrowDown in the field opens it too, and a press outside closes it
    key(field, 'ArrowDown', { altKey: true })
    expect(slider()).not.toBeNull()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    flushSync()
    expect(slider()).toBeNull()
  } finally {
    document.removeEventListener('keydown', outer)
  }
})

it('a slider drag sets the value live and changes once at the end', () => {
  const { field, arrow, slider, oninput, onchange } = render()
  arrow.click()
  flushSync()
  const range = slider()!
  for (const v of ['51', '60', '75']) {
    range.value = v
    range.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  expect(oninput).toHaveBeenCalledTimes(3)
  expect(field.value).toBe('75')
  expect(onchange).not.toHaveBeenCalled()
  range.dispatchEvent(new Event('change', { bubbles: true }))
  flushSync()
  expect(onchange).toHaveBeenCalledTimes(1)
  expect(onchange).toHaveBeenCalledWith(75)
})
