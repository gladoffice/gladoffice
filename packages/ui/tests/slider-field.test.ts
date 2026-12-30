// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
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
  const field = target.querySelector<HTMLInputElement>('input.gladoffice-slider-input')!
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
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  )
  flushSync()
}

it('the slider never covers the buttons of its dialog', () => {
  const place = (top: number) => {
    const { field, target, slider } = render()
    target.setAttribute('role', 'dialog')
    const actions = target.appendChild(document.createElement('div'))
    actions.className = 'gladoffice-dialog-actions'
    actions.getBoundingClientRect = () => new DOMRect(0, top, 300, 32)
    const box = target.querySelector<HTMLElement>('.gladoffice-slider-box')!
    box.getBoundingClientRect = () => new DOMRect(200, 200, 74, 28)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(38)
    field.focus()
    flushSync()
    const at = parseFloat(slider()!.parentElement!.style.top)
    vi.restoreAllMocks()
    dispose.splice(0).forEach((cleanup) => cleanup())
    target.remove()
    return at
  }
  // the buttons far below, then right under the field
  expect(place(400)).toBe(200 + 28 + 4)
  expect(place(244)).toBe(200 - 4 - 38)
})

it('the slider field takes a typed value and ignores a half-typed one', () => {
  const { field, oninput, target } = render({
    fieldAttrs: { 'data-pe-opacity-field': '' },
    unit: '%',
  })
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
  // the arrow keys step the field by its step, within the range
  const stepped = render({ value: 2, step: 0.5 })
  key(stepped.field, 'ArrowUp')
  expect(stepped.onchange).toHaveBeenLastCalledWith(2.5)
  expect(stepped.field.value).toBe('2.5')
  const low = render({ value: 0 })
  key(low.field, 'ArrowDown')
  expect(low.field.value).toBe('0')
  // a typed value with a unit converts to the field's unit
  const px = render({ value: 10, unit: 'px', max: 500 })
  type(px.field, '12pt')
  commit(px.field)
  expect(px.onchange).toHaveBeenLastCalledWith(16)
})

it('leaving the field reports a typed value once, also without a change event (WebKit)', () => {
  const { field, onchange } = render({ step: 0.5 })
  type(field, '2,5')
  field.dispatchEvent(new FocusEvent('blur'))
  expect(onchange.mock.calls).toEqual([[2.5]])
  type(field, '3')
  commit(field)
  field.dispatchEvent(new FocusEvent('blur'))
  expect(onchange.mock.calls).toEqual([[2.5], [3]])
})

it('a value typed back to what it was reports nothing when the field is left', () => {
  const { field, onchange } = render({ value: 50 })
  type(field, '5')
  type(field, '50')
  // the browser fires no change either: the text is the one the field got the focus with
  field.dispatchEvent(new FocusEvent('blur'))
  expect(onchange).not.toHaveBeenCalled()
  // the next typed value has its own start: an unreadable one goes back to it
  type(field, '60')
  type(field, '40em')
  commit(field)
  expect(field.value).toBe('50')
})

it('the slider shows while the focus is in the field and Escape hides it', () => {
  const escapes = vi.fn()
  const outer = (event: KeyboardEvent) => event.key === 'Escape' && escapes()
  document.addEventListener('keydown', outer)
  const before = document.body.appendChild(document.createElement('button'))
  try {
    const { field, arrow, slider } = render({ sliderAttrs: { 'data-pe-slider': 'opacity' } })
    expect(slider()).toBeNull()
    expect(arrow.getAttribute('aria-expanded')).toBe('false')
    // the focus entering the number shows the slider and stays in the number
    field.focus()
    flushSync()
    expect(slider()).not.toBeNull()
    expect(slider()!.hasAttribute('data-pe-slider')).toBe(true)
    expect(arrow.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(field)
    // the field is one Tab stop: neither the slider nor the arrow is in the Tab order
    expect(slider()!.tabIndex).toBe(-1)
    expect(arrow.tabIndex).toBe(-1)
    // Escape hides it, keeps the focus in the number and goes no further
    key(field, 'Escape')
    expect(slider()).toBeNull()
    expect(document.activeElement).toBe(field)
    expect(escapes).not.toHaveBeenCalled()
    // Alt+ArrowDown shows it again and moves the focus into it; its Escape refocuses the number
    key(field, 'ArrowDown', { altKey: true })
    expect(document.activeElement).toBe(slider())
    key(slider()!, 'Escape')
    expect(slider()).toBeNull()
    expect(document.activeElement).toBe(field)
    expect(escapes).not.toHaveBeenCalled()
    // Enter in the slider gives the number the focus back, the slider still shown
    key(field, 'ArrowDown', { altKey: true })
    key(slider()!, 'Enter')
    expect(document.activeElement).toBe(field)
    expect(slider()).not.toBeNull()
    // the focus leaving the component hides it
    before.focus()
    flushSync()
    expect(slider()).toBeNull()
    // a press on the arrow shows it and focuses the number; a second press hides it
    arrow.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
    arrow.click()
    flushSync()
    expect(slider()).not.toBeNull()
    expect(document.activeElement).toBe(field)
    arrow.click()
    flushSync()
    expect(slider()).toBeNull()
    expect(document.activeElement).toBe(field)
    // a press in the number shows it again, and a press outside hides it
    field.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    flushSync()
    expect(slider()).not.toBeNull()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    flushSync()
    expect(slider()).toBeNull()
    // a finger on the arrow shows it without focusing the number (no on-screen keyboard)
    before.focus()
    arrow.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }),
    )
    arrow.click()
    flushSync()
    expect(slider()).not.toBeNull()
    expect(document.activeElement).toBe(before)
  } finally {
    document.removeEventListener('keydown', outer)
  }
})

it('a disabled slider field never shows its slider', () => {
  const { arrow, slider } = render({ disabled: true })
  arrow.click()
  flushSync()
  expect(slider()).toBeNull()
})

it('the unit sits inside the field and only the number is text', () => {
  const { field, target } = render({ unit: '%' })
  const unit = target.querySelector<HTMLElement>('.gladoffice-unit')!
  // inside the field's box, after the number, and not text of the field
  expect(unit.textContent).toBe('%')
  expect(unit.parentElement).toBe(field.parentElement)
  expect(field.compareDocumentPosition(unit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(field.value).toBe('50')
  // hidden from reading on its own, it is the field's description
  expect(unit.getAttribute('aria-hidden')).toBe('true')
  expect(field.getAttribute('aria-describedby')).toBe(unit.id)
  // the arrow is outside the box
  expect(field.parentElement!.querySelector('.gladoffice-slider-arrow')).toBeNull()
  // the unit lies over the field and takes no pointer, so a press lands in the number
  // read from disk: Vitest serves CSS modules empty, ?raw included
  const css = readFileSync(`${import.meta.dirname}/../src/unit-box.css`, 'utf8')
  const rule = /\.gladoffice-unit\.gladoffice-unit\s*\{[^}]*/.exec(css)![0]
  expect(rule).toMatch(/pointer-events:\s*none/)
  expect(rule).toMatch(/position:\s*absolute/)
  expect(rule).toMatch(/user-select:\s*none/)
  expect(rule).toMatch(/color:\s*var\(--text-secondary\)/)
  // the look is in the document once a box is drawn
  expect(document.head.querySelector('style[data-gladoffice-unit-box]')).not.toBeNull()
  // without a unit there is no unit element
  const plain = render().target
  expect(plain.querySelector('.gladoffice-unit')).toBeNull()
})

it('a slider drag sets the value live and changes once at the end', () => {
  const { field, slider, oninput, onchange } = render()
  field.focus()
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
