// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import DesignSizes from '../../src/components/DesignSizes.svelte'

let component: ReturnType<typeof mount>
let target: HTMLElement
let button: HTMLElement
let outside: HTMLButtonElement
const create = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  create.mockClear()
  target = document.createElement('div')
  outside = document.createElement('button')
  document.body.append(target, outside)
  component = mount(DesignSizes, { target, props: { onCreate: create } })
  flushSync()
  button = within(target).getByRole('button', { name: 'More design sizes' })
})

afterEach(async () => {
  await unmount(component)
  vi.useRealTimers()
  document.body.replaceChildren()
})

function pointer(element: Element, type: string, pointerType = 'mouse') {
  fireEvent(
    element,
    Object.assign(new Event(type, { bubbles: type === 'pointerdown' }), { pointerType }),
  )
  flushSync()
}
const menu = () => within(target).queryByRole('menu')
const root = () => target.querySelector('.design-sizes')!

it('hover opens sizes immediately without taking focus and the pointer can cross into the menu', () => {
  outside.focus()
  pointer(root(), 'pointerenter')
  expect(menu()).not.toBeNull()
  expect(document.activeElement).toBe(outside)
  // A mouse click after hover keeps the menu open.
  fireEvent.click(button, { detail: 1 })
  flushSync()
  expect(menu()).not.toBeNull()
  pointer(root(), 'pointerleave')
  vi.advanceTimersByTime(200)
  expect(menu()).not.toBeNull()
  pointer(root(), 'pointerenter')
  vi.advanceTimersByTime(250)
  expect(menu()).not.toBeNull()
  pointer(root(), 'pointerleave')
  vi.advanceTimersByTime(250)
  flushSync()
  expect(menu()).toBeNull()
})

it('touch hover does not open sizes, taps toggle them and an outside press closes them', () => {
  pointer(root(), 'pointerenter', 'touch')
  expect(menu()).toBeNull()
  const tap = () => {
    pointer(button, 'pointerdown', 'touch')
    fireEvent.click(button, { detail: 1 })
    flushSync()
  }
  tap()
  expect(menu()).not.toBeNull()
  tap()
  expect(menu()).toBeNull()
  tap()
  pointer(outside, 'pointerdown', 'touch')
  expect(menu()).toBeNull()
})

it.each(['Enter', ' ', 'ArrowDown', 'ArrowUp'])(
  '%s opens sizes with focus, arrows navigate, and Escape returns focus',
  async (key) => {
    button.focus()
    // Hover must not prevent keyboard opening from moving focus into the menu.
    pointer(root(), 'pointerenter')
    fireEvent.keyDown(button, { key })
    if (key === 'Enter' || key === ' ') fireEvent.click(button, { detail: 0 })
    flushSync()
    await Promise.resolve()
    const items = within(target).getAllByRole('menuitem')
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'End' })
    expect(document.activeElement).toBe(items.at(-1))
    fireEvent.keyDown(items.at(-1)!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0], { key: 'Escape' })
    flushSync()
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(button)
  },
)

it('choosing a hovered size creates that design and leaving focus closes the menu', async () => {
  pointer(root(), 'pointerenter')
  fireEvent.click(within(target).getByRole('menuitem', { name: /^Instagram story/ }))
  flushSync()
  expect(create).toHaveBeenCalledWith({ width: 1080, height: 1920, name: 'Untitled design' })
  expect(menu()).toBeNull()
  pointer(root(), 'pointerenter')
  button.focus()
  outside.focus()
  flushSync()
  expect(menu()).toBeNull()
})
