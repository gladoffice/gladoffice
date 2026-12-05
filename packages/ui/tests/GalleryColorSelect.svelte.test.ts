// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The libraries' Color filter (docs/spec/gallery-frame.md, Color): a dropdown of swatches and
// names in the gallery filters' look, shared by the image library and the SVG asset library.
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import GalleryColorSelect from '../src/svelte/GalleryColorSelect.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

function open(lang = 'en', value = '') {
  const props = $state({ value, lang })
  host = mount(GalleryColorSelect, {
    target: document.body,
    props: {
      get value() {
        return props.value
      },
      set value(next: string) {
        props.value = next
      },
      get lang() {
        return props.lang
      },
    },
  })
  flushSync()
  const trigger = document.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!
  return { props, trigger }
}

const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')]

it('the colour filter shows Any color, then a swatch and a name for each colour', async () => {
  const { trigger } = open()
  expect(trigger.getAttribute('aria-label')).toBe('Color')
  expect(trigger.textContent?.trim()).toBe('Any color')
  trigger.click()
  flushSync()
  const list = options()
  expect(list.map((option) => option.textContent?.trim())).toEqual([
    'Any color',
    'Red',
    'Orange',
    'Yellow',
    'Green',
    'Teal',
    'Blue',
    'Purple',
    'Pink',
    'Brown',
    'Black',
    'White',
    'Gray',
  ])
  // every colour has its swatch, drawn in its shade
  for (const option of list.slice(1)) expect(option.querySelector('svg circle')).not.toBeNull()
  expect(list[1]!.querySelector('circle')!.getAttribute('fill')).toBe('#d62828')
  // in another language the names are its own
  if (host) await unmount(host)
  document.body.replaceChildren()
  const de = open('de')
  expect(de.trigger.getAttribute('aria-label')).toBe('Farbe')
})

it("the closed colour filter shows the chosen colour's swatch and name", () => {
  const { props, trigger } = open()
  trigger.click()
  flushSync()
  options()
    .find((option) => option.dataset.value === 'teal')!
    .click()
  flushSync()
  expect(props.value).toBe('teal')
  expect(document.querySelector('[role="listbox"]')).toBeNull()
  expect(trigger.textContent?.trim()).toBe('Teal')
  expect(trigger.querySelector('circle')!.getAttribute('fill')).toBe('#2a9d8f')
  expect(document.querySelector('[data-gallery-colour]')!.getAttribute('data-gallery-colour')).toBe(
    'teal',
  )
})

it('the colour filter works from the keyboard', async () => {
  const { props, trigger } = open('en', 'red')
  trigger.focus()
  // Arrow Down opens the list on the chosen colour
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  await tick()
  flushSync()
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  expect(document.activeElement?.getAttribute('data-value')).toBe('red')
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
  )
  await tick()
  expect(document.activeElement?.getAttribute('data-value')).toBe('orange')
  // Enter picks it (a keyboard click) and focus returns to the trigger
  ;(document.activeElement as HTMLElement).click()
  flushSync()
  expect(props.value).toBe('orange')
  expect(document.activeElement).toBe(trigger)
  // Escape closes the list without a choice
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  await tick()
  flushSync()
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  )
  flushSync()
  expect(document.querySelector('[role="listbox"]')).toBeNull()
  expect(props.value).toBe('orange')
})
