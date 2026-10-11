// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shared Svelte controls (@gladoffice/ui/svelte) work from the keyboard and tell
// assistive technology what is selected.
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import ColorPicker from '@gladoffice/ui/svelte/ColorPicker.svelte'
import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
import { keydown } from './chrome-harness'

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

function setup(value = '') {
  const picks: string[] = []
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(MenuSelect, {
    target,
    props: {
      label: 'Border',
      value,
      options: () => [
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
        { value: 'c', label: 'Gamma' },
      ],
      onPick: (picked: string) => picks.push(picked),
    },
  })
  flushSync()
  cleanup = () => {
    void unmount(app)
    target.remove()
  }
  const trigger = target.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!
  const focused = (): string | undefined => document.activeElement?.textContent?.trim()
  const press = async (key: string): Promise<void> => {
    keydown(document.activeElement ?? trigger, { key })
    flushSync()
    await tick()
  }
  return { target, trigger, picks, focused, press }
}

it('arrow keys move through an open ribbon menu and Enter picks', async () => {
  const menu = setup()
  menu.trigger.focus()
  await menu.press('ArrowDown')
  expect(menu.target.querySelector('[role="listbox"]')).not.toBeNull()
  expect(menu.focused()).toBe('Alpha')
  await menu.press('ArrowDown')
  expect(menu.focused()).toBe('Beta')
  await menu.press('End')
  expect(menu.focused()).toBe('Gamma')
  await menu.press('ArrowDown')
  expect(menu.focused()).toBe('Gamma')
  await menu.press('Home')
  expect(menu.focused()).toBe('Alpha')
  await menu.press('ArrowUp')
  expect(menu.focused()).toBe('Alpha')
  // Enter on a focused button clicks it; a keyboard click has detail 0
  ;(document.activeElement as HTMLButtonElement).click()
  flushSync()
  expect(menu.picks).toEqual(['a'])
  expect(menu.target.querySelector('[role="listbox"]')).toBeNull()
  expect(document.activeElement).toBe(menu.trigger)
})

it('opening from the keyboard starts at the applied value', async () => {
  const menu = setup('c')
  menu.trigger.focus()
  await menu.press('ArrowUp')
  expect(menu.focused()).toBe('Gamma')
  await menu.press('ArrowUp')
  expect(menu.focused()).toBe('Beta')
})

it('the palette marks the current choice for assistive technology, not only by colour', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const props = {
    auto: 'Automatic',
    themeColors: 'Theme',
    standardColors: 'Standard',
    onPick: () => {},
  }
  let app = mount(ColorPicker, { target, props: { ...props, value: null } })
  flushSync()
  const auto = () => target.querySelector('.gcp-auto')!
  expect(auto().getAttribute('aria-pressed')).toBe('true')
  void unmount(app)
  app = mount(ColorPicker, { target, props: { ...props, value: '#ff0000' } })
  flushSync()
  expect(auto().getAttribute('aria-pressed')).toBe('false')
  const selected = [...target.querySelectorAll('.gcp-swatch[aria-selected="true"]')]
  expect(selected.map((cell) => cell.getAttribute('aria-label'))).toEqual(['Red'])
  cleanup = () => {
    void unmount(app)
    target.remove()
  }
})
