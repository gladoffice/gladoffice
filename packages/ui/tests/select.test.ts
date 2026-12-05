// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// docs/spec/shell.md, UI consistency: Selects are our own. The drop-in for a native select:
// a combobox over MenuSelect's list, with a select's keys, its look in any document or
// shadow root, and a hidden field for a form.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Select from '../src/svelte/Select.svelte'
import type { MenuOption } from '../src/svelte/menu'

const OPTIONS: MenuOption[] = [
  { value: 'apple', label: 'Apple', group: 'Fruit' },
  { value: 'apricot', label: 'Apricot', group: 'Fruit' },
  { value: 'banana', label: 'Banana', group: 'Fruit', disabled: true },
  { value: 'beet', label: 'Beet', group: 'Vegetables' },
  { value: 'carrot', label: 'Carrot', group: 'Vegetables' },
  ...Array.from({ length: 20 }, (_, i) => ({ value: `v${i}`, label: `Value ${i}` })),
]

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
})

function setup(props: Record<string, unknown> = {}, shadow = false) {
  const host = document.body.appendChild(document.createElement(shadow ? 'div' : 'form'))
  const root: Document | ShadowRoot = shadow ? host.attachShadow({ mode: 'open' }) : document
  const target = shadow
    ? (root as ShadowRoot).appendChild(document.createElement('div'))
    : host.appendChild(document.createElement('div'))
  const onchange = vi.fn()
  const app = mount(Select, {
    target,
    props: { value: 'apple', options: OPTIONS, label: 'Food', onchange, ...props },
  })
  flushSync()
  cleanups.push(() => void unmount(app))
  const trigger = target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  const focused = () => root.activeElement as HTMLElement | null
  const key = async (name: string) => {
    ;(focused() ?? trigger).dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }),
    )
    flushSync()
    await Promise.resolve()
    flushSync()
  }
  return { host, root, target, trigger, onchange, focused, key }
}

describe('Select', () => {
  it('is a combobox with the chosen label, a labelled list and its groups', () => {
    const { trigger, target } = setup()
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
    expect(trigger.getAttribute('aria-label')).toBe('Food')
    expect(trigger.textContent?.trim()).toBe('Apple')
    trigger.click()
    flushSync()
    const list = target.querySelector('[role="listbox"]')!
    expect(trigger.getAttribute('aria-controls')).toBe(list.id)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const groups = [...list.querySelectorAll('[role="group"]')].map((g) =>
      g.getAttribute('aria-label'),
    )
    expect(groups).toEqual(['Fruit', 'Vegetables'])
    expect(list.querySelector('[data-value="banana"]')?.getAttribute('aria-disabled')).toBe('true')
    expect(list.querySelector('[aria-selected="true"]')?.getAttribute('data-value')).toBe('apple')
  })

  it('picks with the keys a select has and skips disabled rows', async () => {
    const { trigger, onchange, focused, key } = setup()
    trigger.focus()
    await key('ArrowDown')
    await vi.waitFor(() => expect(focused()?.dataset.value).toBe('apple'))
    await key('ArrowDown')
    await key('ArrowDown')
    // Banana is disabled
    expect(focused()?.dataset.value).toBe('beet')
    await key('PageDown')
    expect(focused()?.dataset.value).toBe('v8')
    await key('End')
    expect(focused()?.dataset.value).toBe('v19')
    await key('Home')
    expect(focused()?.dataset.value).toBe('apple')
    // type-ahead: the next row starting with the letters
    await key('c')
    expect(focused()?.dataset.value).toBe('carrot')
    focused()!.click()
    flushSync()
    expect(onchange).toHaveBeenCalledWith('carrot')
    expect(trigger.textContent?.trim()).toBe('Carrot')
    expect(focused()).toBe(trigger)
  })

  it('typing on the closed select opens it at the match; Tab closes and leaves from the trigger', async () => {
    const { trigger, focused, key, target } = setup()
    trigger.focus()
    await key('b')
    await vi.waitFor(() => expect(focused()?.dataset.value).toBe('beet'))
    await key('Tab')
    expect(target.querySelector('[role="listbox"]')).toBeNull()
    expect(focused()).toBe(trigger)
  })

  it('a disabled select does not open; a named one sends its value with the form', () => {
    const { trigger, target } = setup({ disabled: true, name: 'food' })
    expect(trigger.disabled).toBe(true)
    trigger.click()
    flushSync()
    expect(target.querySelector('[role="listbox"]')).toBeNull()
    const form = target.closest('form')!
    expect(new FormData(form).get('food')).toBe('apple')
  })

  it('brings its look into a shadow root and names itself by labelledby', () => {
    const { root, trigger } = setup({ label: undefined, labelledby: 'food-title' }, true)
    expect(trigger.getAttribute('aria-labelledby')).toBe('food-title')
    expect(trigger.hasAttribute('aria-label')).toBe(false)
    const style = (root as ShadowRoot).querySelector('style[data-gladoffice-menu-select]')
    expect(style?.textContent).toContain('.gladoffice-select')
  })
})
